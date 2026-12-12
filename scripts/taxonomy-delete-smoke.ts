// Smoke for taxonomy deletion (src/lib/taxonomy/delete.ts): lifting
// children, deleting a branch, a selection holding a parent and its
// child, deleting everything; problems/tests are kept and only unlinked;
// one transaction (a failing step rolls everything back); a 600-node tree
// in a few statements; the slug is free again for an XLSX import; the
// admin-only gate. Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/taxonomy-delete-smoke.ts

import "../src/db/load-env";
import ExcelJS from "exceljs";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  auditLog,
  problemAgeCategories,
  problemTopics,
  problems,
  sources,
  testQuestionAgeCategories,
  testQuestionTopics,
  testQuestions,
  topics,
  users,
} from "../src/db/schema";
import {
  deleteGateError,
  deleteTaxonomyNodes,
  previewTaxonomyDelete,
  DELETE_ALL_WORD,
} from "../src/lib/taxonomy/delete";
import { executeTaxonomyImport, parseTaxonomyXlsx, validateTaxonomyBundle } from "../src/lib/taxonomy/taxonomy-xlsx";
import { formatProblemCode } from "../src/lib/problems/codes";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const tag = Date.now().toString(36);
let codeSeq = 0;
let problemSeq = 0;
let testSeq = 0;
/** Test codes are global T + 7 digits: a random block far above real ones. */
const testBase = 9_000_000 + Math.floor(Math.random() * 900) * 1000;

async function nextProblemCode(): Promise<string> {
  const [r] = (await db.execute(sql`SELECT max(code) AS m FROM problems`)) as unknown as { m: string | null }[];
  const n = Math.max(Number(r?.m?.slice(1) ?? 0), problemSeq) + 1;
  problemSeq = n;
  return formatProblemCode(n);
}

async function main() {
  const [admin] = await db
    .insert(users)
    .values({ email: `tdel-${tag}@smoke.test`, passwordHash: "x", fullName: `TDel ${tag}`, isTeacher: true, isAdmin: true })
    .returning();
  const [other] = await db
    .insert(users)
    .values({ email: `tdel-o-${tag}@smoke.test`, passwordHash: "x", fullName: `TDel O ${tag}`, isTeacher: true })
    .returning();
  const A = admin!.id;
  const O = other!.id;
  const owners = [A, O];

  const topic = async (owner: string, name: string, parentId: string | null, slug: string | null = null) =>
    (await db.insert(topics).values({ ownerId: owner, code: `T${String(++codeSeq).padStart(6, "0")}`, name, parentId, slug }).returning())[0]!;
  const source = async (owner: string, name: string, parentId: string | null) =>
    (await db.insert(sources).values({ ownerId: owner, code: `S${String(++codeSeq).padStart(6, "0")}`, name, parentId }).returning())[0]!;
  const age = async (owner: string, name: string) =>
    (await db.insert(ageCategories).values({ ownerId: owner, code: `A${String(++codeSeq).padStart(6, "0")}`, name }).returning())[0]!;
  const problem = async (owner: string, sourceId: string | null, topicIds: string[], ageIds: string[]) => {
    const [p] = await db.insert(problems).values({ code: await nextProblemCode(), bodyMd: "x", sourceId, createdBy: owner }).returning();
    if (topicIds.length) await db.insert(problemTopics).values(topicIds.map((topicId) => ({ problemId: p!.id, topicId })));
    if (ageIds.length) await db.insert(problemAgeCategories).values(ageIds.map((ageCategoryId) => ({ problemId: p!.id, ageCategoryId })));
    return p!;
  };
  const test = async (owner: string, sourceId: string | null, topicIds: string[], ageIds: string[]) => {
    const [q] = await db
      .insert(testQuestions)
      .values({ code: `T${testBase + ++testSeq}`, ownerId: owner, kind: "open", bodyMd: "q", sourceId })
      .returning();
    if (topicIds.length) await db.insert(testQuestionTopics).values(topicIds.map((topicId) => ({ questionId: q!.id, topicId })));
    if (ageIds.length)
      await db.insert(testQuestionAgeCategories).values(ageIds.map((ageCategoryId) => ({ questionId: q!.id, ageCategoryId })));
    return q!;
  };
  const parentOf = async (id: string) => (await db.select().from(topics).where(eq(topics.id, id)))[0]?.parentId;
  const exists = async (id: string) => (await db.select({ id: topics.id }).from(topics).where(eq(topics.id, id))).length === 1;
  const topicLinks = async (problemId: string) =>
    (await db.select().from(problemTopics).where(eq(problemTopics.problemId, problemId))).map((r) => r.topicId);

  try {
    // ---- 0. Gate -------------------------------------------------------
    assert(deleteGateError(null, false) !== null, "guest refused");
    assert(deleteGateError({ isAdmin: false, isTeacher: true }, false) === "Bu amal faqat admin uchun", "teacher refused");
    assert(deleteGateError({ isAdmin: true, isTeacher: true }, true) !== null, "view mode refused");
    assert(deleteGateError({ isAdmin: true, isTeacher: true }, false) === null, "admin allowed");
    console.log("[0] gate: guest / non-admin teacher / view mode refused, admin allowed");

    // ---- 1. Lift (default) --------------------------------------------
    //  R ─ B ─ C ─ E          R ─ D
    const R = await topic(A, "R", null);
    const B = await topic(A, "B", R.id);
    const C = await topic(A, "C", B.id);
    const E = await topic(A, "E", C.id);
    const D = await topic(A, "D", R.id);
    const pE = await problem(A, null, [E.id], []);
    const pBoth = await problem(A, null, [E.id, D.id], []);
    const tC = await test(A, null, [C.id], []);

    const prevB = await previewTaxonomyDelete({ kind: "topics", ownerId: A, mode: "lift", ids: [B.id] });
    assert(prevB.nodes === 1 && prevB.lifted === 1 && prevB.descendants === 0 && prevB.problems === 0, JSON.stringify(prevB));
    const r1 = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "lift", ids: [B.id] });
    assert(JSON.stringify(r1) === JSON.stringify(prevB), "result = preview");
    assert(!(await exists(B.id)) && (await parentOf(C.id)) === R.id, "C lifted one level, under R");
    assert((await topicLinks(pE.id)).join() === E.id, "problem link of E kept");

    // A lifted selection: C and E's parent… delete C (holds a test) — E goes up to R.
    const r2 = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "lift", ids: [C.id] });
    assert(r2.tests === 1 && r2.lifted === 1, JSON.stringify(r2));
    assert((await parentOf(E.id)) === R.id, "E under R");
    assert((await db.select().from(testQuestions).where(eq(testQuestions.id, tC.id))).length === 1, "test kept");
    assert((await db.select().from(testQuestionTopics).where(eq(testQuestionTopics.questionId, tC.id))).length === 0, "test unlinked");

    // Deleting a root lifts its children to roots.
    const r3 = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "lift", ids: [R.id] });
    assert(r3.lifted === 2 && (await parentOf(E.id)) === null && (await parentOf(D.id)) === null, "children of a root become roots");
    assert((await topicLinks(pBoth.id)).sort().join() === [E.id, D.id].sort().join(), "links to surviving nodes untouched");
    console.log("[1] lift: children move up one level (root → roots), problems/tests kept, preview = result");

    // ---- 2. Branch ------------------------------------------------------
    //  X ─ Y ─ Z(p1,p2,test)   X ─ W(p2)      untouched: E, D
    const X = await topic(A, "X", null);
    const Y = await topic(A, "Y", X.id);
    const Z = await topic(A, "Z", Y.id);
    const W = await topic(A, "W", X.id);
    const p1 = await problem(A, null, [Z.id], []);
    const p2 = await problem(A, null, [Z.id, W.id, D.id], []);
    const tZ = await test(A, null, [Z.id], []);
    const prevX = await previewTaxonomyDelete({ kind: "topics", ownerId: A, mode: "branch", ids: [X.id] });
    assert(
      prevX.nodes === 4 && prevX.descendants === 3 && prevX.problems === 2 && prevX.tests === 1 && prevX.lifted === 0,
      `branch preview ${JSON.stringify(prevX)}`
    );
    const rX = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "branch", ids: [X.id] });
    assert(JSON.stringify(rX) === JSON.stringify(prevX), "branch result = preview");
    for (const n of [X, Y, Z, W]) assert(!(await exists(n.id)), `${n.name} deleted`);
    assert((await exists(D.id)) && (await exists(E.id)), "outside the branch untouched");
    assert((await db.select().from(problems).where(inArray(problems.id, [p1.id, p2.id]))).length === 2, "problems kept");
    assert((await topicLinks(p1.id)).length === 0 && (await topicLinks(p2.id)).join() === D.id, "only links into the branch removed");
    assert((await db.select().from(testQuestions).where(eq(testQuestions.id, tZ.id))).length === 1, "test kept");
    console.log("[2] branch: node + 3 inner nodes gone, 2 problems + 1 test unlinked (kept), other links stay");

    // ---- 3. Selection with parent AND child (bulk) -----------------------
    const P = await topic(A, "P", null);
    const Q = await topic(A, "Q", P.id);
    const S = await topic(A, "S", Q.id);
    const K = await topic(A, "K", S.id);
    const lone = await topic(A, "Lone", null);
    const pk = await problem(A, null, [K.id], []);
    // branch over {P, Q, lone}: Q is inside P's branch — counted once.
    const pb = await previewTaxonomyDelete({ kind: "topics", ownerId: A, mode: "branch", ids: [P.id, Q.id, lone.id, Q.id] });
    assert(pb.nodes === 5 && pb.descendants === 2 && pb.problems === 1, `bulk branch preview ${JSON.stringify(pb)}`);
    // lift over {P, Q}: S climbs past both to the root, K stays under S.
    const rl = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "lift", ids: [P.id, Q.id] });
    assert(rl.nodes === 2 && rl.lifted === 1, JSON.stringify(rl));
    assert((await parentOf(S.id)) === null && (await parentOf(K.id)) === S.id, "S → root, K stays under S");
    assert((await topicLinks(pk.id)).join() === K.id, "K's problem untouched");
    const rb = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "branch", ids: [S.id, K.id, lone.id] });
    assert(rb.nodes === 3 && rb.problems === 1, `bulk branch with child also selected ${JSON.stringify(rb)}`);
    // A stale second click: nothing left → a clear error, nothing written.
    let stale: unknown = null;
    try {
      await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "branch", ids: [S.id] });
    } catch (e) {
      stale = e;
    }
    assert(stale instanceof Error && /topilmadi/.test(stale.message), "second delete of the same nodes → error, no double delete");
    console.log("[3] bulk: parent + child selected → each node once (lift and branch), stale repeat refused");

    // ---- 4. Owner scope -------------------------------------------------
    const foreign = await topic(O, "Foreign", null);
    let scoped: unknown = null;
    try {
      await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "branch", ids: [foreign.id] });
    } catch (e) {
      scoped = e;
    }
    assert(scoped instanceof Error && (await exists(foreign.id)), "another teacher's node can't be deleted");
    console.log("[4] another owner's ids are ignored");

    // ---- 5. All-or-nothing ---------------------------------------------
    const T1 = await topic(A, "T1", null);
    const T2 = await topic(A, "T2", T1.id);
    const pt = await problem(A, null, [T2.id], []);
    let rolled: unknown = null;
    try {
      // The audit row is the last write; an actor that doesn't exist
      // fails its FK, after the links and nodes were already deleted.
      await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: "00000000-0000-4000-8000-000000000000", mode: "branch", ids: [T1.id] });
    } catch (e) {
      rolled = e;
    }
    assert(rolled, "failing audit write throws");
    assert((await exists(T1.id)) && (await exists(T2.id)) && (await topicLinks(pt.id)).join() === T2.id, "everything rolled back");
    console.log("[5] a failure at the last step rolls the whole delete back");

    // ---- 6. Sources and age categories ---------------------------------
    const S1 = await source(A, "Olimpiada", null);
    const S2 = await source(A, "IMC", S1.id);
    const S3 = await source(A, "2020", S2.id);
    const ps = await problem(A, S3.id, [D.id], []);
    const ts = await test(A, S3.id, [], []);
    const rs = await deleteTaxonomyNodes({ kind: "sources", ownerId: A, actorId: A, mode: "lift", ids: [S2.id] });
    assert(rs.lifted === 1 && (await db.select().from(sources).where(eq(sources.id, S3.id)))[0]!.parentId === S1.id, "source lifted");
    const rs2 = await deleteTaxonomyNodes({ kind: "sources", ownerId: A, actorId: A, mode: "branch", ids: [S1.id] });
    assert(rs2.nodes === 2 && rs2.problems === 1 && rs2.tests === 1, JSON.stringify(rs2));
    const [psAfter] = await db.select().from(problems).where(eq(problems.id, ps.id));
    assert(psAfter && psAfter.sourceId === null, "problem kept, now without a source");
    assert((await db.select().from(testQuestions).where(eq(testQuestions.id, ts.id)))[0]!.sourceId === null, "test without a source");

    const A1 = await age(A, "5-sinf");
    const A2 = await age(A, "6-sinf");
    const pa = await problem(A, null, [], [A1.id, A2.id]);
    await test(A, null, [], [A1.id]);
    const ra = await deleteTaxonomyNodes({ kind: "age_categories", ownerId: A, actorId: A, mode: "lift", ids: [A1.id] });
    assert(ra.nodes === 1 && ra.problems === 1 && ra.tests === 1, JSON.stringify(ra));
    const left = await db.select().from(problemAgeCategories).where(eq(problemAgeCategories.problemId, pa.id));
    assert(left.length === 1 && left[0]!.ageCategoryId === A2.id, "only the deleted category's link removed");
    console.log("[6] sources: problems/tests become source-less (kept); age categories: links removed");

    // ---- 7. Slug is free for an XLSX import -----------------------------
    const slugged = await topic(A, "Tengsizliklar", null, "N1.5");
    await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "lift", ids: [slugged.id] });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("mavzular");
    ws.addRow(["name", "slug", "description", "parent_id", "parent_slug"]);
    ws.addRow(["Tengsizliklar (yangi)", "N1.5", "", "", ""]);
    const parsed = await parseTaxonomyXlsx(new Uint8Array(await wb.xlsx.writeBuffer()), "topics");
    const report = await validateTaxonomyBundle(parsed, A);
    assert(report.errorCount === 0 && report.bundleErrors.length === 0, `import validation: ${JSON.stringify(report)}`);
    const imported = await executeTaxonomyImport("topics", report, A);
    assert(imported.length === 1 && imported[0]!.status === "created", `slug reused by a new node: ${JSON.stringify(imported)}`);
    console.log("[7] deleted node's slug: XLSX import creates a new node with it, no conflict");

    // ---- 8. Large tree: 600 nodes, one branch delete ----------------------
    const big = await topic(A, "Big", null);
    let level = [big.id];
    let made = 1;
    const values: { id: string; parent: string }[] = [];
    while (made < 600) {
      const next: string[] = [];
      for (const parent of level) {
        for (let i = 0; i < 5 && made < 600; i++) {
          const id = crypto.randomUUID();
          values.push({ id, parent });
          next.push(id);
          made++;
        }
      }
      level = next;
    }
    await db.insert(topics).values(
      values.map((v) => ({ id: v.id, ownerId: A, code: `T${String(++codeSeq).padStart(6, "0")}`, name: v.id.slice(0, 8), parentId: v.parent }))
    );
    const leafIds = values.slice(-50).map((v) => v.id);
    const pbig = await problem(A, null, leafIds.slice(0, 10), []);
    const t0 = Date.now();
    const rBig = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "branch", ids: [big.id] });
    const ms = Date.now() - t0;
    assert(rBig.nodes === 600 && rBig.descendants === 599 && rBig.problems === 1, JSON.stringify(rBig));
    assert((await topicLinks(pbig.id)).length === 0, "big branch unlinked");
    assert(ms < 10_000, `600-node branch took ${ms} ms`);
    // Lift over 300 selected nodes at once.
    const big2 = await topic(A, "Big2", null);
    const kids = Array.from({ length: 300 }, () => crypto.randomUUID());
    await db.insert(topics).values(kids.map((id, i) => ({ id, ownerId: A, code: `T${String(++codeSeq).padStart(6, "0")}`, name: `k${i}`, parentId: i === 0 ? big2.id : kids[i - 1]! })));
    const t1 = Date.now();
    const rChain = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "lift", ids: [big2.id, ...kids.slice(0, 299)] });
    assert(rChain.nodes === 300 && rChain.lifted === 1 && (await parentOf(kids[299]!)) === null, `300-deep chain lift ${JSON.stringify(rChain)}`);
    console.log(`[8] 600-node branch in ${ms} ms; 300-deep chain lifted in ${Date.now() - t1} ms (one statement each step)`);

    // ---- 9. Delete all + audit ------------------------------------------
    const before = (await db.select({ id: topics.id }).from(topics).where(eq(topics.ownerId, A))).length;
    assert(before > 0, "something to delete");
    const all = await previewTaxonomyDelete({ kind: "topics", ownerId: A, mode: "all", ids: [] });
    const rAll = await deleteTaxonomyNodes({ kind: "topics", ownerId: A, actorId: A, mode: "all", ids: [] });
    assert(rAll.nodes === before && all.nodes === before, `all: ${rAll.nodes}/${before}`);
    assert((await db.select().from(topics).where(eq(topics.ownerId, A))).length === 0, "owner has no topics");
    assert((await db.select().from(topics).where(eq(topics.ownerId, O))).length === 1, "other owner's topics untouched");
    assert(DELETE_ALL_WORD.topics === "mavzular" && DELETE_ALL_WORD.age_categories === "yosh toifalari", "confirm words");
    const logs = await db.select().from(auditLog).where(and(eq(auditLog.actorId, A), eq(auditLog.action, "taxonomy.delete")));
    const last = logs.find((l) => (l.details as { mode?: string }).mode === "all");
    assert(last && (last.details as { nodes: number }).nodes === before && (last.details as { kind: string }).kind === "topics", "audit: who, mode, count");
    assert(logs.length >= 10, `one audit row per delete (${logs.length})`);
    console.log(`[9] delete all: ${before} nodes, other owner untouched; ${logs.length} audit rows (who, when, mode, count)`);

    console.log("\nSmoke: PASSED");
  } finally {
    await db.delete(testQuestions).where(inArray(testQuestions.ownerId, owners));
    await db.delete(problems).where(inArray(problems.createdBy, owners));
    for (const t of [topics, sources] as const) {
      await db.update(t).set({ parentId: null }).where(inArray(t.ownerId, owners));
      await db.delete(t).where(inArray(t.ownerId, owners));
    }
    await db.delete(ageCategories).where(inArray(ageCategories.ownerId, owners));
    await db.delete(auditLog).where(inArray(auditLog.actorId, owners));
    await db.delete(users).where(inArray(users.id, owners));
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    console.log("Smoke: FAILED");
    process.exit(1);
  });
