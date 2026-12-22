// Phase 6 student Mini App, end to end through the /api/tg/student/*
// route handlers, against a real DB with a fake bot token (no Telegram):
//   - access: enrolled vs not enrolled vs removed vs unpublished course
//   - sequential locks enforced on the server; progress %
//   - test answers graded with checkAnswer; max_attempts; due_at
//   - solution visibility modes
//   - answered test options can't be deleted; steps with submissions hide
//   - problems: "Yechdim" on/off, nothing to send, answers and solutions
//     never reach the student, Baholarim
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/student-app-smoke.ts

import "../src/db/load-env";

import { createHmac } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  courses,
  courseSteps,
  problems,
  rateLimits,
  sources,
  students,
  submissions,
  testQuestions,
  topics,
  users,
} from "../src/db/schema";
import { createProblemTx } from "../src/lib/problems/mutations";
import { createTestTx, updateTestTx } from "../src/lib/tests/mutations";
import { getTestByCode } from "../src/lib/tests/queries";
import { checkAnswer } from "../src/lib/tests/check-answer";
import { TestRuleError } from "../src/lib/tests/validate";
import {
  addNode,
  addSteps,
  createCourse,
  deleteNode,
  enrollStudents,
  unenrollStudent,
  updateCourse,
  updateStep,
} from "../src/lib/courses/mutations";
import { addStudent } from "../src/lib/students/mutations";
import { LIMITS } from "../src/lib/rate-limit";
import { createAgeCategory, createSource, createTopic } from "../src/lib/taxonomy/mutations";
import { GET as coursesRoute } from "../src/app/api/tg/student/courses/route";
import { GET as courseRoute } from "../src/app/api/tg/student/courses/[id]/route";
import { GET as stepRoute } from "../src/app/api/tg/student/steps/[id]/route";
import { POST as answerRoute } from "../src/app/api/tg/student/steps/[id]/answer/route";
import { POST as doneRoute } from "../src/app/api/tg/student/steps/[id]/done/route";
import { GET as gradesRoute } from "../src/app/api/tg/student/grades/route";
import { createSolutionTx } from "../src/lib/problems/solutions";

const TOKEN = "123456:FAKE-student-app-smoke-token";
process.env.TELEGRAM_BOT_TOKEN = TOKEN;

(globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] = {
  cf: undefined,
  ctx: { waitUntil() {} },
  env: {},
};

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

/** initData signed like Telegram does (node:crypto, independent of the app code). */
function initData(telegramId: number): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: telegramId, first_name: "Smoke" }),
  };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

/** Call a route handler as Telegram user `tgId`; returns status + JSON body. */
async function call(
  handler: Handler,
  tgId: number,
  id = "",
  init: { method?: string; json?: unknown; body?: BodyInit } = {}
) {
  const headers = new Headers({ authorization: `tma ${initData(tgId)}` });
  if (init.json !== undefined) headers.set("content-type", "application/json");
  const res = await handler(
    new Request(`http://local.test/api/tg/student/x/${id}`, {
      method: init.method ?? (init.json !== undefined || init.body ? "POST" : "GET"),
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    }),
    { params: Promise.resolve({ id }) }
  );
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- smoke reads loose JSON
    body: (type.includes("json") ? await res.json() : await res.arrayBuffer()) as any,
  };
}

const TAG = Date.now();
const tg = (n: number) => 7_100_000_000_000 + (TAG % 1_000_000_000) * 100 + n;

async function makeTeacher(n: number) {
  const [u] = await db
    .insert(users)
    .values({
      email: `student-app-smoke-${n}-${TAG}@local.test`,
      passwordHash: "!unusable",
      fullName: `Student app smoke ${n}`,
      telegramId: tg(n),
    })
    .returning({ id: users.id });
  return u!.id;
}

async function main() {
  const teacherIds: string[] = [];
  const tgIds: number[] = [];
  try {
    const A = await makeTeacher(1);
    const B = await makeTeacher(2);
    teacherIds.push(A, B);
    tgIds.push(tg(1), tg(2));
    const topicId = await createTopic({ name: "T", parentId: null, description: null }, A);
    const sourceId = await createSource({ name: "S", parentId: null, logoStorageKey: null, description: null }, A);
    const ageId = await createAgeCategory({ name: "A", description: null }, A);
    const tax = { topicIds: [topicId], ageCategoryIds: [ageId] };
    const problemId = (await createProblemTx({ bodyMd: "Masala $x^2$", sourceId, ...tax }, A)).id;
    const closed = await createTestTx(
      {
        kind: "closed",
        bodyMd: "Qaysi son tub?",
        explanationMd: "7 faqat 1 ga va o'ziga bo'linadi",
        ...tax,
        options: [
          { bodyMd: "4", isCorrect: false },
          { bodyMd: "$7$", isCorrect: true },
          { bodyMd: "9", isCorrect: false },
        ],
      },
      A
    );
    const open = await createTestTx(
      { kind: "open", bodyMd: "Yarmi?", ...tax, answers: [{ text: "1/2", matchMode: "number", tolerance: null }] },
      A
    );
    const qc = (await getTestByCode(A, closed.code))!;
    const [wrongOpt, rightOpt] = [qc.options[0]!.id, qc.options[1]!.id];

    // Course C (published): text, video, closed test, open test, problem.
    const C = await createCourse(A, "Smoke kurs");
    const point = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", C, "1-bob"), "Stage"), "Point");
    const [sText, sVideo, sClosed, sOpen, sProblem] = await addSteps(A, point, null, [
      { kind: "text", bodyMd: "Kirish $a^2$" },
      { kind: "video", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
      { kind: "test", testQuestionId: closed.id },
      { kind: "test", testQuestionId: open.id },
      { kind: "problem", problemId },
    ]);
    await updateCourse(A, C, {
      status: "published",
      sequentialUnlock: true,
      solutionVisibility: "never",
      completionRule: "attempt",
    });
    // Draft course D and B's published course E.
    const D = await createCourse(A, "Qoralama");
    await addSteps(A, await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", D, "b"), "s"), "p"), null, [
      { kind: "text", bodyMd: "draft" },
    ]);
    const E = await createCourse(B, "B kursi");
    const [sE] = await addSteps(B, await addNode(B, "point", await addNode(B, "stage", await addNode(B, "chapter", E, "b"), "s"), "p"), null, [
      { kind: "text", bodyMd: "B" },
    ]);
    await updateCourse(B, E, { status: "published" });

    const s1 = tg(11), s2 = tg(12), s3 = tg(13);
    tgIds.push(s1, s2, s3, tg(99));
    const S1 = await addStudent(A, { telegramId: s1, fullName: "S1" });
    const S2 = await addStudent(A, { telegramId: s2, fullName: "S2" });
    await addStudent(B, { telegramId: s3, fullName: "S3" });
    await enrollStudents(A, C, [S1, S2]);
    await enrollStudents(A, D, [S1]);

    // ---- [1] access -------------------------------------------------------
    const list1 = await call(coursesRoute, s1);
    assert(list1.status === 200 && list1.body.courses.length === 1 && list1.body.courses[0].id === C, "S1 sees only the published course");
    assert(list1.body.courses[0].percent === 0 && list1.body.courses[0].total === 5, "0% of 5 steps");
    assert((await call(courseRoute, s1, D)).status === 404, "draft course → 404");
    assert((await call(courseRoute, s1, E)).status === 404, "not enrolled (other teacher) → 404");
    assert((await call(stepRoute, s1, sE!)).status === 404, "step of a foreign course → 404");
    assert((await call(courseRoute, s3, C)).status === 404, "not enrolled → 404");
    assert((await call(stepRoute, s3, sText!)).status === 404, "not enrolled step → 404");
    assert((await call(courseRoute, tg(99), C)).status === 404, "stranger → 404");
    assert((await call(stepRoute, s1, "not-a-uuid")).status === 404, "garbage id → 404");
    const bad = await courseRoute(new Request("http://local.test", { headers: { authorization: "tma hash=x" } }), {
      params: Promise.resolve({ id: C }),
    });
    assert(bad.status === 401, "forged initData → 401");
    await unenrollStudent(A, C, S2);
    assert((await call(courseRoute, s2, C)).status === 404, "removed from course → 404");
    assert((await call(stepRoute, s2, sText!)).status === 404, "removed → step 404");
    assert((await call(coursesRoute, s2)).body.courses.length === 0, "removed → not listed");
    await enrollStudents(A, C, [S2]);
    await updateCourse(A, C, { status: "archived" });
    assert((await call(stepRoute, s1, sText!)).status === 404, "archived course → 404");
    await updateCourse(A, C, { status: "published" });
    console.log("[1] access: enrolled / not enrolled / removed / unpublished");

    // ---- [2] sequential locks + progress ---------------------------------------
    const tree = await call(courseRoute, s1, C);
    const steps = tree.body.chapters[0].stages[0].points[0].steps;
    assert(steps.map((s: { locked: boolean }) => s.locked).join() === "false,true,true,true,true", "only the first step open");
    assert((await call(stepRoute, s1, sVideo!)).status === 403, "locked step → 403");
    assert((await call(answerRoute, s1, sClosed!, { json: { optionId: rightOpt } })).status === 403, "answering a locked test → 403");
    const t = await call(stepRoute, s1, sText!);
    assert(t.status === 200 && t.body.bodyMd === "Kirish $a^2$" && t.body.nextLocked === false, "text opens; next unlocked by it");
    const v = await call(stepRoute, s1, sVideo!);
    assert(v.status === 200 && v.body.videoId === "dQw4w9WgXcQ" && v.body.prevId === sText, "video opens with prev");
    const c1 = await call(stepRoute, s1, sClosed!);
    assert(c1.status === 200 && c1.body.nextLocked === true, "test opened but not done → next locked");
    assert(c1.body.test.options.length === 3 && !("isCorrect" in c1.body.test.options[0]), "options without correct flags");
    assert(c1.body.solution === null, "never → no solution");
    assert((await call(stepRoute, s1, sOpen!)).status === 403, "open test still locked");
    const prog = (await call(coursesRoute, s1)).body.courses[0];
    assert(prog.completed === 2 && prog.percent === 40, `progress 2/5 = 40% (${prog.percent})`);
    console.log("[2] sequential locks on the server; progress %");

    // ---- [3] test answers + max_attempts + visibility ---------------------------
    await updateCourse(A, C, { maxAttempts: 2, solutionVisibility: "after_submit", completionRule: "passed" });
    assert((await call(answerRoute, s1, sClosed!, { json: { optionId: "x" } })).status === 400, "unknown option → 400");
    const a1 = await call(answerRoute, s1, sClosed!, { json: { optionId: wrongOpt } });
    assert(a1.status === 200 && a1.body.isCorrect === false, "wrong answer graded false");
    let view = (await call(stepRoute, s1, sClosed!)).body;
    assert(view.submissions.length === 1 && view.submissions[0].score === 0 && view.submissions[0].status === "graded", "graded at once, 0 points");
    assert(view.attempts.used === 1 && view.attempts.canSubmit && view.solution === null, "after_submit: hidden while attempts remain");
    assert(view.nextLocked === true, "passed: a wrong answer with tries left keeps the next step locked");
    const a2 = await call(answerRoute, s1, sClosed!, { json: { optionId: rightOpt } });
    assert(a2.body.isCorrect === checkAnswer({ kind: "closed", options: qc.options }, { optionId: rightOpt }), "same verdict as checkAnswer");
    view = (await call(stepRoute, s1, sClosed!)).body;
    assert(view.submissions[1].score === 1 && view.attempts.reason === "Javobingiz to'g'ri", "correct → max points, closed");
    assert(view.solution?.correctOptionId === rightOpt && /bo'linadi/.test(view.solution.explanationMd), "after_submit: shown once settled");
    assert(view.nextLocked === false, "passed: the correct answer unlocks the next step");
    const a3 = await call(answerRoute, s1, sClosed!, { json: { optionId: rightOpt } });
    assert(a3.status === 409, "no answer after a correct one");
    // Open test: two wrong numeric answers use up max_attempts = 2.
    const o1 = (await call(stepRoute, s1, sOpen!)).body;
    assert(o1.test.kind === "open" && o1.test.numeric === true, "numeric open test");
    assert((await call(answerRoute, s1, sOpen!, { json: { text: "  " } })).status === 400, "blank answer → 400");
    assert((await call(answerRoute, s1, sOpen!, { json: { text: "0,4" } })).body.isCorrect === false, "0,4 wrong");
    await updateCourse(A, C, { solutionVisibility: "always" });
    assert((await call(stepRoute, s1, sOpen!)).body.solution.answers.join() === "1/2", "always → shown even with attempts left");
    await updateCourse(A, C, { solutionVisibility: "after_graded" });
    assert((await call(stepRoute, s1, sOpen!)).body.solution === null, "after_graded test: hidden while attempts remain");
    assert((await call(answerRoute, s1, sOpen!, { json: { text: "0.3" } })).body.isCorrect === false, "0.3 wrong");
    const exhausted = await call(answerRoute, s1, sOpen!, { json: { text: "0.5" } });
    assert(exhausted.status === 409 && exhausted.body.error === "Urinishlar tugadi", "max_attempts enforced");
    view = (await call(stepRoute, s1, sOpen!)).body;
    assert(view.solution?.answers.join() === "1/2", "after_graded: shown when attempts are used up");
    assert(view.nextLocked === false, "passed: no tries left also finishes the step");
    await updateCourse(A, C, { completionRule: "attempt" });
    console.log("[3] checkAnswer grading, max_attempts, visibility never/after_submit/after_graded/always");

    // ---- [4] due_at -------------------------------------------------------------
    await updateStep(A, sOpen!, { maxPoints: 1, dueAt: new Date(Date.now() - 60_000) });
    await updateCourse(A, C, { maxAttempts: null });
    const late = await call(answerRoute, s1, sOpen!, { json: { text: "0.5" } });
    assert(late.status === 409 && late.body.error === "Topshirish muddati tugagan", "due_at passed → closed");
    await updateStep(A, sOpen!, { maxPoints: 1, dueAt: new Date(Date.now() + 3_600_000) });
    assert((await call(answerRoute, s1, sOpen!, { json: { text: "1/2" } })).body.isCorrect === true, "before due + unlimited → accepted");
    console.log("[4] due_at closes answering");

    // ---- [5] answered options are kept; steps with submissions are hidden ------
    const keepIds = { ...qc, options: qc.options.map((o) => ({ id: o.id, bodyMd: o.bodyMd, isCorrect: o.isCorrect })) };
    let refused = false;
    try {
      await updateTestTx(closed.id, { ...keepIds, kind: "closed", explanationMd: null, options: keepIds.options.slice(1) }, A);
    } catch (e) {
      refused = e instanceof TestRuleError;
    }
    assert(refused, "deleting an answered option is refused");
    await updateTestTx(closed.id, { ...keepIds, kind: "closed", explanationMd: null, options: keepIds.options.slice(0, 2) }, A);
    assert((await getTestByCode(A, closed.code))!.options.length === 2, "unanswered option can go");
    // Changing the key re-grades stored answers (and flips them back).
    const scoresOf = async () =>
      (
        await db
          .select({ optionId: submissions.optionId, isCorrect: submissions.isCorrect, score: submissions.score })
          .from(submissions)
          .where(and(eq(submissions.stepId, sClosed!), eq(submissions.studentId, S1)))
          .orderBy(submissions.attemptNo)
      ).map((r) => `${r.isCorrect}:${r.score}`).join();
    assert((await scoresOf()) === "false:0,true:1", `before re-key (${await scoresOf()})`);
    const two = keepIds.options.slice(0, 2);
    const rekey = (correctId: string) =>
      updateTestTx(
        closed.id,
        { ...keepIds, kind: "closed", explanationMd: null, options: two.map((o) => ({ ...o, isCorrect: o.id === correctId })) },
        A
      );
    await rekey(wrongOpt);
    assert((await scoresOf()) === "true:1,false:0", `re-keyed: verdicts and scores follow (${await scoresOf()})`);
    await rekey(rightOpt);
    assert((await scoresOf()) === "false:0,true:1", "re-keyed back");
    // max_points change rescales stored test scores.
    await updateStep(A, sClosed!, { maxPoints: 3 });
    assert((await scoresOf()) === "false:0,true:3", `max_points 3 → correct answer worth 3 (${await scoresOf()})`);
    await updateStep(A, sClosed!, { maxPoints: 1 });
    assert((await scoresOf()) === "false:0,true:1", "max_points back to 1");
    assert((await deleteNode(A, "step", sClosed!)) === "hidden", "step with submissions hidden, not deleted");
    const [hidden] = await db.select({ h: courseSteps.hiddenAt }).from(courseSteps).where(eq(courseSteps.id, sClosed!));
    assert(hidden?.h, "hidden_at set");
    assert((await call(stepRoute, s1, sClosed!)).status === 404, "hidden step → 404");
    await db.update(courseSteps).set({ hiddenAt: null }).where(eq(courseSteps.id, sClosed!));
    console.log("[5] answered options kept; steps with submissions hidden");

    // ---- [6] problems: "Yechdim", no answers for the student ---------------------
    await updateCourse(A, C, { solutionVisibility: "always" });
    await db.update(problems).set({ answerMd: "MAXFIY-JAVOB" }).where(eq(problems.id, problemId));
    await createSolutionTx(problemId, "MAXFIY-YECHIM", A);
    const done = (tgId: number, value: unknown, stepId = sProblem!) => call(doneRoute, tgId, stepId, { json: { done: value } });
    let pv = (await call(stepRoute, s1, sProblem!)).body;
    assert(pv.bodyMd === "Masala $x^2$" && pv.check.done === false && pv.check.status === null, "problem opens, not done");
    assert((await done(s1, "yes")).status === 400, "garbage → 400");
    assert((await done(s3, true)).status === 404, "not enrolled → 404");
    assert((await done(s2, true)).status === 403, "locked problem → 403");
    assert((await done(s1, true, sClosed!)).status === 400, "a test can't be marked by hand");
    assert((await done(s1, true)).status === 200, "Yechdim");
    pv = (await call(stepRoute, s1, sProblem!)).body;
    assert(pv.check.done === true, "marked done");
    assert((await call(coursesRoute, s1)).body.courses[0].percent === 100, "counts in the progress");
    assert((await done(s1, false)).status === 200, "taken back");
    assert((await call(stepRoute, s1, sProblem!)).body.check.done === false, "not done again");
    await done(s1, true);
    const everything = JSON.stringify([
      (await call(stepRoute, s1, sProblem!)).body,
      (await call(courseRoute, s1, C)).body,
      (await call(gradesRoute, s1)).body,
    ]);
    assert(!everything.includes("MAXFIY"), "answer and solution never reach the student, whatever the visibility");
    console.log("[6] problems: Yechdim on / off, access, answers never shown to the student");

    // ---- [7] Baholarim ------------------------------------------------------------
    const grades = (await call(gradesRoute, s1)).body.courses;
    assert(grades.length === 1 && grades[0].id === C, "grades for the one course");
    const byStep = Object.fromEntries(grades[0].steps.map((s: { stepId: string }) => [s.stepId, s]));
    assert(byStep[sClosed!].score === 1 && byStep[sOpen!].score === 1, "test scores");
    assert(byStep[sProblem!].done === true && byStep[sProblem!].score === null, "problem done, not graded yet");
    assert(grades[0].score === 2, `total ${grades[0].score}`);
    assert((await call(gradesRoute, s2)).body.courses[0].steps.every((s: { status: unknown }) => s.status === null), "S2 has nothing");
    console.log("[7] Baholarim: scores and done marks");

    // ---- [8] Rate limits (roadmap 9.1.1) --------------------------------------
    // Answers are capped per student per minute; S2 hammers a test it can't
    // pass validation on (400s still count) until it gets 429.
    let limited: Awaited<ReturnType<typeof call>> | null = null;
    for (let i = 0; i < LIMITS.answer.max + 2 && !limited; i++) {
      const r = await call(answerRoute, s2, sClosed!, { json: { optionId: "x" } });
      if (r.status === 429) limited = r;
    }
    assert(limited && typeof limited.body.error === "string", "answers past the limit → 429");
    assert((await call(gradesRoute, s2)).status === 200, "other routes still answer");
    console.log(`[8] rate limit: answers capped at ${LIMITS.answer.max}/min per student`);

    // ---- [9] "passed" courses never lock for good ------------------------------
    // S3 (another teacher's student so far) joins A's group; fresh course F:
    // sequential, "passed", 3 tries — a closed test, then a text step.
    const S3a = await addStudent(A, { telegramId: tg(14), fullName: "S3a" });
    const s3a = tg(14);
    tgIds.push(s3a);
    const q9 = await createTestTx(
      {
        kind: "closed",
        bodyMd: "2+2?",
        ...tax,
        options: [
          { bodyMd: "4", isCorrect: true },
          { bodyMd: "5", isCorrect: false },
        ],
      },
      A
    );
    const q9opts = (await getTestByCode(A, q9.code))!.options;
    const [o4, o5] = [q9opts[0]!.id, q9opts[1]!.id];
    const F = await createCourse(A, "Passed kurs");
    const pF = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", F, "b"), "s"), "p");
    const [fTest, fText] = await addSteps(A, pF, null, [
      { kind: "test", testQuestionId: q9.id },
      { kind: "text", bodyMd: "keyin" },
    ]);
    await updateCourse(A, F, { status: "published", sequentialUnlock: true, completionRule: "passed", maxAttempts: 3 });
    await updateStep(A, fTest!, { dueAt: new Date(Date.now() + 3_600_000) });
    await enrollStudents(A, F, [S3a]);
    const locksF = async () =>
      (await call(courseRoute, s3a, F)).body.chapters[0].stages[0].points[0].steps
        .map((x: { locked: boolean }) => x.locked)
        .join();
    assert((await call(answerRoute, s3a, fTest!, { json: { optionId: o5 } })).status === 200, "wrong answer accepted");
    assert((await locksF()) === "false,true", "wrong answer with tries left → next locked");
    // Deadline passes with tries left: the student can't answer any more,
    // so the step must stop blocking the rest of the course.
    await updateStep(A, fTest!, { dueAt: new Date(Date.now() - 1000) });
    assert((await locksF()) === "false,false", `past-due step no longer blocks (${await locksF()})`);
    // The step page and "Davom etish" must agree with the tree.
    assert((await call(stepRoute, s3a, fTest!)).body.nextLocked === false, "past-due step page: next is open");
    const resumeF = async () => (await call(courseRoute, s3a, F)).body.resumeStepId;
    assert((await resumeF()) === fText, "resume skips a past-due step that can't be answered");
    assert((await call(stepRoute, s3a, fText!)).status === 200, "step after a past-due one opens");
    assert((await resumeF()) === null, "only past-due steps left → nothing to resume");
    await updateStep(A, fTest!, { dueAt: null });
    assert((await locksF()) === "false,true", "deadline removed → locked again");
    // Re-grading works both ways: correct → step done; key moved away →
    // step reopened (a correct answer no longer exists, tries are left).
    const rekey9 = (correctId: string) =>
      updateTestTx(
        q9.id,
        { kind: "closed", bodyMd: "2+2?", explanationMd: null, ...tax, options: q9opts.map((o) => ({ id: o.id, bodyMd: o.bodyMd, isCorrect: o.id === correctId })) },
        A
      );
    await rekey9(o5);
    assert((await locksF()) === "false,false", "answer became correct → step done");
    await rekey9(o4);
    assert((await locksF()) === "false,true", `answer became wrong → step reopened (${await locksF()})`);
    // "passed" → "attempt": what was already answered now counts as done.
    await updateCourse(A, F, { completionRule: "attempt" });
    assert((await locksF()) === "false,false", "switch to 'attempt' completes answered steps");
    console.log("[9] passed courses: deadline unblocks, re-grade both ways, rule switch");
  } finally {
    if (tgIds.length) {
      const sids = (await db.select({ id: students.id }).from(students).where(inArray(students.telegramId, tgIds))).map((r) => r.id);
      const keys = [...tgIds.map((t) => `api:tg${t}`), ...sids.flatMap((id) => [`answer:${id}`])];
      await db.delete(rateLimits).where(inArray(rateLimits.key, keys));
    }
    if (tgIds.length) await db.delete(students).where(inArray(students.telegramId, tgIds)); // cascades submissions
    if (teacherIds.length) {
      await db.delete(courses).where(inArray(courses.ownerId, teacherIds));
      await db.delete(problems).where(inArray(problems.createdBy, teacherIds));
      await db.delete(testQuestions).where(inArray(testQuestions.ownerId, teacherIds));
      await db.delete(topics).where(inArray(topics.ownerId, teacherIds));
      await db.delete(sources).where(inArray(sources.ownerId, teacherIds));
      await db.delete(ageCategories).where(inArray(ageCategories.ownerId, teacherIds));
      await db.delete(users).where(inArray(users.id, teacherIds));
    }
  }
  console.log("\nStudent app smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Student app smoke FAILED:", e);
  process.exit(1);
});
