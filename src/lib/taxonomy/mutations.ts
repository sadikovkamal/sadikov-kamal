import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { topics, sources, ageCategories, methods } from "@/db/schema";
import { nextTopicCode } from "./topic-codes";
import { nextAgeCategoryCode } from "./age-category-codes";
import { nextSourceCode } from "./source-codes";
import { nextMethodCode } from "./method-codes";

// Every mutation takes the owning teacher's id last (like
// createProblemTx). Creates stamp it, codes are numbered per owner, and
// updates/deletes only touch the owner's rows — a foreign id throws.

type NestedTable = typeof topics | typeof sources | typeof methods;

/** A parent must be a row of the same taxonomy owned by the same teacher. */
async function assertOwnParent(
  table: NestedTable,
  parentId: string | null,
  ownerId: string
): Promise<void> {
  if (!parentId) return;
  const [row] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, parentId), eq(table.ownerId, ownerId)))
    .limit(1);
  if (!row) throw new Error("Parent topilmadi");
}

/**
 * Serialize per-owner code minting for one taxonomy table: two parallel
 * creates would otherwise read the same max(code). Transaction-scoped —
 * released at commit/rollback.
 */
async function lockOwnerCodes(
  tx: Pick<typeof db, "execute">,
  table: "topics" | "sources" | "age_categories" | "methods",
  ownerId: string
): Promise<void> {
  const key = `${table}.code:${ownerId}`;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
}

function assertTouched(rows: unknown[]): void {
  if (rows.length === 0) throw new Error("Topilmadi");
}

// --- Topics -----------------------------------------------------------------

export interface TopicInput {
  name: string;
  parentId: string | null;
  description: string | null;
}

export async function createTopic(
  input: TopicInput,
  ownerId: string
): Promise<string> {
  await assertOwnParent(topics, input.parentId, ownerId);
  // Read just max(code) instead of every code in the table — O(1) DB
  // round-trip vs. O(N) rows pulled across the wire. UNIQUE on
  // (owner_id, code) turns a race between two parallel creates into a
  // clean constraint error; the per-owner advisory lock keeps parallel
  // creates from reading the same max in the first place.
  return db.transaction(async (tx) => {
    await lockOwnerCodes(tx, "topics", ownerId);
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${topics.code})` })
      .from(topics)
      .where(eq(topics.ownerId, ownerId));
    const code = nextTopicCode(maxRow?.maxCode ? [maxRow.maxCode] : []);

    const [created] = await tx
      .insert(topics)
      .values({ ...input, code, ownerId })
      .returning({ id: topics.id });
    if (!created) throw new Error("Insert returned no rows");
    return created.id;
  });
}

export async function updateTopic(
  id: string,
  input: TopicInput,
  ownerId: string
): Promise<void> {
  await assertOwnParent(topics, input.parentId, ownerId);
  assertTouched(
    await db
      .update(topics)
      .set(input)
      .where(and(eq(topics.id, id), eq(topics.ownerId, ownerId)))
      .returning({ id: topics.id })
  );
}

/**
 * Delete a topic.
 *
 * The schema sets `topics.parentId` ON DELETE SET NULL, so child topics
 * survive but become roots. Junction table `problem_topics` is ON DELETE
 * RESTRICT — Postgres throws if any problem still references this topic,
 * and the action layer surfaces that as a friendly error.
 */
export async function deleteTopic(id: string, ownerId: string): Promise<void> {
  assertTouched(
    await db
      .delete(topics)
      .where(and(eq(topics.id, id), eq(topics.ownerId, ownerId)))
      .returning({ id: topics.id })
  );
}

export interface BulkTopicInput {
  name: string;
  parentId: string | null;
  description: string | null;
}

/**
 * Insert many topics in one transaction. All-or-nothing: any DB error
 * (including the UNIQUE collision two parallel admins could race into)
 * rolls back the batch — the action layer surfaces a friendly error
 * and the admin retries.
 *
 * Codes are minted sequentially in memory after one max(code) read,
 * then inserted in one VALUES (...), (...) statement. Parent ids come
 * from `validateTopicsBundle(…, ownerId)`, which only resolves the
 * owner's topics.
 */
export async function bulkCreateTopics(
  inputs: BulkTopicInput[],
  ownerId: string
): Promise<{ createdCodes: string[] }> {
  if (inputs.length === 0) return { createdCodes: [] };

  return db.transaction(async (tx) => {
    await lockOwnerCodes(tx, "topics", ownerId);
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${topics.code})` })
      .from(topics)
      .where(eq(topics.ownerId, ownerId));

    let runningMax = maxRow?.maxCode ?? "";
    // nextTopicCode only looks at the max of what it's passed, so we feed it
    // the running max one element at a time instead of accumulating the
    // whole list. Keeps allocations O(1) per row.
    const withCodes = inputs.map((input) => {
      const code = nextTopicCode(runningMax ? [runningMax] : []);
      runningMax = code;
      return { ...input, code, ownerId };
    });

    const inserted = await tx
      .insert(topics)
      .values(withCodes)
      .returning({ code: topics.code });

    return { createdCodes: inserted.map((r) => r.code) };
  });
}

// --- Sources ----------------------------------------------------------------

export interface SourceInput {
  name: string;
  parentId: string | null;
  logoStorageKey: string | null;
  description: string | null;
}

export async function createSource(
  input: SourceInput,
  ownerId: string
): Promise<string> {
  await assertOwnParent(sources, input.parentId, ownerId);
  // Same pattern as topics: SELECT max(code), assign next sequential.
  // UNIQUE turns a race into a clean error the caller can retry.
  return db.transaction(async (tx) => {
    await lockOwnerCodes(tx, "sources", ownerId);
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${sources.code})` })
      .from(sources)
      .where(eq(sources.ownerId, ownerId));
    const code = nextSourceCode(maxRow?.maxCode ? [maxRow.maxCode] : []);

    const [created] = await tx
      .insert(sources)
      .values({ ...input, code, ownerId })
      .returning({ id: sources.id });
    if (!created) throw new Error("Insert returned no rows");
    return created.id;
  });
}

export async function updateSource(
  id: string,
  input: SourceInput,
  ownerId: string
): Promise<void> {
  await assertOwnParent(sources, input.parentId, ownerId);
  assertTouched(
    await db
      .update(sources)
      .set(input)
      .where(and(eq(sources.id, id), eq(sources.ownerId, ownerId)))
      .returning({ id: sources.id })
  );
}

/** Like deleteTopic, ON DELETE RESTRICT trips on referencing problems. */
export async function deleteSource(id: string, ownerId: string): Promise<void> {
  assertTouched(
    await db
      .delete(sources)
      .where(and(eq(sources.id, id), eq(sources.ownerId, ownerId)))
      .returning({ id: sources.id })
  );
}

// --- Age categories ---------------------------------------------------------

export interface AgeCategoryInput {
  name: string;
  description: string | null;
}

export async function createAgeCategory(
  input: AgeCategoryInput,
  ownerId: string
): Promise<string> {
  // Same pattern as topics: SELECT max(code), assign next sequential.
  // UNIQUE turns a race into a clean error the caller can retry.
  return db.transaction(async (tx) => {
    await lockOwnerCodes(tx, "age_categories", ownerId);
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${ageCategories.code})` })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId));
    const code = nextAgeCategoryCode(maxRow?.maxCode ? [maxRow.maxCode] : []);

    const [created] = await tx
      .insert(ageCategories)
      .values({ ...input, code, ownerId })
      .returning({ id: ageCategories.id });
    if (!created) throw new Error("Insert returned no rows");
    return created.id;
  });
}

export async function updateAgeCategory(
  id: string,
  input: AgeCategoryInput,
  ownerId: string
): Promise<void> {
  assertTouched(
    await db
      .update(ageCategories)
      .set(input)
      .where(and(eq(ageCategories.id, id), eq(ageCategories.ownerId, ownerId)))
      .returning({ id: ageCategories.id })
  );
}

/**
 * Junction `problem_age_categories` is ON DELETE RESTRICT — Postgres
 * throws if any problem still uses this category. The action layer
 * surfaces it as a friendly "Avval masalalarni boshqa toifaga ko'chiring"
 * message.
 */
export async function deleteAgeCategory(
  id: string,
  ownerId: string
): Promise<void> {
  assertTouched(
    await db
      .delete(ageCategories)
      .where(and(eq(ageCategories.id, id), eq(ageCategories.ownerId, ownerId)))
      .returning({ id: ageCategories.id })
  );
}

// --- Methods ----------------------------------------------------------------

export interface MethodInput {
  name: string;
  parentId: string | null;
  description: string | null;
}

export async function createMethod(
  input: MethodInput,
  ownerId: string
): Promise<string> {
  await assertOwnParent(methods, input.parentId, ownerId);
  // Same `select max(code)` + sequential mint pattern as topics — UNIQUE
  // on (owner_id, code) turns parallel-creator races into clean errors.
  return db.transaction(async (tx) => {
    await lockOwnerCodes(tx, "methods", ownerId);
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${methods.code})` })
      .from(methods)
      .where(eq(methods.ownerId, ownerId));
    const code = nextMethodCode(maxRow?.maxCode ? [maxRow.maxCode] : []);

    const [created] = await tx
      .insert(methods)
      .values({ ...input, code, ownerId })
      .returning({ id: methods.id });
    if (!created) throw new Error("Insert returned no rows");
    return created.id;
  });
}

export async function updateMethod(
  id: string,
  input: MethodInput,
  ownerId: string
): Promise<void> {
  await assertOwnParent(methods, input.parentId, ownerId);
  assertTouched(
    await db
      .update(methods)
      .set(input)
      .where(and(eq(methods.id, id), eq(methods.ownerId, ownerId)))
      .returning({ id: methods.id })
  );
}

/**
 * Delete a method. Schema sets `methods.parentId` ON DELETE SET NULL so
 * children survive as roots; `problem_methods` is ON DELETE RESTRICT so
 * Postgres throws if any problem still uses it and the action layer
 * surfaces that as a friendly error (mirror of `deleteTopic`).
 */
export async function deleteMethod(id: string, ownerId: string): Promise<void> {
  assertTouched(
    await db
      .delete(methods)
      .where(and(eq(methods.id, id), eq(methods.ownerId, ownerId)))
      .returning({ id: methods.id })
  );
}
