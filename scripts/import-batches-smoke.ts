// Smoke for import batches (import v3 items 9–10): partial import
// ("skip" mode), the CSV report, undo of created rows only, rows used by
// courses (confirm / student activity), taxonomy undo, owner scoping.
// Stub uploader: R2 is never touched. Cleans up what it creates.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/import-batches-smoke.ts

import "../src/db/load-env";

import ExcelJS from "exceljs";
import JSZip from "jszip";
import { and, eq, inArray, like } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  courseChapters,
  coursePoints,
  courseStages,
  courseSteps,
  courses,
  importBatches,
  problemTopics,
  problems,
  sources,
  stepProgress,
  students,
  testQuestions,
  topics,
} from "../src/db/schema";
import { parseBundle } from "../src/lib/import/parse";
import { validateBundle } from "../src/lib/import/validate";
import { executeImport } from "../src/lib/import/execute";
import { validateTestsXlsx } from "../src/lib/tests/tests-xlsx";
import { executeTestsImport } from "../src/lib/tests/import";
import {
  executeTaxonomyImport,
  parseTaxonomyXlsx,
  validateTaxonomyBundle,
} from "../src/lib/taxonomy/taxonomy-xlsx";
import {
  finishBatch,
  getBatch,
  listBatches,
  planUndo,
  reportCsv,
  startBatch,
  undoBatch,
} from "../src/lib/imports/batches";
import { parentIdSet } from "../src/lib/taxonomy/hierarchy";
import { stubUpload } from "./_stub-upload";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function zipOf(files: Record<string, string>): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [name, body] of Object.entries(files)) z.file(name, body);
  return new Uint8Array(await z.generateAsync({ type: "uint8array" }));
}

async function xlsx(headers: string[], rows: unknown[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("x");
  sheet.addRow(headers);
  for (const r of rows) sheet.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

async function main() {
  const OWNER = (await db.query.users.findFirst({
    where: (u, { eq }) => eq(u.email, "admin@example.com"),
  }))?.id;
  assert(OWNER, "seeded admin missing — run npm run db:seed");
  const tag = `IBSMOKE${Date.now()}`;

  const allSources = await db
    .select({ id: sources.id, code: sources.code, parentId: sources.parentId })
    .from(sources)
    .where(eq(sources.ownerId, OWNER));
  const src = allSources.find((s) => !parentIdSet(allSources).has(s.id));
  const allTopics = await db
    .select({ id: topics.id, code: topics.code, parentId: topics.parentId })
    .from(topics)
    .where(eq(topics.ownerId, OWNER));
  const leaf = allTopics.find((t) => !parentIdSet(allTopics).has(t.id));
  const [age] = await db.select().from(ageCategories).where(eq(ageCategories.ownerId, OWNER)).limit(1);
  assert(src && leaf && age, "taxonomy empty — run npm run db:seed");

  const fm = (ext: string, topic = leaf.code) =>
    `---\nexternal_id: ${ext}\nsource: ${src.code}\nage_categories: [${age.code}]\ntopics: [${topic}]\n---\n\n`;
  const batchIds: string[] = [];
  let courseId: string | null = null;
  let studentId: string | null = null;

  try {
    // [1] skip mode: 3 good problems go in, the bad one is reported.
    const bundle = await parseBundle(
      await zipOf({
        "problems.md": [
          `${fm(`${tag}-a`)}# Shart\n\n${tag} A\n`,
          `${fm(`${tag}-b`)}# Shart\n\n${tag} B\n`,
          `${fm(`${tag}-c`)}# Shart\n\n${tag} C\n`,
          `${fm(`${tag}-bad`, "T999999")}# Shart\n\n${tag} bad\n`,
        ].join("\n"),
      })
    );
    const validation = await validateBundle(bundle, OWNER);
    assert(validation.errorCount === 1 && validation.okCount === 3, JSON.stringify(validation.problems.map((p) => p.errors)));
    const b1 = await startBatch(OWNER, "problems", `${tag}.zip`, "skip");
    batchIds.push(b1);
    const res = await executeImport({ bundle, validation, uploadedBy: OWNER, upload: stubUpload, importBatchId: b1 });
    await finishBatch(
      b1,
      res.rows.map((r) => ({ row: r.sourcePath, externalId: r.externalId, code: r.code, status: r.status, error: r.error }))
    );
    const batch1 = await getBatch(b1, OWNER);
    assert(batch1!.createdCount === 3 && batch1!.skippedCount === 1 && batch1!.mode === "skip", JSON.stringify(batch1));
    const linked = await db.select({ id: problems.id, code: problems.code, ext: problems.externalId }).from(problems).where(eq(problems.importBatchId, b1));
    assert(linked.length === 3, `linked ${linked.length}`);
    console.log("[1] skip mode: 3 created, 1 skipped, created rows linked to the batch");

    // [2] CSV report.
    const csv = reportCsv(batch1!.report);
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    assert(csv.startsWith("﻿") && lines[0] === "qator,external_id,kod,holat,xato", lines[0]!);
    assert(lines.length === 5, `csv lines ${lines.length}`);
    assert(lines.filter((l) => l.includes(",yaratildi,")).length === 3, csv);
    assert(lines.some((l) => l.includes(`${tag}-bad`) && l.includes("o'tkazildi") && l.includes("T999999")), csv);
    assert(reportCsv([{ row: "1", externalId: "=cmd()", code: null, status: "skipped", error: "a,b" }]).includes(`'=cmd()`), "formula guard");
    console.log("[2] CSV report: header, statuses, error text, formula guard");

    // [3] second run updates B → counted, never reverted.
    const upd = await parseBundle(await zipOf({ "problems.md": `${fm(`${tag}-b`)}# Shart\n\n${tag} B v2\n` }));
    const updVal = await validateBundle(upd, OWNER);
    const b2 = await startBatch(OWNER, "problems", null, "all");
    batchIds.push(b2);
    const updRes = await executeImport({ bundle: upd, validation: updVal, uploadedBy: OWNER, upload: stubUpload, importBatchId: b2 });
    await finishBatch(b2, updRes.rows.map((r) => ({ row: r.sourcePath, externalId: r.externalId, code: r.code, status: r.status, error: r.error })));
    const p2 = await planUndo(b2, OWNER);
    assert(p2!.total === 0 && p2!.updatedNotReverted === 1, JSON.stringify(p2));
    const byExt = new Map(linked.map((r) => [r.ext, r]));
    const B = byExt.get(`${tag}-b`)!;
    const stillB1 = await db.query.problems.findFirst({ where: eq(problems.id, B.id) });
    assert(stillB1!.importBatchId === b1, "update must not move the row to the new batch");
    console.log("[3] update run: nothing to undo, 1 update reported as not reverted");

    // [4] courses: A in a step nobody touched, B in a step with student progress.
    const A = byExt.get(`${tag}-a`)!;
    const [course] = await db.insert(courses).values({ ownerId: OWNER, title: `${tag} kurs` }).returning();
    courseId = course!.id;
    const [ch] = await db.insert(courseChapters).values({ courseId, title: "Bob", position: 0 }).returning();
    const [st] = await db.insert(courseStages).values({ chapterId: ch!.id, title: "Bosqich", position: 0 }).returning();
    const [pt] = await db.insert(coursePoints).values({ stageId: st!.id, title: "Nuqta", position: 0 }).returning();
    const [, stepB] = await db
      .insert(courseSteps)
      .values([
        { pointId: pt!.id, position: 0, kind: "problem", problemId: A.id, maxPoints: 5 },
        { pointId: pt!.id, position: 1, kind: "problem", problemId: B.id, maxPoints: 5 },
      ])
      .returning();
    const [stu] = await db.insert(students).values({ telegramId: Date.now() }).returning();
    studentId = stu!.id;
    await db.insert(stepProgress).values({ studentId, stepId: stepB!.id });

    const plan = await planUndo(b1, OWNER);
    assert(plan!.total === 3 && plan!.free === 1 && plan!.linked.length === 2, JSON.stringify(plan));
    const la = plan!.linked.find((l) => l.id === A.id)!;
    const lb = plan!.linked.find((l) => l.id === B.id)!;
    assert(la.removable && la.usedIn[0] === `${tag} kurs`, JSON.stringify(la));
    assert(!lb.removable, JSON.stringify(lb));

    const u1 = await undoBatch(b1, OWNER, { confirmLinked: false });
    assert(u1.deleted === 1 && u1.kept.length === 2 && u1.stepsDeleted === 0, JSON.stringify(u1));
    const u2 = await undoBatch(b1, OWNER, { confirmLinked: true });
    assert(u2.deleted === 1 && u2.stepsDeleted === 1 && u2.kept.length === 1, JSON.stringify(u2));
    const left = await db.select({ id: problems.id }).from(problems).where(eq(problems.importBatchId, b1));
    assert(left.length === 1 && left[0]!.id === B.id, "only B stays");
    const stepsLeft = await db.select({ id: courseSteps.id }).from(courseSteps).where(eq(courseSteps.pointId, pt!.id));
    assert(stepsLeft.length === 1 && stepsLeft[0]!.id === stepB!.id, "A's step removed, B's kept");
    const listed = (await listBatches(OWNER)).find((b) => b.id === b1)!;
    assert(listed.remaining === 1 && listed.undoneAt !== null, JSON.stringify(listed));
    console.log("[4] undo: free row deleted; course row only with a yes; student activity always kept");

    // [5] tests batch: created tests deleted by undo.
    const tReport = await validateTestsXlsx(
      await xlsx(["turi", "savol", "javob", "external_id"], [
        ["ochiq", `${tag} t1`, "1", `${tag}-t1`],
        ["ochiq", `${tag} t2`, "2", ""],
      ]),
      OWNER
    );
    const b3 = await startBatch(OWNER, "tests", "t.xlsx", "all");
    batchIds.push(b3);
    await executeTestsImport(tReport.items, OWNER, { importBatchId: b3 });
    assert((await db.select().from(testQuestions).where(eq(testQuestions.importBatchId, b3))).length === 2, "tests linked");
    const u3 = await undoBatch(b3, OWNER, { confirmLinked: false });
    assert(u3.deleted === 2, JSON.stringify(u3));
    assert((await db.select().from(testQuestions).where(like(testQuestions.bodyMd, `${tag}%`))).length === 0, "tests gone");
    console.log("[5] tests batch undone");

    // [6] taxonomy: a node something hangs on (and its parent) stays.
    const tx = await validateTaxonomyBundle(
      await parseTaxonomyXlsx(
        await xlsx(["name", "slug", "parent_slug", "parent_id"], [
          [`${tag} P`, `${tag}.P`, "", 0],
          [`${tag} C1`, `${tag}.C1`, `${tag}.P`, ""],
          [`${tag} C2`, `${tag}.C2`, `${tag}.P`, ""],
        ]),
        "topics"
      ),
      OWNER
    );
    assert(tx.errorCount === 0, JSON.stringify(tx.rows));
    const b4 = await startBatch(OWNER, "topics", "m.xlsx", "all");
    batchIds.push(b4);
    await executeTaxonomyImport("topics", tx, OWNER, { importBatchId: b4 });
    const c1 = await db.query.topics.findFirst({ where: and(eq(topics.ownerId, OWNER), eq(topics.slug, `${tag}.C1`)) });
    await db.insert(problemTopics).values({ problemId: B.id, topicId: c1!.id });
    const tp = await planUndo(b4, OWNER);
    assert(tp!.total === 3 && tp!.free === 1 && tp!.linked.every((l) => !l.removable), JSON.stringify(tp));
    const u4 = await undoBatch(b4, OWNER, { confirmLinked: true });
    assert(u4.deleted === 1 && u4.kept.length === 2, JSON.stringify(u4));
    const tLeft = await db.select({ slug: topics.slug }).from(topics).where(eq(topics.importBatchId, b4));
    assert(tLeft.map((t) => t.slug).sort().join() === [`${tag}.C1`, `${tag}.P`].sort().join(), JSON.stringify(tLeft));
    console.log("[6] taxonomy undo keeps attached nodes and their parents");

    // [7] owner scoping.
    const stranger = "00000000-0000-4000-8000-000000000000";
    assert((await getBatch(b1, stranger)) === null && (await planUndo(b1, stranger)) === null, "foreign batch visible");
    let refused = false;
    try {
      await undoBatch(b1, stranger, { confirmLinked: true });
    } catch {
      refused = true;
    }
    assert(refused, "foreign undo must fail");
    console.log("[7] another owner cannot see or undo a batch");
  } finally {
    if (courseId) {
      await db.delete(stepProgress).where(studentId ? eq(stepProgress.studentId, studentId) : undefined);
      await db.delete(courses).where(eq(courses.id, courseId));
    }
    if (studentId) await db.delete(students).where(eq(students.id, studentId));
    await db.delete(problems).where(and(eq(problems.createdBy, OWNER), like(problems.bodyMd, `%${tag}%`)));
    await db.delete(testQuestions).where(and(eq(testQuestions.ownerId, OWNER), like(testQuestions.bodyMd, `${tag}%`)));
    for (let i = 0; i < 3; i++) {
      await db
        .delete(topics)
        .where(and(eq(topics.ownerId, OWNER), like(topics.name, `${tag} C%`)));
      await db.delete(topics).where(and(eq(topics.ownerId, OWNER), like(topics.name, `${tag}%`)));
    }
    if (batchIds.length) await db.delete(importBatches).where(inArray(importBatches.id, batchIds));
  }

  console.log("\nImport batches smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Import batches smoke FAILED:", e);
  process.exit(1);
});
