import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { problems, problemSolutions, solutionImages } from "@/db/schema";
import {
  ProblemRuleError,
  assertOwnProblems,
  unreferencedKeys,
} from "./mutations";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Inline `![alt](r2:problems/<problemId>/<file>)` refs in a solution
 * body, key → alt. Only keys under the problem's own prefix are tracked:
 * those are the ones this solution may later delete from R2.
 */
export function solutionImageRefs(
  problemId: string,
  bodyMd: string
): Map<string, string> {
  const re = new RegExp(
    String.raw`!\[([^\]]*)\]\(\s*r2:(problems/${problemId}/[A-Za-z0-9_-]+\.(?:png|jpe?g|gif|webp))\s*\)`,
    "g"
  );
  const out = new Map<string, string>();
  for (const m of bodyMd.matchAll(re)) out.set(m[2]!, m[1]!);
  return out;
}

/** The solution's problem id, or throw if it isn't `ownerId`'s. */
async function ownSolutionProblemId(
  tx: Tx,
  ownerId: string,
  solutionId: string
): Promise<string> {
  const [row] = await tx
    .select({ problemId: problemSolutions.problemId })
    .from(problemSolutions)
    .innerJoin(problems, eq(problems.id, problemSolutions.problemId))
    .where(
      and(eq(problemSolutions.id, solutionId), eq(problems.createdBy, ownerId))
    );
  if (!row) throw new ProblemRuleError("Yechim topilmadi");
  return row.problemId;
}

/**
 * Make `solution_images` match the body's refs. Returns the keys that
 * dropped out (still to be checked with `unreferencedKeys`).
 */
async function syncSolutionImages(
  tx: Tx,
  solutionId: string,
  problemId: string,
  bodyMd: string
): Promise<string[]> {
  const wanted = solutionImageRefs(problemId, bodyMd);
  const existing = await tx
    .select({ id: solutionImages.id, storageKey: solutionImages.storageKey })
    .from(solutionImages)
    .where(eq(solutionImages.solutionId, solutionId));
  const gone = existing.filter((r) => !wanted.has(r.storageKey));
  if (gone.length) {
    await tx.delete(solutionImages).where(
      inArray(
        solutionImages.id,
        gone.map((r) => r.id)
      )
    );
  }
  const have = new Set(existing.map((r) => r.storageKey));
  const fresh = [...wanted].filter(([key]) => !have.has(key));
  if (fresh.length) {
    await tx.insert(solutionImages).values(
      fresh.map(([storageKey, alt]) => ({
        solutionId,
        storageKey,
        altText: alt || null,
      }))
    );
  }
  return gone.map((r) => r.storageKey);
}

/** Append a solution to `ownerId`'s problem. */
export async function createSolutionTx(
  problemId: string,
  bodyMd: string,
  ownerId: string
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await assertOwnProblems(tx, ownerId, [problemId]);
    const [max] = await tx
      .select({ pos: sql<number | null>`max(${problemSolutions.position})` })
      .from(problemSolutions)
      .where(eq(problemSolutions.problemId, problemId));
    const [created] = await tx
      .insert(problemSolutions)
      .values({ problemId, bodyMd, position: (max?.pos ?? -1) + 1 })
      .returning({ id: problemSolutions.id });
    if (!created) throw new Error("Solution insert returned no rows");
    await syncSolutionImages(tx, created.id, problemId, bodyMd);
    return { id: created.id };
  });
}

/** Replace a solution's body; returns R2 keys no longer referenced. */
export async function updateSolutionTx(
  solutionId: string,
  bodyMd: string,
  ownerId: string
): Promise<{ orphanStorageKeys: string[] }> {
  return db.transaction(async (tx) => {
    const problemId = await ownSolutionProblemId(tx, ownerId, solutionId);
    await tx
      .update(problemSolutions)
      .set({ bodyMd, updatedAt: new Date() })
      .where(eq(problemSolutions.id, solutionId));
    const gone = await syncSolutionImages(tx, solutionId, problemId, bodyMd);
    return { orphanStorageKeys: await unreferencedKeys(tx, gone) };
  });
}

/** Delete a solution; returns R2 keys no longer referenced. */
export async function deleteSolutionTx(
  solutionId: string,
  ownerId: string
): Promise<{ orphanStorageKeys: string[] }> {
  return db.transaction(async (tx) => {
    await ownSolutionProblemId(tx, ownerId, solutionId);
    const keys = await tx
      .select({ storageKey: solutionImages.storageKey })
      .from(solutionImages)
      .where(eq(solutionImages.solutionId, solutionId));
    await tx
      .delete(problemSolutions)
      .where(eq(problemSolutions.id, solutionId));
    return {
      orphanStorageKeys: await unreferencedKeys(
        tx,
        keys.map((r) => r.storageKey)
      ),
    };
  });
}

/**
 * Set the order of a problem's solutions. `orderedIds` must be exactly
 * the problem's current solution ids, so a stale client can't drop or
 * smuggle in rows.
 */
export async function reorderSolutionsTx(
  problemId: string,
  orderedIds: string[],
  ownerId: string
): Promise<void> {
  await db.transaction(async (tx) => {
    await assertOwnProblems(tx, ownerId, [problemId]);
    const rows = await tx
      .select({ id: problemSolutions.id })
      .from(problemSolutions)
      .where(eq(problemSolutions.problemId, problemId));
    const current = new Set(rows.map((r) => r.id));
    if (
      orderedIds.length !== current.size ||
      new Set(orderedIds).size !== current.size ||
      orderedIds.some((id) => !current.has(id))
    ) {
      throw new ProblemRuleError("Yechimlar ro'yxati eskirgan, sahifani yangilang");
    }
    for (const [position, id] of orderedIds.entries()) {
      await tx
        .update(problemSolutions)
        .set({ position })
        .where(eq(problemSolutions.id, id));
    }
  });
}

/** `ownerId`'s problem's solutions in display order ([] if not theirs). */
export async function listSolutions(ownerId: string, problemId: string) {
  return db
    .select({
      id: problemSolutions.id,
      bodyMd: problemSolutions.bodyMd,
      position: problemSolutions.position,
    })
    .from(problemSolutions)
    .innerJoin(problems, eq(problems.id, problemSolutions.problemId))
    .where(
      and(
        eq(problemSolutions.problemId, problemId),
        eq(problems.createdBy, ownerId)
      )
    )
    .orderBy(asc(problemSolutions.position), asc(problemSolutions.createdAt));
}
