// Phase 2.1 problem solutions: create / reorder / edit / delete, image-key
// tracking + orphan detection, owner isolation, and cascade on problem
// delete. Two throwaway teachers; everything is removed in `finally`.
// Never touches R2: only the *Tx lib functions run (they return orphan
// keys, they don't delete objects).
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/solutions-smoke.ts

import "../src/db/load-env";

// getProblemsForPrint builds public URLs; a placeholder base is enough
// (no R2 request is made here).
process.env.R2_ACCOUNT_ID ??= "smoke";
process.env.R2_ACCESS_KEY_ID ??= "smoke";
process.env.R2_SECRET_ACCESS_KEY ??= "smoke";
process.env.R2_BUCKET_NAME ??= "smoke";
process.env.R2_PUBLIC_URL ??= "https://r2.invalid";

import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import {
  users,
  problems,
  topics,
  sources,
  methods,
  ageCategories,
  problemSolutions,
  solutionImages,
} from "../src/db/schema";
import { createProblemTx, deleteProblemTx } from "../src/lib/problems/mutations";
import {
  createSolutionTx,
  updateSolutionTx,
  deleteSolutionTx,
  reorderSolutionsTx,
  listSolutions,
} from "../src/lib/problems/solutions";
import { getProblemsForPrint, listProblems } from "../src/lib/problems/queries";
import {
  createTopic,
  createSource,
  createMethod,
  createAgeCategory,
} from "../src/lib/taxonomy/mutations";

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

const SUFFIX = `sol-${Date.now()}`;

async function makeTeacher(tag: string) {
  const [u] = await db
    .insert(users)
    .values({
      email: `${tag}-${SUFFIX}@example.test`,
      passwordHash: "!unusable",
      fullName: `Solutions ${tag}`,
      isTeacher: true,
    })
    .returning({ id: users.id });
  const id = u!.id;
  const topicId = await createTopic({ name: `T ${tag}`, parentId: null, description: null }, id);
  const sourceId = await createSource(
    { name: `S ${tag}`, parentId: null, logoStorageKey: null, description: null },
    id
  );
  await createMethod({ name: `M ${tag}`, parentId: null, description: null }, id);
  const ageId = await createAgeCategory({ name: `A ${tag}`, description: null }, id);
  const p = await createProblemTx(
    { bodyMd: `Problem ${tag}`, sourceId, topicIds: [topicId], ageCategoryIds: [ageId] },
    id
  );
  return { id, problemId: p.id, problemCode: p.code, sourceId, topicId, ageId };
}

const bodies = async (ownerId: string, problemId: string) =>
  (await listSolutions(ownerId, problemId)).map((s) => s.bodyMd);

const trackedKeys = async (solutionId: string) =>
  (
    await db
      .select({ k: solutionImages.storageKey })
      .from(solutionImages)
      .where(eq(solutionImages.solutionId, solutionId))
  )
    .map((r) => r.k)
    .sort();

async function main() {
  const teacherIds: string[] = [];
  try {
    const a = await makeTeacher("a");
    teacherIds.push(a.id);
    const b = await makeTeacher("b");
    teacherIds.push(b.id);
    const key = (name: string) => `problems/${a.problemId}/${name}.png`;

    // [1] create 3 solutions — appended in order, images tracked from the body.
    const s1 = (await createSolutionTx(a.problemId, "Birinchi $x^2$", a.id)).id;
    const s2 = (
      await createSolutionTx(
        a.problemId,
        `Ikkinchi ![chizma](r2:${key("img2")})\n\n![](r2:problems/imported/1/foreign.png)`,
        a.id
      )
    ).id;
    const s3 = (await createSolutionTx(a.problemId, "Uchinchi $\\frac{1}{2}$", a.id)).id;
    assert(
      (await bodies(a.id, a.problemId)).join("|") ===
        `Birinchi $x^2$|Ikkinchi ![chizma](r2:${key("img2")})\n\n![](r2:problems/imported/1/foreign.png)|Uchinchi $\\frac{1}{2}$`,
      "3 solutions in creation order"
    );
    assert(
      (await trackedKeys(s2)).join() === key("img2"),
      "only the problem-prefix key is tracked"
    );
    console.log("[1] create 3 solutions + image tracking ok");

    // [2] reorder.
    await reorderSolutionsTx(a.problemId, [s3, s1, s2], a.id);
    let ids = (await listSolutions(a.id, a.problemId)).map((s) => s.id);
    assert(ids.join() === [s3, s1, s2].join(), "reordered");
    await rejects(() => reorderSolutionsTx(a.problemId, [s3, s1], a.id), "reorder missing id");
    await rejects(() => reorderSolutionsTx(a.problemId, [s3, s1, s1], a.id), "reorder duplicate id");
    console.log("[2] reorder ok, stale lists rejected");

    // [3] edit — body replaced, dropped image key reported as orphan.
    let res = await updateSolutionTx(s2, `Ikkinchi (tahrir) ![b](r2:${key("img3")})`, a.id);
    assert(res.orphanStorageKeys.join() === key("img2"), `edit orphans img2 (${res.orphanStorageKeys})`);
    assert((await trackedKeys(s2)).join() === key("img3"), "edit re-tracks img3");
    // A key still referenced elsewhere is not an orphan: paste img3 into s1 too.
    await updateSolutionTx(s1, `Birinchi ![](r2:${key("img3")})`, a.id);
    res = await updateSolutionTx(s2, "Ikkinchi (rasmsiz)", a.id);
    assert(res.orphanStorageKeys.length === 0, "key still used by s1 is kept");
    assert(
      (await bodies(a.id, a.problemId))[2] === "Ikkinchi (rasmsiz)",
      "edited body persisted in place"
    );
    console.log("[3] edit + orphan detection ok");

    // [4] print carries solutions in order with resolved image URLs.
    const [print] = await getProblemsForPrint(a.id, [a.problemId]);
    assert(print?.solutions.length === 3, "print has 3 solutions");
    assert(print.solutions[0]!.bodyMd.startsWith("Uchinchi"), "print order follows position");
    assert(
      print.solutions[1]!.bodyMd.includes(`https://r2.invalid/${key("img3")}`) &&
        print.solutions[1]!.images[0]?.url === `https://r2.invalid/${key("img3")}`,
      "print resolves solution image refs"
    );
    console.log("[4] print query ok");

    // [5] list mark + filter.
    const sort = { field: "createdAt", direction: "desc" } as const;
    const all = await listProblems(a.id, {}, sort, 1, 10);
    assert(all.rows[0]?.hasSolutions === true, "list marks solved problem");
    assert((await listProblems(a.id, { hasSolutions: true }, sort, 1, 10)).total === 1, "filter yes");
    assert((await listProblems(a.id, { hasSolutions: false }, sort, 1, 10)).total === 0, "filter no");
    assert((await listProblems(b.id, { hasSolutions: false }, sort, 1, 10)).total === 1, "b: filter no");
    console.log("[5] list mark + filter ok");

    // [6] owner isolation — b can neither read nor touch a's solutions.
    assert((await listSolutions(b.id, a.problemId)).length === 0, "b cannot list a's solutions");
    assert(
      (await getProblemsForPrint(b.id, [a.problemId])).length === 0,
      "b cannot print a's problem"
    );
    await rejects(() => createSolutionTx(a.problemId, "hijack", b.id), "b create on a's problem");
    await rejects(() => updateSolutionTx(s1, "hijack", b.id), "b edit a's solution");
    await rejects(() => deleteSolutionTx(s1, b.id), "b delete a's solution");
    await rejects(() => reorderSolutionsTx(a.problemId, [s1, s2, s3], b.id), "b reorder a's");
    // Solution ids of another problem can't be smuggled into a reorder.
    const bs = (await createSolutionTx(b.problemId, "b yechim", b.id)).id;
    await rejects(() => reorderSolutionsTx(b.problemId, [bs, s1], b.id), "b reorder with a's id");
    assert((await listSolutions(a.id, a.problemId)).length === 3, "a's solutions untouched");
    assert((await bodies(a.id, a.problemId)).every((x) => !x.includes("hijack")), "no hijacked body");
    console.log("[6] owner isolation ok");

    // [7] delete — orphan keys exclude ones still referenced.
    res = await deleteSolutionTx(s1, a.id);
    assert(res.orphanStorageKeys.join() === key("img3"), `delete orphans img3 (${res.orphanStorageKeys})`);
    ids = (await listSolutions(a.id, a.problemId)).map((s) => s.id);
    assert(ids.join() === [s3, s2].join(), "deleted, order kept");
    console.log("[7] delete ok");

    // [8] problem delete cascades solutions + image rows and reports keys.
    await updateSolutionTx(s3, `Uchinchi ![](r2:${key("img4")})`, a.id);
    const del = await deleteProblemTx(a.problemId, a.id);
    assert(del.orphanStorageKeys.includes(key("img4")), "problem delete reports solution image key");
    const left = await db
      .select({ id: problemSolutions.id })
      .from(problemSolutions)
      .where(eq(problemSolutions.problemId, a.problemId));
    assert(left.length === 0, "solutions cascaded");
    const leftImages = await db
      .select({ id: solutionImages.id })
      .from(solutionImages)
      .where(inArray(solutionImages.solutionId, [s2, s3]));
    assert(leftImages.length === 0, "solution images cascaded");
    console.log("[8] cascade on problem delete ok");
  } finally {
    if (teacherIds.length) {
      await db.delete(problems).where(inArray(problems.createdBy, teacherIds));
      await db.delete(topics).where(inArray(topics.ownerId, teacherIds));
      await db.delete(sources).where(inArray(sources.ownerId, teacherIds));
      await db.delete(methods).where(inArray(methods.ownerId, teacherIds));
      await db.delete(ageCategories).where(inArray(ageCategories.ownerId, teacherIds));
      await db.delete(users).where(inArray(users.id, teacherIds));
    }
  }
  console.log("\nSolutions smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Solutions smoke FAILED:", e);
  process.exit(1);
});
