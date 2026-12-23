// Exams and the public bank, against a real DB (no Telegram):
//   - building: bank questions, random pick, points, publish rules, freeze
//   - taking: window, one running attempt, autosave, deadline, grading
//     with points and penalty, attempts limit, review rules, ranking
//   - private items never reach the public side; items of a running exam
//     and of a course don't leak answers; practice points
//   - key changes re-judge results; used questions can't be deleted
//   - cron: overdue attempts are handed in
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/exams-smoke.ts

import "../src/db/load-env";

import { eq, inArray, sql } from "drizzle-orm";
import { db } from "../src/db";
import { exams, problems, students, testQuestions, users } from "../src/db/schema";
import { StudentStepError } from "../src/lib/courses/student";
import { addNode, addSteps, createCourse } from "../src/lib/courses/mutations";
import {
  addExamQuestions,
  addRandomQuestions,
  createExam,
  deleteExam,
  ExamRuleError,
  examResults,
  getAdminExam,
  saveExamQuestions,
  setExamStatus,
  updateExam,
  type ExamSettings,
} from "../src/lib/exams/admin";
import { runExamCron } from "../src/lib/exams/notifications";
import { canReview, deadlineOf, examPhase, formatDuration, shuffled } from "../src/lib/exams/rules";
import { examRanking, getAttempt, getExam, listExams, saveAnswer, setReminder, startExam, submitAttempt } from "../src/lib/exams/student";
import {
  actOnProblem,
  answerQuestion,
  bankTopics,
  getPublicProblem,
  getPublicQuestion,
  listBank,
  numericAnswer,
  practiceRanking,
  practiceStats,
} from "../src/lib/practice/bank";
import { setPublic, setPublicProblems } from "../src/lib/practice/visibility";
import { createProblemTx } from "../src/lib/problems/mutations";
import { createAgeCategory, createSource, createTopic } from "../src/lib/taxonomy/mutations";
import { createTestTx, deleteTestTx, updateTestTx } from "../src/lib/tests/mutations";
import { getTestByCode } from "../src/lib/tests/queries";
import { TestRuleError } from "../src/lib/tests/validate";
import { ensureStudent } from "../src/lib/students/mutations";

// No real messages from here.
delete process.env.TELEGRAM_BOT_TOKEN;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function refused(fn: () => Promise<unknown>, what: string, status?: number) {
  try {
    await fn();
  } catch (e) {
    const known = e instanceof StudentStepError || e instanceof ExamRuleError || e instanceof TestRuleError;
    assert(known, `${what}: unexpected error ${e}`);
    if (status) assert(e instanceof StudentStepError && e.status === status, `${what}: status ${(e as StudentStepError).status}`);
    return;
  }
  throw new Error(`assertion failed: ${what} should be refused`);
}

const TAG = Date.now();
const tg = (n: number) => 7_200_000_000_000 + (TAG % 1_000_000_000) * 100 + n;
const MIN = 60_000;

function rules() {
  const now = Date.now();
  const at = (m: number) => new Date(now + m * MIN);
  assert(examPhase({ startsAt: at(1), endsAt: at(2) }) === "soon", "soon");
  assert(examPhase({ startsAt: at(-1), endsAt: at(2) }) === "open", "open");
  assert(examPhase({ startsAt: at(-2), endsAt: at(-1) }) === "ended", "ended");
  assert(deadlineOf({ durationMin: 60, endsAt: at(30) }, new Date(now))!.getTime() === at(30).getTime(), "end caps duration");
  assert(deadlineOf({ durationMin: null, endsAt: null }, new Date(now)) === null, "no limit");
  assert(!canReview({ review: "end", endsAt: at(1) }) && canReview({ review: "end", endsAt: at(-1) }), "review at the end");
  assert(!canReview({ review: "never", endsAt: at(-1) }), "never");
  assert(formatDuration(90) === "1 soat 30 daqiqa", "duration text");
  const items = Array.from({ length: 12 }, (_, i) => ({ id: `q${i}` }));
  const one = shuffled(items, "a").map((x) => x.id).join();
  assert(one === shuffled(items, "a").map((x) => x.id).join(), "same seed, same order");
  assert(one !== shuffled(items, "b").map((x) => x.id).join(), "other seed, other order");
  for (const [raw, want] of [["$12$", "12"], ["x = 5.", "5"], ["$\\frac{3}{4}$", "3/4"], ["1, 2", null], ["$x>3$", null], ["-0,5", "-0,5"], ["", null]] as const) {
    assert(numericAnswer(raw) === want, `numericAnswer(${raw}) = ${numericAnswer(raw)}`);
  }
  console.log("[1] rules");
}

async function main() {
  rules();
  const owners: string[] = [];
  const tgIds: number[] = [];
  try {
    const owner = async (n: number) => {
      const [u] = await db
        .insert(users)
        .values({ email: `exams-smoke-${n}-${TAG}@local.test`, passwordHash: "!unusable", fullName: `Exams ${n}` })
        .returning({ id: users.id });
      owners.push(u!.id);
      return u!.id;
    };
    const A = await owner(1);
    const B = await owner(2);
    const student = async (n: number, first: string, last?: string) => {
      tgIds.push(tg(n));
      return ensureStudent({ id: tg(n), first_name: first, last_name: last });
    };
    const S1 = await student(1, "Ali", "Valiyev");
    const S2 = await student(2, "Olim");
    const S3 = await student(3, "Nodir");
    const topic = await createTopic({ name: `T ${TAG}`, parentId: null, description: null }, A);
    const other = await createTopic({ name: `U ${TAG}`, parentId: null, description: null }, A);
    const closed = (n: number) =>
      createTestTx(
        {
          kind: "closed",
          bodyMd: `Savol ${n}`,
          topicIds: [topic],
          options: [{ bodyMd: "ha", isCorrect: true }, { bodyMd: "yo'q", isCorrect: false }, { bodyMd: "balki", isCorrect: false }],
        },
        A
      );
    const [q1, q2, q3] = [await closed(1), await closed(2), await closed(3)];
    const open = await createTestTx(
      { kind: "open", bodyMd: "2+2", topicIds: [other], answers: [{ text: "4", matchMode: "number", tolerance: null }] },
      A
    );
    const foreign = await createTestTx({ kind: "open", bodyMd: "B", answers: [{ text: "1", matchMode: "number", tolerance: null }] }, B);

    // ---- building ------------------------------------------------------------
    const E = await createExam(A, "olympiad");
    const base: ExamSettings = {
      kind: "olympiad",
      title: `Olimpiada ${TAG}`,
      descriptionMd: null,
      audience: "public",
      startsAt: null,
      endsAt: null,
      durationMin: 60,
      maxAttempts: 1,
      shuffle: true,
      wrongPenalty: 0.5,
      passPercent: 50,
      review: "end",
      showRanking: true,
    };
    await updateExam(A, E, base);
    await refused(() => updateExam(B, E, base), "someone else's exam");
    await refused(() => setExamStatus(A, E, "published"), "publish without times");
    const window = { startsAt: new Date(Date.now() + 10 * MIN), endsAt: new Date(Date.now() + 200 * MIN) };
    await updateExam(A, E, { ...base, ...window });
    await refused(() => setExamStatus(A, E, "published"), "publish without questions");
    assert((await addExamQuestions(A, E, [q1.id, q1.id, foreign.id])) === 1, "own questions only, once");
    assert((await addRandomQuestions(A, E, { count: 10, topic: (await db.execute(sql`SELECT code FROM topics WHERE id = ${topic}`) as unknown as { code: string }[])[0]!.code, level: null })) === 2, "random by topic");
    await addExamQuestions(A, E, [open.id]);
    const points: Record<string, number> = { [q1.id]: 1, [q2.id]: 2, [q3.id]: 3, [open.id]: 4 };
    await saveExamQuestions(A, E, [open.id, q3.id, q2.id, q1.id].map((id) => ({ id, points: points[id]! })));
    const built = (await getAdminExam(A, E))!;
    assert(built.questions.map((q) => q.points).join() === "4,3,2,1", "order and points saved");
    assert((await getAdminExam(B, E)) === null, "admin view is the owner's");
    await setExamStatus(A, E, "published");
    await refused(() => saveExamQuestions(A, E, []), "a published exam keeps a question");
    await refused(() => updateExam(A, E, base), "a published olympiad keeps its times");
    console.log("[2] building");

    // ---- before the start ------------------------------------------------------
    assert((await listExams(S1)).some((e) => e.id === E && e.phase === "soon"), "listed as upcoming");
    await refused(() => startExam(S1, E), "too early", 409);
    assert((await setReminder(S1, E, true)).reminded && (await getExam(S1, E)).reminded, "reminder on");
    await setPublic(A, "test", [q1.id, open.id], true);
    await refused(() => getPublicQuestion(S1, q1.code), "question of a coming exam stays hidden", 404);

    // ---- taking -----------------------------------------------------------------
    await db.update(exams).set({ startsAt: new Date(Date.now() - MIN) }).where(eq(exams.id, E));
    const [a, again] = await Promise.all([startExam(S1, E), startExam(S1, E)]);
    assert(a.attemptId === again.attemptId, "a double tap starts once");
    await refused(() => saveExamQuestions(A, E, []), "frozen after the first start");
    await refused(() => deleteExam(A, E), "can't delete a taken exam");
    await refused(() => setExamStatus(A, E, "draft"), "can't go back to draft");
    const view = await getAttempt(S1, a.attemptId);
    assert(view.questions!.length === 4 && view.review === null && view.result === null, "questions, no answers");
    assert(!/isCorrect|is_correct|answers|explanation/.test(JSON.stringify(view)), "nothing gives the key away");
    assert(view.secondsLeft! > 59 * 60 && view.secondsLeft! <= 60 * 60, "clock");
    await refused(() => getAttempt(S2, a.attemptId), "someone else's attempt", 404);
    await refused(() => saveAnswer(S2, a.attemptId, { questionId: open.id, text: "4" }), "answering for someone else", 404);
    const opt = async (code: string, right: boolean) =>
      (await getTestByCode(A, code))!.options.find((o) => o.isCorrect === right)!.id;
    const put = (s: string, at: string, questionId: string, x: { optionId?: string; text?: string }) => saveAnswer(s, at, { questionId, ...x });
    await put(S1, a.attemptId, open.id, { text: "5" });
    await put(S1, a.attemptId, open.id, { text: "4,0" });
    await put(S1, a.attemptId, q3.id, { optionId: await opt(q3.code, true) });
    await put(S1, a.attemptId, q2.id, { optionId: await opt(q2.code, false) });
    await put(S1, a.attemptId, q1.id, { optionId: await opt(q1.code, true) });
    await put(S1, a.attemptId, q1.id, {});
    await refused(() => put(S1, a.attemptId, q1.id, { optionId: crypto.randomUUID() }), "unknown option", 400);
    await refused(() => put(S1, a.attemptId, foreign.id, { text: "1" }), "question of another exam", 404);
    assert((await getAttempt(S1, a.attemptId)).questions!.filter((q) => q.answer).length === 3, "answers kept, one taken back");
    await Promise.all([submitAttempt(S1, a.attemptId), submitAttempt(S1, a.attemptId)]);
    const done = await getAttempt(S1, a.attemptId);
    assert(done.result!.score === 6.5 && done.result!.maxScore === 10, `4 + 3 − 0.5 of 10, got ${done.result!.score}`);
    assert(done.result!.correct === 2 && done.result!.wrong === 1, "right and wrong counted");
    assert(done.questions === null && done.review === null, "no review before the end");
    await refused(() => put(S1, a.attemptId, q1.id, { optionId: "" }), "answer after handing in", 409);
    await refused(() => startExam(S1, E), "one attempt only", 409);

    // Late: the server hands in what was saved.
    const b = await startExam(S2, E);
    await put(S2, b.attemptId, open.id, { text: "4" });
    await db.execute(sql`UPDATE exam_attempts SET started_at = now() - interval '61 minutes', deadline_at = now() - interval '1 minute' WHERE id = ${b.attemptId}`);
    await refused(() => put(S2, b.attemptId, q1.id, { optionId: q1.id }), "answer after the deadline", 409);
    assert((await runExamCron()).closed === 1, "cron hands in the overdue attempt");
    assert((await getAttempt(S2, b.attemptId)).result!.score === 4, "saved answers count");
    // All wrong: a penalty never makes the total negative.
    const c = await startExam(S3, E);
    await put(S3, c.attemptId, q1.id, { optionId: await opt(q1.code, false) });
    await submitAttempt(S3, c.attemptId);
    assert((await getAttempt(S3, c.attemptId)).result!.score === 0, "not below zero");

    const board = await examRanking(S2, E);
    assert(board.rows.map((r) => r.name).join() === "Ali V.,Olim,Nodir", `ranking: ${board.rows.map((r) => r.name)}`);
    assert(board.rows[1]!.me && board.rows[1]!.place === 2 && board.total === 3, "my place");
    assert(!JSON.stringify(board).includes(S1), "no ids in the ranking");
    const res = (await examResults(A, E))!;
    assert(res.people[0]!.name === "Ali Valiyev" && res.people.length === 3, "admin sees full names");
    assert(res.questions[0]!.correct === 2 && res.questions[0]!.total === 3, "per-question numbers");
    console.log("[3] taking, grading, ranking");

    // ---- the end: review, hidden questions return ------------------------------
    await updateExam(A, E, { ...base, startsAt: new Date(Date.now() - 100 * MIN), endsAt: new Date(Date.now() - MIN) });
    const after = await getAttempt(S1, a.attemptId);
    assert(after.review![open.id]!.isCorrect === true && after.review![q1.id]!.isCorrect === null, "review after the end");
    assert(after.review![open.id]!.answers.join() === "4" && after.review![q2.id]!.correctOptionId, "right answers shown");
    const S4 = await student(4, "Kech");
    await refused(() => startExam(S4, E), "after the end", 409);
    await runExamCron();
    assert((await getPublicQuestion(S1, q1.code)).code === q1.code, "public again after the exam");

    // Points kept in step with the key.
    const t2 = (await getTestByCode(A, q2.code))!;
    await updateTestTx(
      q2.id,
      { kind: "closed", bodyMd: t2.bodyMd, topicIds: t2.topicIds, options: t2.options.map((o) => ({ id: o.id, bodyMd: o.bodyMd, isCorrect: o.bodyMd === "yo'q" })) },
      A
    );
    assert((await getAttempt(S1, a.attemptId)).result!.score === 9, "a fixed key re-judges results");
    await refused(() => deleteTestTx(q2.id, A), "a question of an exam can't be deleted");
    console.log("[4] review and key changes");

    // ---- public / private bank ---------------------------------------------------
    const tax = {
      topicIds: [topic],
      ageCategoryIds: [await createAgeCategory({ name: `Y ${TAG}`, description: null }, A)],
      sourceId: await createSource({ name: `M ${TAG}`, parentId: null, logoStorageKey: null, description: null }, A),
    };
    const p1 = await createProblemTx({ bodyMd: `Birinchi ${TAG}`, ...tax }, A);
    const p2 = await createProblemTx({ bodyMd: `Ikkinchi ${TAG}`, ...tax }, A);
    await db.update(problems).set({ answerMd: "$\\frac{1}{2}$" }).where(eq(problems.id, p1.id));
    await db.update(problems).set({ answerMd: "Isbot" }).where(eq(problems.id, p2.id));
    const codeOf = async (id: string) => (await db.select({ code: problems.code }).from(problems).where(eq(problems.id, id)))[0]!.code;
    const [c1, c2] = [await codeOf(p1.id), await codeOf(p2.id)];
    await refused(() => getPublicProblem(S1, c1), "private by default", 404);
    await refused(() => actOnProblem(S1, c1, { action: "reveal" }), "private: no answer either", 404);
    assert((await listBank(S1, { kind: "problem", q: String(TAG) }, 1)).total === 0, "private isn't listed");
    assert((await setPublic(B, "problem", [p1.id], true)) === 0, "only the owner opens");
    assert((await setPublicProblems(A, { search: String(TAG) }, true)) === 2, "opened by filter");
    assert((await listBank(S1, { kind: "problem", q: String(TAG) }, 1)).total === 2, "listed when public");
    assert((await bankTopics(S1, "problem")).length > 0, "topics");

    const fresh = await getPublicProblem(S1, c1);
    assert(fresh.numeric && fresh.answerMd === null && fresh.hasAnswer, "answer closed at first");
    assert((await actOnProblem(S1, c1, { action: "check", answer: "0.4" })).correct === false, "wrong");
    await refused(() => actOnProblem(S1, c1, { action: "solved" }), "a checkable one isn't marked by hand", 400);
    await refused(() => actOnProblem(S1, c1, { action: "check", answer: "yarim" }), "not a number", 400);
    assert((await actOnProblem(S1, c1, { action: "check", answer: "0,5" })).correct, "right");
    const solved = await getPublicProblem(S1, c1);
    assert(solved.solved && solved.verified && solved.answerMd, "solved and open");
    assert((await practiceStats(S1)).points === 1, "one point");
    // Looking first earns nothing.
    await actOnProblem(S2, c1, { action: "reveal" });
    await actOnProblem(S2, c1, { action: "check", answer: "1/2" });
    assert((await practiceStats(S2)).points === 0 && (await practiceStats(S2)).problems === 1, "no points after looking");
    await actOnProblem(S1, c2, { action: "solved" });
    assert((await practiceStats(S1)).points === 1, "marked by hand: no points");

    assert((await answerQuestion(S1, open.code, { text: "4" })).isCorrect, "test answered");
    await refused(() => answerQuestion(S1, open.code, { text: "4" }), "one answer per question", 409);
    assert((await getPublicQuestion(S1, open.code)).solution?.answers.join() === "4", "key after the answer");
    assert((await getPublicQuestion(S2, open.code)).solution === null, "no key before it");
    const top = await practiceRanking(S1);
    assert(top.rows.find((r) => r.me)?.points === 2, "ranking counts both");

    // In a course as well: the answer stays with the mentor.
    const C = await createCourse(A, `Kurs ${TAG}`);
    const node = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", C, "b"), "s"), "p");
    await addSteps(A, node, null, [{ kind: "problem", problemId: p1.id }]);
    const inCourse = await getPublicProblem(S1, c1);
    assert(inCourse.answerMd === null && inCourse.inCourse && !inCourse.hasAnswer, "course problem: no answer");
    await refused(() => actOnProblem(S3, c1, { action: "reveal" }), "course problem: can't be opened", 403);

    await setPublic(A, "problem", [p1.id], false);
    await refused(() => getPublicProblem(S1, c1), "closed again", 404);

    // Link-only and practice tests.
    const L = await createExam(A, "test");
    await addExamQuestions(A, L, [q3.id]);
    await updateExam(A, L, { ...base, kind: "test", title: `Test ${TAG}`, audience: "link", durationMin: null, maxAttempts: null, review: "submit", passPercent: null });
    await setExamStatus(A, L, "published");
    assert(!(await listExams(S1)).some((e) => e.id === L), "link-only isn't listed");
    const l1 = await startExam(S1, L);
    assert((await getAttempt(S1, l1.attemptId)).secondsLeft === null, "no clock");
    await submitAttempt(S1, l1.attemptId);
    assert((await getAttempt(S1, l1.attemptId)).review, "review at once");
    assert((await startExam(S1, L)).attemptId !== l1.attemptId, "may repeat");
    assert((await listExams(S1)).some((e) => e.id === L && e.running), "mine once taken");
    await setExamStatus(A, L, "archived");
    await refused(() => getExam(S1, L), "archived is gone", 404);
    console.log("[5] public bank and practice tests");

    console.log("\nSmoke: PASSED");
  } finally {
    if (owners.length) {
      await db.execute(sql`DELETE FROM exam_attempts WHERE exam_id IN (SELECT id FROM exams WHERE owner_id IN (${sql.join(owners.map((o) => sql`${o}::uuid`), sql`, `)}))`);
      await db.execute(sql`DELETE FROM exams WHERE owner_id IN (${sql.join(owners.map((o) => sql`${o}::uuid`), sql`, `)})`);
      await db.execute(sql`DELETE FROM courses WHERE owner_id IN (${sql.join(owners.map((o) => sql`${o}::uuid`), sql`, `)})`);
      await db.delete(problems).where(inArray(problems.createdBy, owners));
      await db.delete(testQuestions).where(inArray(testQuestions.ownerId, owners));
      if (tgIds.length) await db.delete(students).where(inArray(students.telegramId, tgIds));
      await db.execute(sql`DELETE FROM audit_log WHERE actor_id IN (${sql.join(owners.map((o) => sql`${o}::uuid`), sql`, `)})`);
      for (const t of ["topics", "sources", "age_categories"]) {
        await db.execute(sql`DELETE FROM ${sql.identifier(t)} WHERE owner_id IN (${sql.join(owners.map((o) => sql`${o}::uuid`), sql`, `)})`);
      }
      await db.delete(users).where(inArray(users.id, owners));
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\nSmoke: FAILED");
    console.error(e);
    process.exit(1);
  });
