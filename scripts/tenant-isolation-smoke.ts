// Phase 1.2 tenant isolation: two throwaway teachers, each with their
// own taxonomy + one problem. Asserts every owner-scoped lib query only
// returns the caller's rows, and that cross-owner mutations / links are
// rejected. Everything is deleted again in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/tenant-isolation-smoke.ts

import "../src/db/load-env";

import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import {
  users,
  problems,
  topics,
  sources,
  methods,
  ageCategories,
} from "../src/db/schema";
import {
  createProblemTx,
  updateProblemTx,
  deleteProblemTx,
  bulkDeleteProblemsTx,
  bulkUpdateProblemsTx,
} from "../src/lib/problems/mutations";
import {
  getProblemByCode,
  getProblemById,
  getProblemsForPrint,
  listProblems,
} from "../src/lib/problems/queries";
import {
  createTopic,
  createSource,
  createMethod,
  createAgeCategory,
  updateTopic,
  deleteTopic,
  deleteSource,
} from "../src/lib/taxonomy/mutations";
import {
  listTopicsWithCounts,
  listSourcesWithCounts,
  listMethodsWithCounts,
  listAgeCategoriesWithCounts,
  listTopicsForSource,
} from "../src/lib/taxonomy/queries";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function rejects(fn: () => Promise<unknown>, label: string) {
  try {
    await fn();
  } catch {
    return;
  }
  throw new Error(`expected rejection: ${label}`);
}

interface Tenant {
  id: string;
  topicId: string;
  topicCode: string;
  sourceId: string;
  sourceCode: string;
  methodId: string;
  ageId: string;
  problemId: string;
  problemCode: string;
}

const SUFFIX = `iso-${Date.now()}`;

async function makeTenant(tag: string): Promise<Tenant> {
  const [u] = await db
    .insert(users)
    .values({
      email: `${tag}-${SUFFIX}@example.test`,
      passwordHash: "!unusable",
      fullName: `Isolation ${tag}`,
      isTeacher: true,
    })
    .returning({ id: users.id });
  const id = u!.id;
  const topicId = await createTopic({ name: `T ${tag}`, parentId: null, description: null }, id);
  const sourceId = await createSource(
    { name: `S ${tag}`, parentId: null, logoStorageKey: null, description: null },
    id
  );
  const methodId = await createMethod({ name: `M ${tag}`, parentId: null, description: null }, id);
  const ageId = await createAgeCategory({ name: `A ${tag}`, description: null }, id);
  const p = await createProblemTx(
    { bodyMd: `Problem ${tag}`, sourceId, topicIds: [topicId], ageCategoryIds: [ageId], methodIds: [methodId] },
    id
  );
  const [t] = await db.select({ code: topics.code }).from(topics).where(eq(topics.id, topicId));
  const [s] = await db.select({ code: sources.code }).from(sources).where(eq(sources.id, sourceId));
  return { id, topicId, topicCode: t!.code, sourceId, sourceCode: s!.code, methodId, ageId, problemId: p.id, problemCode: p.code };
}

async function main() {
  const tenants: Tenant[] = [];
  try {
    const a = await makeTenant("a");
    tenants.push(a);
    const b = await makeTenant("b");
    tenants.push(b);

    // Fresh teachers number their taxonomy from 000001 — same codes, different owners.
    assert(a.topicCode === "T000001" && b.topicCode === "T000001", `per-owner topic codes (${a.topicCode}, ${b.topicCode})`);
    assert(a.sourceCode === b.sourceCode, "per-owner source codes");
    assert(a.problemCode !== b.problemCode, "problem codes stay global");
    console.log(`[1] per-owner taxonomy codes, global problem codes ok`);

    // Reads: each owner sees exactly its own rows.
    for (const [me, other] of [[a, b], [b, a]] as const) {
      const list = await listProblems(me.id, {}, { field: "createdAt", direction: "desc" }, 1, 50);
      assert(list.total === 1 && list.rows[0]?.id === me.problemId, `listProblems own only (${list.total})`);
      const byCode = await listProblems(me.id, { topicCodes: ["T000001"], sourceCodes: [me.sourceCode] }, { field: "code", direction: "asc" }, 1, 50);
      assert(byCode.total === 1 && byCode.rows[0]?.id === me.problemId, "code filters resolve in own taxonomy");
      assert((await getProblemByCode(me.id, other.problemCode)) === null, "foreign problem code → null");
      assert((await getProblemById(me.id, other.problemId)) === null, "foreign problem id → null");
      assert((await getProblemByCode(me.id, me.problemCode))?.id === me.problemId, "own problem by code");
      const print = await getProblemsForPrint(me.id, [me.problemId, other.problemId]);
      assert(print.length === 1 && print[0]!.id === me.problemId, "print drops foreign ids");

      const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort().join();
      assert(ids(await listTopicsWithCounts(me.id)) === me.topicId, "topics own only");
      assert(ids(await listSourcesWithCounts(me.id)) === me.sourceId, "sources own only");
      assert(ids(await listMethodsWithCounts(me.id)) === me.methodId, "methods own only");
      assert(ids(await listAgeCategoriesWithCounts(me.id)) === me.ageId, "age categories own only");
      assert((await listTopicsForSource(me.id, other.sourceId)).length === 0, "foreign source subtree empty");
    }
    console.log(`[2] queries return only the owner's rows`);

    // Writes: cross-owner links and mutations are rejected.
    await rejects(
      () => createProblemTx({ bodyMd: "x", sourceId: b.sourceId, topicIds: [a.topicId], ageCategoryIds: [a.ageId] }, a.id),
      "create with foreign source"
    );
    await rejects(
      () => createProblemTx({ bodyMd: "x", sourceId: a.sourceId, topicIds: [b.topicId], ageCategoryIds: [a.ageId] }, a.id),
      "create with foreign topic"
    );
    await rejects(
      () => createProblemTx({ bodyMd: "x", sourceId: a.sourceId, topicIds: [a.topicId], ageCategoryIds: [b.ageId] }, a.id),
      "create with foreign age category"
    );
    await rejects(
      () => createProblemTx({ bodyMd: "x", sourceId: a.sourceId, topicIds: [a.topicId], ageCategoryIds: [a.ageId], methodIds: [b.methodId] }, a.id),
      "create with foreign method"
    );
    await rejects(
      () => updateProblemTx(b.problemId, { bodyMd: "hijack", sourceId: a.sourceId, topicIds: [a.topicId], ageCategoryIds: [a.ageId] }, a.id),
      "update foreign problem"
    );
    await rejects(() => deleteProblemTx(b.problemId, a.id), "delete foreign problem");
    await rejects(() => bulkDeleteProblemsTx([a.problemId, b.problemId], a.id), "bulk delete incl. foreign");
    await rejects(() => bulkUpdateProblemsTx({ ids: [b.problemId], sourceId: b.sourceId }, a.id), "bulk update foreign problem");
    await rejects(() => bulkUpdateProblemsTx({ ids: [a.problemId], topicIds: [b.topicId] }, a.id), "bulk update to foreign topic");
    await rejects(() => updateTopic(b.topicId, { name: "hijack", parentId: null, description: null }, a.id), "update foreign topic");
    await rejects(() => deleteTopic(b.topicId, a.id), "delete foreign topic");
    await rejects(() => deleteSource(b.sourceId, a.id), "delete foreign source");
    await rejects(() => createTopic({ name: "child", parentId: b.topicId, description: null }, a.id), "foreign parent topic");

    const [bProblem] = await db.select().from(problems).where(eq(problems.id, b.problemId));
    assert(bProblem?.bodyMd === "Problem b", "b's problem untouched");
    const [bTopic] = await db.select().from(topics).where(eq(topics.id, b.topicId));
    assert(bTopic?.name === "T b", "b's topic untouched");
    console.log(`[3] cross-owner mutations and links rejected, data untouched`);
  } finally {
    const ids = tenants.map((t) => t.id);
    if (ids.length) {
      await db.delete(problems).where(inArray(problems.createdBy, ids));
      await db.delete(topics).where(inArray(topics.ownerId, ids));
      await db.delete(sources).where(inArray(sources.ownerId, ids));
      await db.delete(methods).where(inArray(methods.ownerId, ids));
      await db.delete(ageCategories).where(inArray(ageCategories.ownerId, ids));
      await db.delete(users).where(inArray(users.id, ids));
    }
    // A failed makeTenant may leave a user without a Tenant record.
    const strays = await db.select({ id: users.id }).from(users).where(eq(users.fullName, "Isolation a"));
    if (strays.length) console.warn(`[cleanup] ${strays.length} stray user(s) left`);
  }
  console.log("\nTenant isolation smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Tenant isolation smoke FAILED:", e);
  process.exit(1);
});
