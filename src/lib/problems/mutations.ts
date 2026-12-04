import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  problems,
  problemTopics,
  problemAgeCategories,
  problemMethods,
  images,
  topics,
  sources,
  methods,
  ageCategories,
  problemSolutions,
  solutionImages,
} from "@/db/schema";
import { formatProblemCode, parseProblemCodeSeq } from "./codes";
import { parentIdSet } from "@/lib/taxonomy/hierarchy";
import { usedInCoursesMessage } from "@/lib/courses/usage";

/**
 * Thrown for taxonomy rule violations (parent node, or an id that isn't
 * the owner's). The message is written for the teacher and may be shown
 * as-is; other errors are logged and replaced by a generic message.
 */
export class ProblemRuleError extends Error {}

/**
 * Throw unless every given id belongs to `ownerId`'s taxonomy and, for
 * the nested taxonomies, is a leaf. Run inside every problem-write
 * mutation so a tampered or stale client can neither link another
 * teacher's taxonomy nor sneak a problem onto a parent node.
 *
 * Reads only the owner's rows; one query per taxonomy that's touched.
 */
export async function assertOwnLeaves(
  tx: Pick<typeof db, "select">,
  ownerId: string,
  ids: {
    sourceIds?: string[];
    topicIds?: string[];
    methodIds?: string[];
    ageCategoryIds?: string[];
  }
): Promise<void> {
  const nested = [
    { table: sources, ids: ids.sourceIds, label: "manba" },
    { table: topics, ids: ids.topicIds, label: "mavzu" },
    { table: methods, ids: ids.methodIds, label: "metod" },
  ] as const;
  for (const { table, ids: wanted, label } of nested) {
    if (!wanted?.length) continue;
    const rows = await tx
      .select({ id: table.id, parentId: table.parentId })
      .from(table)
      .where(eq(table.ownerId, ownerId));
    const own = new Set(rows.map((r) => r.id));
    const foreign = wanted.find((id) => !own.has(id));
    if (foreign) {
      throw new ProblemRuleError(`Bunday ${label} topilmadi (${foreign})`);
    }
    const parents = parentIdSet(rows);
    const bad = wanted.find((id) => parents.has(id));
    if (bad) {
      throw new ProblemRuleError(
        `Parent guruh ${label}ga masala biriktirib bo'lmaydi (${bad})`
      );
    }
  }
  if (ids.ageCategoryIds?.length) {
    const rows = await tx
      .select({ id: ageCategories.id })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId));
    const own = new Set(rows.map((r) => r.id));
    const foreign = ids.ageCategoryIds.find((id) => !own.has(id));
    if (foreign) {
      throw new ProblemRuleError(`Bunday yosh toifasi topilmadi (${foreign})`);
    }
  }
}

/** Throw unless every id is a problem owned by `ownerId`. */
export async function assertOwnProblems(
  tx: Pick<typeof db, "select">,
  ownerId: string,
  ids: string[]
): Promise<void> {
  if (ids.length === 0) return;
  const rows = await tx
    .select({ id: problems.id })
    .from(problems)
    .where(and(inArray(problems.id, ids), eq(problems.createdBy, ownerId)));
  if (rows.length !== new Set(ids).size) {
    throw new ProblemRuleError("Masala topilmadi");
  }
}

/**
 * The subset of `keys` nothing references any more — no `images` row,
 * no problem, solution or course text body. Solution images are tracked from
 * the body text, so a ref pasted into another body (or a problem image
 * reused in a solution) must survive the solution that also listed it.
 * Run after the deletes, inside the same transaction.
 */
export async function unreferencedKeys(
  tx: Pick<typeof db, "execute">,
  keys: string[]
): Promise<string[]> {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return [];
  const values = sql.join(
    unique.map((k) => sql`(${k}::text)`),
    sql`, `
  );
  const rows = (await tx.execute(sql`
    SELECT t.k FROM (VALUES ${values}) AS t(k)
    WHERE NOT EXISTS (SELECT 1 FROM ${images} WHERE ${images.storageKey} = t.k)
      AND NOT EXISTS (SELECT 1 FROM ${problems} WHERE strpos(${problems.bodyMd}, 'r2:' || t.k) > 0)
      AND NOT EXISTS (SELECT 1 FROM ${problemSolutions} WHERE strpos(${problemSolutions.bodyMd}, 'r2:' || t.k) > 0)
      AND NOT EXISTS (SELECT 1 FROM course_steps WHERE strpos(course_steps.body_md, 'r2:' || t.k) > 0)
  `)) as unknown as Array<{ k: string }>;
  return rows.map((r) => r.k);
}

/**
 * Throw if `storageKey` is already used by an `images` row of a problem
 * that isn't `ownerId`'s — a tampered key could otherwise hijack (and
 * later delete) another teacher's R2 object.
 */
async function assertImageKeyNotForeign(
  tx: Pick<typeof db, "select">,
  ownerId: string,
  storageKey: string
): Promise<void> {
  const [row] = await tx
    .select({ id: images.id })
    .from(images)
    .innerJoin(problems, eq(problems.id, images.problemId))
    .where(
      and(
        eq(images.storageKey, storageKey),
        sql`${problems.createdBy} <> ${ownerId}`
      )
    )
    .limit(1);
  if (row) throw new ProblemRuleError("Rasm kaliti yaroqsiz");
}

/** Storage keys of every solution image of the given problems. */
async function solutionImageKeys(
  tx: Pick<typeof db, "select">,
  problemIds: string[]
): Promise<string[]> {
  const rows = await tx
    .select({ storageKey: solutionImages.storageKey })
    .from(solutionImages)
    .innerJoin(
      problemSolutions,
      eq(problemSolutions.id, solutionImages.solutionId)
    )
    .where(inArray(problemSolutions.problemId, problemIds));
  return rows.map((r) => r.storageKey);
}

export interface ProblemImageInput {
  storageKey: string;
  originalFilename: string;
  sizeBytes: number;
  mimeType: string;
}

export interface ProblemInput {
  bodyMd: string;
  sourceId: string;
  topicIds: string[];
  ageCategoryIds: string[];
  /** Optional — methods can be zero-or-more per problem (unlike topics). */
  methodIds?: string[];
  image?: ProblemImageInput | null;
  metadata?: Record<string, unknown>;
}

/**
 * Insert a problem owned by `createdBy` and all its junction rows in a
 * single transaction. Every linked taxonomy id must be `createdBy`'s.
 * If any insert fails, the whole thing rolls back — no orphaned junctions.
 *
 * The `code` is auto-assigned: we read max(code) inside the transaction
 * and format the next P####### value. The UNIQUE on the column makes
 * a parallel-creator race surface as a clean constraint error, which
 * the action layer can retry. For a low-volume admin app the race is
 * extremely rare in practice.
 */
export async function createProblemTx(input: ProblemInput, createdBy: string) {
  return db.transaction(async (tx) => {
    await assertOwnLeaves(tx, createdBy, {
      sourceIds: [input.sourceId],
      topicIds: input.topicIds,
      methodIds: input.methodIds,
      ageCategoryIds: input.ageCategoryIds,
    });
    if (input.image) {
      await assertImageKeyNotForeign(tx, createdBy, input.image.storageKey);
    }
    // Serialize code assignment across concurrent creators (released at
    // commit/rollback), then compute next code from the current max.
    // Pulling just max() keeps this O(1) instead of fetching every code.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('problems.code'))`);
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${problems.code})` })
      .from(problems);
    const maxCode = maxRow?.maxCode ?? null;
    const seq = maxCode ? parseProblemCodeSeq(maxCode) : 0;
    const code = formatProblemCode(Number.isFinite(seq) ? seq + 1 : 1);

    const [created] = await tx
      .insert(problems)
      .values({
        code,
        bodyMd: input.bodyMd,
        sourceId: input.sourceId,
        createdBy,
        metadata: input.metadata ?? {},
      })
      .returning({ id: problems.id });

    if (!created) throw new Error("Problem insert returned no rows");

    if (input.topicIds.length) {
      await tx.insert(problemTopics).values(
        input.topicIds.map((topicId) => ({
          problemId: created.id,
          topicId,
        }))
      );
    }
    if (input.ageCategoryIds.length) {
      await tx.insert(problemAgeCategories).values(
        input.ageCategoryIds.map((ageCategoryId) => ({
          problemId: created.id,
          ageCategoryId,
        }))
      );
    }
    if (input.methodIds && input.methodIds.length > 0) {
      await tx.insert(problemMethods).values(
        input.methodIds.map((methodId) => ({
          problemId: created.id,
          methodId,
        }))
      );
    }

    if (input.image) {
      await tx.insert(images).values({
        problemId: created.id,
        storageKey: input.image.storageKey,
        originalFilename: input.image.originalFilename,
        sizeBytes: input.image.sizeBytes,
        mimeType: input.image.mimeType,
      });
    }

    // Return both id (for any internal follow-up) and code (for the
    // action layer to redirect into /admin/problems/<code>).
    return { id: created.id, code };
  });
}

/**
 * Update a problem and replace its junction rows wholesale.
 * Diffing for MVP isn't worth the complexity — deletes + inserts inside a
 * transaction is cheap enough.
 *
 * Returns the storage keys of any images that were replaced so the
 * caller can delete them from R2 after the commit. The R2 delete is
 * deliberately kept out of the transaction: if R2 is unavailable we
 * still want the DB row to settle (it's the source of truth), and the
 * worst case is one orphan key — much better than a half-finished
 * update where the DB and R2 disagree.
 */
export async function updateProblemTx(
  id: string,
  input: ProblemInput,
  ownerId: string
): Promise<{ orphanStorageKeys: string[] }> {
  return db.transaction(async (tx) => {
    await assertOwnProblems(tx, ownerId, [id]);
    await assertOwnLeaves(tx, ownerId, {
      sourceIds: [input.sourceId],
      topicIds: input.topicIds,
      methodIds: input.methodIds,
      ageCategoryIds: input.ageCategoryIds,
    });
    if (input.image) {
      await assertImageKeyNotForeign(tx, ownerId, input.image.storageKey);
    }
    const oldImages = await tx
      .select({ storageKey: images.storageKey })
      .from(images)
      .where(eq(images.problemId, id));

    await tx
      .update(problems)
      .set({
        bodyMd: input.bodyMd,
        sourceId: input.sourceId,
        metadata: input.metadata ?? {},
        updatedAt: new Date(),
      })
      .where(eq(problems.id, id));

    await tx.delete(problemTopics).where(eq(problemTopics.problemId, id));
    await tx
      .delete(problemAgeCategories)
      .where(eq(problemAgeCategories.problemId, id));
    await tx
      .delete(problemMethods)
      .where(eq(problemMethods.problemId, id));
    // Image is single-slot in the UI; replace wholesale.
    await tx.delete(images).where(eq(images.problemId, id));

    if (input.topicIds.length) {
      await tx.insert(problemTopics).values(
        input.topicIds.map((topicId) => ({ problemId: id, topicId }))
      );
    }
    if (input.ageCategoryIds.length) {
      await tx.insert(problemAgeCategories).values(
        input.ageCategoryIds.map((ageCategoryId) => ({
          problemId: id,
          ageCategoryId,
        }))
      );
    }
    if (input.methodIds && input.methodIds.length > 0) {
      await tx.insert(problemMethods).values(
        input.methodIds.map((methodId) => ({ problemId: id, methodId }))
      );
    }

    if (input.image) {
      await tx.insert(images).values({
        problemId: id,
        storageKey: input.image.storageKey,
        originalFilename: input.image.originalFilename,
        sizeBytes: input.image.sizeBytes,
        mimeType: input.image.mimeType,
      });
    }

    // The new image (if any) keeps its storage key; everything else is orphan.
    const keptKey = input.image?.storageKey ?? null;
    return {
      orphanStorageKeys: await unreferencedKeys(
        tx,
        oldImages.map((r) => r.storageKey).filter((k) => k !== keptKey)
      ),
    };
  });
}

/**
 * Delete a problem. Junction rows, image rows and solutions (with their
 * image rows) cascade via FK constraints, but the R2 objects themselves
 * don't — return their storage keys so the caller can clean them up
 * post-commit.
 */
export async function deleteProblemTx(
  id: string,
  ownerId: string
): Promise<{ orphanStorageKeys: string[] }> {
  return db.transaction(async (tx) => {
    await assertOwnProblems(tx, ownerId, [id]);
    const used = await usedInCoursesMessage(tx, "problem", [id]);
    if (used) throw new ProblemRuleError(used);
    const oldImages = await tx
      .select({ storageKey: images.storageKey })
      .from(images)
      .where(eq(images.problemId, id));
    const solutionKeys = await solutionImageKeys(tx, [id]);
    await tx.delete(problems).where(eq(problems.id, id));
    return {
      orphanStorageKeys: await unreferencedKeys(tx, [
        ...oldImages.map((r) => r.storageKey),
        ...solutionKeys,
      ]),
    };
  });
}

/**
 * Bulk-delete N problems. Same orphan-key contract as deleteProblemTx.
 * All-or-nothing: any id that isn't `ownerId`'s aborts the whole batch.
 */
export async function bulkDeleteProblemsTx(
  ids: string[],
  ownerId: string
): Promise<{ orphanStorageKeys: string[] }> {
  if (ids.length === 0) return { orphanStorageKeys: [] };
  return db.transaction(async (tx) => {
    await assertOwnProblems(tx, ownerId, ids);
    const used = await usedInCoursesMessage(tx, "problem", ids);
    if (used) throw new ProblemRuleError(used);
    const oldImages = await tx
      .select({ storageKey: images.storageKey })
      .from(images)
      .where(inArray(images.problemId, ids));
    const solutionKeys = await solutionImageKeys(tx, ids);
    await tx.delete(problems).where(inArray(problems.id, ids));
    return {
      orphanStorageKeys: await unreferencedKeys(tx, [
        ...oldImages.map((r) => r.storageKey),
        ...solutionKeys,
      ]),
    };
  });
}

/**
 * Bulk-update fields shared by many problems.
 *
 * Each field is optional: `undefined` means "don't touch". Defined fields
 * are applied across every problem in `ids`:
 *
 *   - sourceId       → straight UPDATE on problems.source_id.
 *   - ageCategoryIds → REPLACE semantics: delete the existing junction
 *                      rows for these problems, then insert the new set.
 *   - topicIds       → REPLACE semantics (same as age categories).
 *
 * All in one transaction so a partial failure (e.g. broken FK) leaves
 * nothing half-updated. updatedAt is bumped whenever any field changes,
 * so a "what changed recently?" view picks these up.
 */
export interface BulkUpdateProblemsInput {
  ids: string[];
  sourceId?: string;
  ageCategoryIds?: string[];
  topicIds?: string[];
  /** Replace semantics like topics. Undefined = don't touch; empty array = clear. */
  methodIds?: string[];
}

export async function bulkUpdateProblemsTx(
  input: BulkUpdateProblemsInput,
  ownerId: string
): Promise<void> {
  if (input.ids.length === 0) return;
  const touchSource = input.sourceId !== undefined;
  const touchAges = input.ageCategoryIds !== undefined;
  const touchTopics = input.topicIds !== undefined;
  const touchMethods = input.methodIds !== undefined;
  if (!touchSource && !touchAges && !touchTopics && !touchMethods) return;

  await db.transaction(async (tx) => {
    await assertOwnProblems(tx, ownerId, input.ids);
    await assertOwnLeaves(tx, ownerId, {
      sourceIds: touchSource ? [input.sourceId!] : [],
      topicIds: input.topicIds,
      methodIds: input.methodIds,
      ageCategoryIds: input.ageCategoryIds,
    });
    if (touchSource) {
      await tx
        .update(problems)
        .set({ sourceId: input.sourceId!, updatedAt: new Date() })
        .where(inArray(problems.id, input.ids));
    } else if (touchAges || touchTopics || touchMethods) {
      // Only m2m changed — bump updatedAt explicitly so the change is
      // visible in "recently updated" views without us writing a no-op
      // column change.
      await tx
        .update(problems)
        .set({ updatedAt: new Date() })
        .where(inArray(problems.id, input.ids));
    }

    if (touchAges) {
      await tx
        .delete(problemAgeCategories)
        .where(inArray(problemAgeCategories.problemId, input.ids));
      const rows = input.ids.flatMap((problemId) =>
        input.ageCategoryIds!.map((ageCategoryId) => ({
          problemId,
          ageCategoryId,
        }))
      );
      if (rows.length > 0) {
        await tx.insert(problemAgeCategories).values(rows);
      }
    }

    if (touchTopics) {
      await tx
        .delete(problemTopics)
        .where(inArray(problemTopics.problemId, input.ids));
      const rows = input.ids.flatMap((problemId) =>
        input.topicIds!.map((topicId) => ({ problemId, topicId }))
      );
      if (rows.length > 0) {
        await tx.insert(problemTopics).values(rows);
      }
    }

    if (touchMethods) {
      await tx
        .delete(problemMethods)
        .where(inArray(problemMethods.problemId, input.ids));
      const rows = input.ids.flatMap((problemId) =>
        input.methodIds!.map((methodId) => ({ problemId, methodId }))
      );
      if (rows.length > 0) {
        await tx.insert(problemMethods).values(rows);
      }
    }
  });
}
