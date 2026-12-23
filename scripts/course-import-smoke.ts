// Course ZIP import (docs/course-format.md) against a real DB, with a stub
// uploader and in-memory ZIPs (R2 is never touched):
//   1. the sample ZIP: 1 program, 1 course, 1 chapter, 3 stages, 5 points,
//      7 steps, 4 new tests
//   2. the same ZIP again: no new rows, every UUID and value the same
//   3. a removed step a student answered is hidden, its answer stays;
//      it opens again when the file has it back
//   4. a step moved to another stage keeps the student's result
//   5. a re-import leaves price, status and settings alone
//   6. K1.1 and K1.10 don't mix
//   7. unknown ref, broken formula, repeated id, … : errors with the line,
//      nothing written
//   8. an interrupted run resumes; a repeated request writes once
//   9. undo keeps a chapter a student touched, and says why
//  10. export → import: nothing changes (also with hand-made nodes, images
//      and marker look-alikes in the texts)
//  11. an optional chapter blocks nothing and is not in the percent
//  12. parser rules, hand-made steps, skip mode, changed ref, copyCourse
// Ids start with K9001 so a database with real courses is safe to use.
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/course-import-smoke.ts

import "../src/db/load-env";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import JSZip from "jszip";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  auditLog,
  courseChapters,
  coursePrograms,
  courses,
  courseStages,
  courseSteps,
  importBatches,
  problems,
  promoCodes,
  students,
  submissions,
  teacherStudents,
  testQuestions,
  topics,
  users,
} from "../src/db/schema";
import { parseCourseBundle, type CourseBundle } from "../src/lib/courses/import/bundle";
import { exportCourse } from "../src/lib/courses/import/export";
import { parseChapter } from "../src/lib/courses/import/parse-chapter";
import { previewCourseBundle, runCourseChunk, startCourseImport } from "../src/lib/courses/import/run";
import type { UnitView } from "../src/lib/courses/import/api-types";
import { addNode, addSteps, copyCourse, setStepHidden, updateCourse, updateStep, upsertEnrollment } from "../src/lib/courses/mutations";
import { answerTest, getCourseView, listMyCourses, openStep, orderedSteps } from "../src/lib/courses/student";
import { getOffer } from "../src/lib/sales/shop";
import { getGradebook } from "../src/lib/courses/grading";
import { listMentees } from "../src/lib/courses/mentor";
import { streamToBytes, zipStream } from "../src/lib/export/zip-stream";
import { ChunkError, resumeRun, sha256Hex } from "../src/lib/import/chunked";
import type { ImageUploader } from "../src/lib/import/execute";
import { listBatches, planUndo, undoBatch } from "../src/lib/imports/batches";
import { createTopic } from "../src/lib/taxonomy/mutations";
import { addStudent } from "../src/lib/students/mutations";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}
const eqv = (a: unknown, b: unknown, msg: string) =>
  assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const TAG = Date.now();
const P = "K9001";
const PNG = (n: number) =>
  // A valid 1×1 PNG plus trailing bytes that make each one different.
  new Uint8Array([
    ...Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
      (c) => c.charCodeAt(0)
    ),
    n,
  ]);

type Files = Record<string, string | Uint8Array>;

/** docs/examples/sample-course with K1 renamed to K9001. */
function sample(): Record<string, string> {
  const root = resolve(__dirname, "..", "docs", "examples", "sample-course");
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else {
        const path = relative(root, full).split(sep).join("/");
        out[path.replace(/\bK1\b/g, P)] = readFileSync(full, "utf8").replace(/\bK1\b/g, P);
      }
    }
  };
  walk(root);
  return out;
}

async function zip(files: Files): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [name, data] of Object.entries(files)) z.file(name, data);
  return new Uint8Array(await z.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
}

const storage = new Map<string, Uint8Array>();
let uploads = 0;
const upload: ImageUploader = async (bytes, prefix, name) => {
  assert(name, "course import passes a stable image name");
  uploads++;
  const storageKey = `${prefix}/${name}.png`;
  storage.set(storageKey, bytes);
  return { storageKey, sizeBytes: bytes.byteLength, mimeType: "image/png" };
};

async function main() {
  const [u] = await db
    .insert(users)
    .values({ email: `course-import-${TAG}@local.test`, passwordHash: "!unusable", fullName: "Course import smoke" })
    .returning({ id: users.id });
  const OWNER = u!.id;
  const tgIds: number[] = [];

  const preview = async (bundle: CourseBundle) => {
    const units: UnitView[] = [];
    const missing: string[] = [];
    let from: number | null = 0;
    while (from !== null) {
      const res = await previewCourseBundle(bundle, OWNER, from);
      units.push(...res.units);
      missing.push(...res.missingRefs);
      from = res.next;
    }
    return { units, missing, errors: [...bundle.bundleErrors, ...units.flatMap((x) => x.errors.map((e) => `${x.path}: ${e}`))] };
  };
  const start = async (bytes: Uint8Array, mode: "all" | "skip" = "all") =>
    startCourseImport({
      ownerId: OWNER,
      storageKey: `imports/${OWNER}_smoke.zip`,
      bundle: await parseCourseBundle(bytes),
      bundleSha: await sha256Hex(bytes),
      mode,
      filename: "smoke.zip",
    });
  const chunk = (bytes: Uint8Array, batchId: string, from: number) =>
    runCourseChunk({ ownerId: OWNER, batchId, from, upload, readZip: async () => bytes });
  /** Start + every chunk, like the browser. */
  const run = async (files: Files | Uint8Array, mode: "all" | "skip" = "all") => {
    const bytes = files instanceof Uint8Array ? files : await zip(files);
    const { batchId, total } = await start(bytes, mode);
    let p = await chunk(bytes, batchId, 0);
    while (!p.done) p = await chunk(bytes, batchId, p.processed);
    assert(p.processed === total, "every file processed");
    return { batchId, ...p };
  };
  /** Every row of the owner's courses and tests, without timestamps. */
  const snapshot = async () => {
    const [r] = (await db.execute(sql`
      SELECT json_build_object(
        'programs', (SELECT json_agg(to_jsonb(g) - 'updated_at' ORDER BY g.id) FROM course_programs g WHERE g.owner_id = ${OWNER}),
        'courses', (SELECT json_agg(to_jsonb(c) - 'updated_at' ORDER BY c.id) FROM courses c WHERE c.owner_id = ${OWNER}),
        'chapters', (SELECT json_agg(ch ORDER BY ch.id) FROM course_chapters ch JOIN courses c ON c.id = ch.course_id WHERE c.owner_id = ${OWNER}),
        'stages', (SELECT json_agg(st ORDER BY st.id) FROM course_stages st JOIN course_chapters ch ON ch.id = st.chapter_id JOIN courses c ON c.id = ch.course_id WHERE c.owner_id = ${OWNER}),
        'points', (SELECT json_agg(p ORDER BY p.id) FROM course_points p JOIN course_stages st ON st.id = p.stage_id JOIN course_chapters ch ON ch.id = st.chapter_id JOIN courses c ON c.id = ch.course_id WHERE c.owner_id = ${OWNER}),
        'steps', (SELECT json_agg(to_jsonb(s) - 'updated_at' ORDER BY s.id) FROM course_steps s JOIN course_points p ON p.id = s.point_id JOIN course_stages st ON st.id = p.stage_id JOIN course_chapters ch ON ch.id = st.chapter_id JOIN courses c ON c.id = ch.course_id WHERE c.owner_id = ${OWNER}),
        'tests', (SELECT json_agg(to_jsonb(t) - 'updated_at' ORDER BY t.id) FROM test_questions t WHERE t.owner_id = ${OWNER}),
        'options', (SELECT json_agg(o ORDER BY o.id) FROM test_options o JOIN test_questions t ON t.id = o.question_id WHERE t.owner_id = ${OWNER}),
        'answers', (SELECT json_agg(o ORDER BY o.id) FROM test_open_answers o JOIN test_questions t ON t.id = o.question_id WHERE t.owner_id = ${OWNER}),
        'topics', (SELECT json_agg(o ORDER BY o.question_id, o.topic_id) FROM test_question_topics o JOIN test_questions t ON t.id = o.question_id WHERE t.owner_id = ${OWNER})
      ) AS s
    `)) as unknown as [{ s: Record<string, Record<string, unknown>[] | null> }];
    return r.s;
  };
  const counts = (s: Awaited<ReturnType<typeof snapshot>>) =>
    ["programs", "courses", "chapters", "stages", "points", "steps", "tests"].map((k) => s[k]?.length ?? 0).join(" ");
  const step = async (ext: string) => {
    const [s] = await db.select().from(courseSteps).where(eq(courseSteps.externalId, ext));
    return s;
  };
  const courseRow = async (ext: string) => {
    const [c] = await db.select().from(courses).where(and(eq(courses.ownerId, OWNER), eq(courses.externalId, ext)));
    return c;
  };
  const wipe = async () => {
    await db.delete(submissions).where(inArray(submissions.studentId, db.select({ id: students.id }).from(students).where(inArray(students.telegramId, [...tgIds, 0]))));
    await db.delete(courses).where(eq(courses.ownerId, OWNER));
    await db.delete(coursePrograms).where(eq(coursePrograms.ownerId, OWNER));
    await db.delete(testQuestions).where(eq(testQuestions.ownerId, OWNER));
  };

  try {
    const topicId = await createTopic({ name: "Qo'shish", parentId: null, description: null, slug: "T1.1" } as Parameters<typeof createTopic>[0], OWNER);
    await db.update(topics).set({ slug: "T1.1" }).where(eq(topics.id, topicId));
    await db.insert(problems).values(
      ["M3900-q2-b02-07", "M3900-second"].map((externalId, i) => ({
        code: `P9${String(TAG).slice(-9)}${i}`,
        bodyMd: "Masala",
        createdBy: OWNER,
        externalId,
      }))
    );
    const tg = 7_000_000_000 + (TAG % 1_000_000_000);
    tgIds.push(tg, tg + 1);
    for (const [i, id] of tgIds.entries()) await addStudent(OWNER, { fullName: `Smoke ${i}`, telegramId: id } as Parameters<typeof addStudent>[1]);
    const studentRows = await db.select().from(students).where(inArray(students.telegramId, tgIds));
    const S = studentRows.find((s) => s.telegramId === tg)!.id;
    const MENTOR = studentRows.find((s) => s.telegramId !== tg)!.id;

    // [1]
    const base = sample();
    const CH = `${P}.2/${P}.2.1.md`;
    const C = `${P}.2.1`;
    const baseZip = await zip(base);
    {
      const pv = await preview(await parseCourseBundle(baseZip));
      eqv(pv.errors, [], "sample has no errors");
      eqv(pv.units.map((x) => [x.kind, x.action, x.stages, x.steps]), [["programs", "create", 0, 0], ["course", "create", 0, 0], ["chapter", "create", 3, 7]], "preview");
      assert(pv.units[1]!.warnings.some((w) => w.includes(`${P}.1`)), "requires of a course not imported yet is a warning");
      eqv(counts(await snapshot()), "0 0 0 0 0 0 0", "preview writes nothing");
    }
    const first = await run(baseZip);
    const snap1 = await snapshot();
    eqv(counts(snap1), "1 1 1 3 5 7 4", "programs courses chapters stages points steps tests");
    const c1 = (await courseRow(`${P}.2`))!;
    assert(c1.status === "draft" && c1.priceUzs === null && c1.sequentialUnlock, "new course: draft, no price, sequential");
    eqv(c1.requires, [`${P}.1`], "requires[] round-trips through the driver");
    assert(c1.programId && c1.position === 1 && c1.descriptionMd.includes("**qulay"), "course fields");
    const t1 = (await step(`${C}-t1`))!;
    const t4 = (await step(`${C}-t4`))!;
    const m1 = (await step(`${C}-m1`))!;
    assert(t4.maxPoints === 2 && t1.maxPoints === 1 && m1.maxPoints === 5 && m1.problemId, "points and linked problem");
    eqv(snap1.topics!.map((t) => t.topic_id), [topicId, topicId, topicId, topicId], "tests take the chapter's topics");
    eqv(snap1.tests!.map((t) => t.level), [0, 0, 0, 0], "tests take the chapter's level");
    console.log("[1] sample ZIP imported OK");

    // [2]
    {
      const pv = await preview(await parseCourseBundle(baseZip));
      assert(pv.units.every((x) => x.unchanged && x.action === "update"), "preview says nothing changes");
      const again = await run(baseZip);
      assert(again.created === 0 && again.updated === 3, "second run creates nothing");
      eqv(await snapshot(), snap1, "second import changes nothing");
    }
    console.log("[2] same ZIP twice: same rows, same UUIDs OK");

    // [3] [4] [5]
    await updateCourse(OWNER, c1.id, {
      priceUzs: 50_000, maxAttempts: 3, completionRule: "attempt", sequentialUnlock: false, status: "published", title: "Qo'lda",
    });
    await upsertEnrollment(db, c1.id, S);
    await db.execute(sql`UPDATE course_enrollments SET mentor_id = ${MENTOR} WHERE course_id = ${c1.id}`);
    const right = snap1.options!.find((o) => o.question_id === t1.testQuestionId && o.is_correct)!.id as string;
    await answerTest(S, t1.id, { optionId: right });
    await answerTest(S, t4.id, { text: "15" });
    const t1Block = /::: test t1[\s\S]*?\n:::\n\n/.exec(base[CH]!)![0];
    const t4Block = /::: test t4[\s\S]*?\n:::\n\n/.exec(base[CH]!)![0];
    const without = { ...base, [CH]: base[CH]!.replace(t1Block, "") };
    {
      const pv = await preview(await parseCourseBundle(await zip(without)));
      assert(pv.units[2]!.hide === 1 && pv.units[2]!.remove === 0, "preview counts the step to hide");
      // t2 goes too, untouched: deleted. t4 moves to stage 1, "Mashq".
      const t2Block = /::: test t2[\s\S]*?\n:::\n\n/.exec(base[CH]!)![0];
      const moved = { ...base, [CH]: base[CH]!.replace(t4Block, "").replace(t1Block, "").replace(t2Block, t4Block.replace("ball=2", "ball=4")) };
      await run(moved);
      const t1Now = (await step(`${C}-t1`))!;
      assert(t1Now.id === t1.id && t1Now.hiddenAt, "answered step hidden, not deleted");
      assert(!(await step(`${C}-t2`)), "untouched step deleted");
      const subs = await db.select().from(submissions).where(eq(submissions.studentId, S));
      assert(subs.length === 2, "answers kept");
      const t4Now = (await step(`${C}-t4`))!;
      assert(t4Now.id === t4.id && t4Now.pointId !== t4.pointId && t4Now.pointId === t1.pointId, "moved step keeps its row");
      assert(subs.find((s) => s.stepId === t4.id)?.score === 4, "new points rescore the stored answer");
      const seen = await orderedSteps(S, { id: c1.id, sequentialUnlock: false });
      assert(seen.find((s) => s.id === t4.id)?.completed, "moved step still done");
      const c = (await courseRow(`${P}.2`))!;
      assert(c.priceUzs === 50_000 && c.maxAttempts === 3 && c.completionRule === "attempt" && !c.sequentialUnlock && c.status === "published", "settings kept");
      assert(c.title === "Qo'shish va ayirish sirlari", "title comes from the file");
    }
    console.log("[3] answered step hidden, [4] moved step keeps results, [5] settings kept OK");
    {
      await run(base);
      const t1Now = (await step(`${C}-t1`))!;
      assert(t1Now.id === t1.id && !t1Now.hiddenAt, "a step back in the file opens again");
      assert((await step(`${C}-t2`))?.testQuestionId === snap1.steps!.find((s) => s.external_id === `${C}-t2`)!.test_question_id, "bank test reused");
      eqv(counts(await snapshot()), "1 1 1 3 5 7 4", "back to the sample");
      // Another ref on an untouched step: same row. On a touched one: a new row.
      const other = { ...base, [CH]: base[CH]!.replace("ref=M3900-q2-b02-07", "ref=M3900-second") };
      await run(other);
      const m1Now = (await step(`${C}-m1`))!;
      assert(m1Now.id === m1.id && m1Now.problemId !== m1.problemId, "untouched step: ref changed in place");
      await openStep(S, m1.id);
      await run(base);
      const m1New = (await step(`${C}-m1`))!;
      const [m1Old] = await db.select().from(courseSteps).where(eq(courseSteps.id, m1.id));
      assert(m1New.id !== m1.id && m1New.problemId === m1.problemId && !m1New.hiddenAt, "touched step: replaced");
      assert(m1Old!.hiddenAt && m1Old!.externalId === null, "the old one hidden, its id freed");
    }

    // [12a] hand-made nodes survive a re-import
    {
      const [stage] = await db.select().from(courseStages).where(eq(courseStages.externalId, `${C}-2`));
      const manualPoint = await addNode(OWNER, "point", stage!.id, "Qo'lda");
      await addSteps(OWNER, manualPoint, null, [{ kind: "text", bodyMd: "Qo'lda yozilgan" }]);
      const [mine] = await addSteps(OWNER, t1.pointId, t1.id, [{ kind: "text", bodyMd: "Orada" }]);
      const noStage2 = { ...base, [CH]: base[CH]!.replace(/## 2\.[\s\S]*?(?=## 3\.)/, "") };
      await run(noStage2);
      const [kept] = await db.select().from(courseStages).where(eq(courseStages.id, stage!.id));
      assert(kept, "stage holding hand-made content stays");
      const inPoint = await db.select().from(courseSteps).where(eq(courseSteps.pointId, t1.pointId)).orderBy(courseSteps.position);
      assert(inPoint.at(-1)!.id === mine, "hand-made step stands last");
      await run(base);
    }

    // [10] export → import
    {
      storage.set("problems/draft/panel_img-1.png", PNG(9));
      const [mine] = await addSteps(OWNER, t1.pointId, null, [
        { kind: "text", bodyMd: "Rasm: ![r](r2:problems/draft/panel_img-1.png)\n\n:::\n\\:::\nJavob: matn" },
      ]);
      assert(mine, "step added");
      await addSteps(OWNER, t1.pointId, null, [{ kind: "video", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }]);
      const tricky = {
        ...base,
        "images/a b.png": PNG(1),
        "images/x.png": PNG(2),
        [CH]: base[CH]!
          .replace("$7$ ning", "![](images/a b.png)\n\\Javob: bu savol\n\\[x] bu ham\n$7$ ning")
          .replace("[ ] $4$", "[ ] ![](images/x.png)\ndavomi")
          .replace("Javob: 4", "Javob: 4; to'rt\\; 4")
          .replace("::: test t2 rejim=son", "::: test t2 daraja=3")
          .replace("Izoh: $6", "Izoh: birinchi\n\n[ ] uchinchi $6"),
        [`${P}.2/kurs.md`]: base[`${P}.2/kurs.md`]!.replace("title: Qo'shish", "title: \"Nom: #1 \\\"qo'shtirnoq\\\"\"\n#") + "\n![](images/x.png)\n",
      };
      await run(tricky);
      const q1 = (await db.select().from(testQuestions).where(eq(testQuestions.id, t1.testQuestionId!)))[0]!;
      assert(q1.bodyMd.includes("\nJavob: bu savol\n[x] bu ham\n") && /r2:courses\/imported\/\d+\/[\w-]{16}\.png/.test(q1.bodyMd), "escaped markers and image keys");
      const read = async (key: string) => {
        const b = storage.get(key);
        if (!b) throw new Error(`no image ${key}`);
        return b;
      };
      await setStepHidden(OWNER, (await step(`${C}-t3`))!.id, true);
      const out = (await exportCourse(OWNER, c1.id, read))!;
      const exported = await streamToBytes(zipStream(out.entries));
      assert(out.filename === `kurs-${P}.2.zip`, "file name");
      const before = await snapshot();
      assert(before.steps!.every((s) => s.external_id || s.hidden_at), "every visible step has an id");
      const pv = await preview(await parseCourseBundle(exported));
      eqv(pv.errors, [], "exported ZIP is valid");
      assert(pv.units.every((x) => x.unchanged), `exported ZIP changes nothing: ${JSON.stringify(pv.units)}`);
      const up = uploads;
      await run(exported);
      eqv(await snapshot(), before, "export → import changes nothing");
      assert(uploads === up, "no image uploaded again");
      const again = await streamToBytes(zipStream((await exportCourse(OWNER, c1.id, read))!.entries, new Date(0)));
      const texts = async (b: Uint8Array) => {
        const z = await JSZip.loadAsync(b);
        return Object.fromEntries(await Promise.all(Object.values(z.files).map(async (f) => [f.name, await f.async("base64")])));
      };
      eqv(await texts(again), await texts(exported), "a second export is the same");
      assert(!(await exportCourse(crypto.randomUUID(), c1.id, read)), "another owner gets nothing");
      // An image of the same name with other bytes is a new image.
      const swapped = { ...tricky, "images/x.png": PNG(3) };
      await run(swapped);
      // (x.png stands in kurs.md and in the chapter: one key, written by each.)
      eqv(uploads - up, 2, "only the changed image is uploaded");
    }
    console.log("[10] export → import: nothing changes OK");

    // copyCourse
    {
      const copyId = await copyCourse(OWNER, c1.id);
      const [copy] = await db.select().from(courses).where(eq(courses.id, copyId));
      const src = (await courseRow(`${P}.2`))!;
      assert(copy!.programId === src.programId && copy!.outcome === src.outcome && copy!.position === src.position, "copy takes the new fields");
      eqv(copy!.requires, src.requires, "copy requires");
      assert(copy!.externalId === null && copy!.importBatchId === null, "copy has no import ids");
      const [ch] = await db.select().from(courseChapters).where(eq(courseChapters.courseId, copyId));
      assert(ch!.outcome && ch!.externalId === null && ch!.importBatchId === null, "chapter fields copied");
      await db.delete(courses).where(eq(courses.id, copyId));
    }

    // [9] undo
    {
      const b = await listBatches(OWNER);
      assert(b.find((x) => x.id === first.batchId)!.remaining === 3, "remaining = program + course + chapter");
      const plan = (await planUndo(first.batchId, OWNER))!;
      assert(plan.linked.some((l) => l.code === C && l.submissions === 2 && !l.removable), "touched chapter listed");
      const res = await undoBatch(first.batchId, OWNER, { confirmLinked: false });
      assert(res.kept.length >= 3, "chapter, course and program stay");
      assert((await step(`${C}-t1`))?.id === t1.id && (await courseRow(`${P}.2`)), "undo left the touched chapter");
    }
    await wipe();
    {
      const { batchId } = await run(base);
      const id = (await courseRow(`${P}.2`))!.id;
      await db.insert(promoCodes).values({ code: `CI${TAG}`, courseId: id, percentOff: 10 });
      const partly = await undoBatch(batchId, OWNER, { confirmLinked: false });
      assert(partly.kept.some((k) => k.code === `${P}.2` && k.usedIn.join().includes("promokod")), "a course with a promo code stays");
      eqv(counts(await snapshot()), "1 1 0 0 0 0 0", "its untouched chapter and tests are gone");
      await db.delete(promoCodes).where(eq(promoCodes.courseId, id));
      await undoBatch(batchId, OWNER, { confirmLinked: false });
      eqv(counts(await snapshot()), "0 0 0 0 0 0 0", "undo of an untouched import leaves nothing");
    }
    console.log("[9] undo OK");

    // [6] K1.1 / K1.10
    const chapter = (id: string, order: number, body = "", extra = "") =>
      `---\nid: ${id}\norder: ${order}\ntitle: Kichik ${id}\ntopics: [T1.1]\n${extra}---\n\n${body || `## 1. Mavzu\n\n### Dars\n\n::: matn d1\nMatn ${id}\n:::\n`}`;
    const course = (id: string, order: number) => `---\nid: ${id}\norder: ${order}\ntitle: Kurs ${id}\n---\n`;
    {
      const files: Files = {};
      for (const [i, n] of [1, 10].entries()) {
        files[`${P}.${n}/kurs.md`] = course(`${P}.${n}`, i + 1);
        for (const m of [1, 10]) files[`${P}.${n}/${P}.${n}.${m}.md`] = chapter(`${P}.${n}.${m}`, m);
      }
      await run(files);
      const snap = await snapshot();
      eqv(counts(snap), "0 2 4 4 4 4 0", "two courses, two chapters each");
      // Only K1.1.1 in the ZIP, emptied: the others stay as they are.
      await run({ [`${P}.1/${P}.1.1.md`]: chapter(`${P}.1.1`, 1, "## 1. Boshqa\n") });
      const after = await snapshot();
      eqv(counts(after), "0 2 4 4 3 3 0", "only the chapter in the ZIP changed");
      const rows = await db.select({ e: courseSteps.externalId, b: courseSteps.bodyMd }).from(courseSteps).where(sql`${courseSteps.externalId} LIKE ${`${P}.%`}`);
      eqv(rows.map((r) => r.b).sort(), [`Matn ${P}.1.10`, `Matn ${P}.10.1`, `Matn ${P}.10.10`].sort(), "texts under their own ids");
      const order = await parseCourseBundle(await zip(files));
      eqv(order.units.map((x) => (x as { id: string }).id), [`${P}.1`, `${P}.10`, `${P}.1.1`, `${P}.1.10`, `${P}.10.1`, `${P}.10.10`], "natural order");
    }
    await wipe();
    console.log("[6] K1.1 and K1.10 kept apart OK");

    // [7] errors
    {
      const bad = async (files: Files, expected: RegExp, label: string) => {
        const bytes = await zip(files);
        const pv = await preview(await parseCourseBundle(bytes));
        assert(pv.errors.some((e) => expected.test(e)), `${label}: ${JSON.stringify(pv.errors)}`);
        // Formulas are the preview's (and each chunk's) job; the rest
        // refuses the run outright.
        try {
          const { batchId } = await start(bytes);
          for (let from = 0; from < 3; from++) await chunk(bytes, batchId, from);
          throw new Error(`${label}: import went through`);
        } catch (e) {
          assert(e instanceof ChunkError, `${label}: ${e}`);
        }
        return pv;
      };
      const one = (body: string, extra = ""): Files => ({ [`${P}.2/${P}.2.1.md`]: chapter(`${P}.2.1`, 1, body, extra) });
      const none = "0 0 0 0 0 0 0";
      const miss = await bad({ ...base, [CH]: base[CH]!.replace("M3900-q2-b02-07", "M0000-x") }, new RegExp(`${P}\\.2\\.1\\.md: 70-qator: masala bankda topilmadi: M0000-x`), "unknown ref");
      eqv(miss.missing, ["M0000-x"], "missing refs listed");
      await bad({ ...base, [CH]: base[CH]!.replace("$6 + 4 = 10$", "$\\frac{6$") }, /37-qator: Formula xato/, "broken formula");
      await bad({ ...base, [CH]: base[CH]!.replace("test t2", "test t1") }, /33-qator: takrorlangan qadam ID'si: t1 \(birinchisi 23-qatorda\)/, "repeated step id");
      // With kurs.md written before the bad formula, only the chapter is missing.
      await wipe();
      await bad({ ...base, [CH]: base[CH]!.replace("topics: [T1.1]", "topics: [T9.9]") }, /mavzu topilmadi: T9\.9/, "unknown topic");
      await bad({ ...base, [CH]: base[CH]!.replace("$7$ ning", "![](images/none.png) $7$ ning") }, /24-qator: rasm arxivda yo'q: images\/none\.png/, "missing image");
      await bad({ ...base, "images/b.png": "bu rasm emas", [CH]: base[CH]!.replace("$7$ ning", "![](images/b.png) $7$ ning") }, /images\/b\.png: rasm formati/, "bad image");
      await bad({ ...base, [CH]: base[CH]!.replace("id: K9001.2.1\n", "id: K9001.2.9\n") }, /fayl nomi/, "id differs from the file name");
      await bad({ ...base, [`${P}.2/${P}.3.1.md`]: chapter(`${P}.3.1`, 1) }, /papkasida turishi kerak/, "chapter in another course's folder");
      await bad({ ...base, [`${P}.2/kurs.md`]: base[`${P}.2/kurs.md`]!.replace(`program: ${P}`, "program: K8999") }, /katta kurs topilmadi: K8999/, "unknown program");
      await bad(one(""), /kursi bazada yo'q/, "course neither in the ZIP nor stored");
      await bad({ "README.md": "x" }, /fayl o'rni noto'g'ri/, "file in the wrong place");
      await bad({ ...base, "katta-kurslar.yaml": base["katta-kurslar.yaml"]! + `\n- id: ${P}\n  order: 2\n  title: Yana\n` }, /takrorlangan ID/, "repeated program id");
      eqv(counts(await snapshot()), none, "nothing written");
    }
    console.log("[7] errors: line numbers, nothing written OK");

    // Parser rules on their own.
    {
      const p = (body: string) => parseChapter(chapter("K1.2.1", 1, body));
      const errs = (body: string) => p(body).errors.map((e) => `${e.line}: ${e.message}`).join(" | ");
      const inPoint = (block: string) => `## 1. M\n### B\n${block}\n`;
      const T = (inner: string, attrs = "") => inPoint(`::: test t1${attrs}\n${inner}\n:::`);
      assert(/8: blokdan tashqarida matn/.test(errs("salom\nyana\n")) && errs("salom\nyana\n").split("|").length === 1, "stray text, one message");
      assert(/birga yozilmaydi/.test(errs(T("S\n[x] a\n[ ] b\nJavob: a"))), "options with Javob:");
      assert(/variantlar .* yoki Javob/.test(errs(T("S"))), "neither");
      assert(/blok yopilmagan/.test(errs(inPoint("::: matn d1\nabc"))), "unclosed block");
      assert(/noma'lum belgilash: "bal=2"/.test(errs(T("S\nJavob: 1", " bal=2"))), "unknown attribute");
      assert(/rejim=son bilan/.test(errs(T("S\nJavob: 1", " xatolik=0.1"))), "tolerance without number mode");
      assert(/takrorlangan mavzu raqami/.test(errs("## 1. A\n## 1. B\n")), "stage number twice");
      assert(/## 1\. Nom/.test(errs("## A\n")), "stage without a number");
      assert(/YouTube/.test(errs(inPoint(":: video v1 url=https://example.com/x"))), "video url");
      assert(/bo'lak \(### Nom\) ichida/.test(errs("## 1. A\n::: matn d1\nx\n:::\n")), "step outside a point");
      assert(/noma'lum maydon: narx/.test(parseChapter(chapter("K1.2.1", 1, "", "narx: 5\n")).errors[0]!.message), "unknown field");
      assert(/YAML sarlavha/.test(parseChapter("---js\nmodule.exports = {}\n---\n").errors[0]!.message), "no JavaScript frontmatter");
      const inner = p(inPoint("::: matn d1\n## Sarlavha\n### Yana\n:: video emas\n:::"));
      assert(inner.errors.length === 0 && inner.stages.length === 1, "headings inside a block are text");
      eqv(parseChapter(chapter("K1.2.10", 1)).data!.id, "K1.2.10", "ids are read as text");
      const many = p(inPoint(Array.from({ length: 81 }, (_, i) => `::: matn d${i}\nx\n:::`).join("\n")));
      assert(many.errors.some((e) => /81 ta qadam/.test(e.message)), "80 steps at most");
    }

    // [8] resume, and mode "skip"
    {
      const files: Files = { [`${P}.2/kurs.md`]: course(`${P}.2`, 1) };
      for (let i = 1; i <= 4; i++) files[`${P}.2/${P}.2.${i}.md`] = chapter(`${P}.2.${i}`, i, `## 1. M\n### B\n::: test t1\nSavol ${i}\n\nJavob: ${i}\n:::\n`);
      const bytes = await zip(files);
      const { batchId, total } = await start(bytes);
      assert(total === 5, "one course file, four chapters");
      await chunk(bytes, batchId, 0);
      await chunk(bytes, batchId, 1);
      const boom = runCourseChunk({ ownerId: OWNER, batchId, from: 2, upload, readZip: async () => { throw new Error("simulated 503"); } });
      await boom.then(() => assert(false, "must fail"), (e) => assert(e instanceof ChunkError, "ChunkError"));
      const row = (await listBatches(OWNER)).find((b) => b.id === batchId)!;
      assert(row.status === "partial" && row.resumable && row.nextRow === `${P}.2/${P}.2.2.md`, "stopped run is resumable");
      const p = await resumeRun(batchId, OWNER, "courses");
      assert(p.processed === 2, "resumes at the third file");
      // The same request twice, one after the other and at once.
      const repeat = await chunk(bytes, batchId, 1);
      assert(repeat.processed === 2, "a repeated request writes nothing");
      const both = await Promise.all([chunk(bytes, batchId, 2), chunk(bytes, batchId, 2)]);
      assert(both.every((x) => x.processed === 3), "two at once: one write");
      await chunk(bytes, batchId, 3);
      const last = await chunk(bytes, batchId, 4);
      assert(last.done && last.created === 5, "done");
      eqv(counts(await snapshot()), "0 1 4 4 4 4 4", "no duplicates");
      const other = await zip({ ...files, "x.txt": "1" });
      const r2 = await start(bytes);
      await chunk(other, r2.batchId, 0).then(() => assert(false, "must fail"), (e) => assert(/o'zgargan/.test(e.message), "changed ZIP refused"));

      // skip: the bad file is reported, the good ones are written.
      const mixed = { ...files, [`${P}.2/${P}.2.5.md`]: chapter(`${P}.2.5`, 5, ""), [`${P}.2/${P}.2.3.md`]: "buzuq" };
      const s = await run(mixed, "skip");
      assert(s.skipped === 1 && s.created === 1 && s.updated === 4, "skip mode");
      const [b] = await db.select().from(importBatches).where(eq(importBatches.id, s.batchId));
      assert(b!.report.some((r) => r.status === "skipped" && r.row.endsWith(".3.md") && r.error), "skipped file in the report");
    }
    await wipe();
    console.log("[8] interrupted run resumed, repeated request written once OK");

    // [11] optional chapter
    {
      const text = (id: string) => `## 1. M\n### B\n::: test ${id}\nSavol\n\nJavob: 1\n:::\n::: test ${id}x\nSavol\n\nJavob: 1\n:::\n`;
      await run({
        "katta-kurslar.yaml": sample()["katta-kurslar.yaml"]!,
        [`${P}.2/kurs.md`]: course(`${P}.2`, 1).replace("title:", `program: ${P}\ntitle:`),
        [`${P}.2/${P}.2.1.md`]: chapter(`${P}.2.1`, 1, text("a")),
        [`${P}.2/${P}.2.2.md`]: chapter(`${P}.2.2`, 2, text("b"), "optional: true\n"),
        [`${P}.2/${P}.2.3.md`]: chapter(`${P}.2.3`, 3, text("c")),
      });
      const c = (await courseRow(`${P}.2`))!;
      await updateCourse(OWNER, c.id, { status: "published" });
      await upsertEnrollment(db, c.id, S);
      await db.execute(sql`UPDATE course_enrollments SET mentor_id = ${MENTOR} WHERE course_id = ${c.id}`);
      const locks = async () => (await orderedSteps(S, { id: c.id, sequentialUnlock: true })).map((s) => (s.locked ? "x" : "o")).join("");
      eqv(await locks(), "oxxxxx", "only the first step open");
      const ids = (await orderedSteps(S, { id: c.id, sequentialUnlock: true })).map((s) => s.id);
      await answerTest(S, ids[0]!, { text: "1" });
      await answerTest(S, ids[1]!, { text: "1" });
      eqv(await locks(), "oooxox", "the optional chapter holds back only itself");
      const v = (await getCourseView(S, c.id))!;
      eqv(v.progress, { total: 4, completed: 2, percent: 50 }, "percent without the optional chapter");
      assert(v.resumeStepId === ids[4], "continue with the required work");
      eqv(v.mastered, { total: 2, completed: 1 }, "chapters mastered: only required ones count");
      assert(v.resumeChapterId === v.chapters[2]!.id, "the chapter to open");
      eqv(v.chapters.map((x) => [x.completed, x.total, x.done, x.optional, x.locked]), [[2, 2, true, false, false], [0, 2, false, true, false], [0, 2, false, false, false]], "chapter cards");
      const done = await openStep(S, ids[1]!);
      eqv([done.step.number, done.step.total, done.chapter.done, done.chapter.next?.stepId], [2, 2, true, ids[2]], "finished chapter leads to the next one");
      await answerTest(S, ids[2]!, { text: "1" });
      const at = await openStep(S, ids[3]!);
      assert(at.nextId === ids[4] && at.nextLocked === false, "an unfinished optional step doesn't lock the next chapter");
      const a5 = await openStep(S, ids[4]!);
      assert(a5.nextLocked === true, "a required one does");
      assert(!a5.chapter.done && a5.chapter.next === null, "an unfinished chapter leads nowhere");
      const mine = (await listMyCourses(S)).find((x) => x.id === c.id)!;
      eqv([mine.total, mine.completed, mine.percent], [4, 2, 50], "listMyCourses agrees");
      const program = (await getOffer(S, c.id)).course.program;
      assert(!!program && mine.program?.title === program.title, "the program is shown in the list and the offer");
      await updateCourse(OWNER, c.id, { requires: [`${P}.2`] });
      assert((await getOffer(S, c.id)).requires[0]?.id === c.id, "take-first courses by their IDs");
      const mentee = (await listMentees(MENTOR)).find((x) => x.courseId === c.id)!;
      eqv([mentee.total, mentee.completed], [4, 2], "mentor view agrees");
      const book = (await getGradebook(OWNER, c.id))!;
      eqv([book.rows[0]!.completed, book.rows[0]!.percent], [2, 50], "gradebook agrees");
    }
    console.log("[11] optional chapter OK");
    await updateStep(OWNER, (await step(`${P}.2.1-a`))!.id, { maxPoints: 2 });
  } finally {
    await wipe();
    await db.delete(auditLog).where(eq(auditLog.actorId, OWNER));
    await db.delete(importBatches).where(eq(importBatches.ownerId, OWNER));
    await db.delete(problems).where(eq(problems.createdBy, OWNER));
    await db.delete(topics).where(eq(topics.ownerId, OWNER));
    await db.delete(teacherStudents).where(eq(teacherStudents.teacherId, OWNER));
    await db.delete(students).where(inArray(students.telegramId, [...tgIds, 0]));
    await db.delete(users).where(eq(users.id, OWNER));
  }
  console.log("\nCourse import smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Course import smoke FAILED:", e);
  process.exit(1);
});
