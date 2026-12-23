// Mentor ("ustoz") checking, end to end against a real DB with a fake bot
// token and a stubbed Bot API (no Telegram):
//   - naming the mentor by a one-time link: view, accept, single use,
//     own link, expiry, replacement, removal by student / mentor / admin
//   - only the mentor sees answers and solutions; strangers get 404
//   - "Yechdim" → waiting; grade / return: validation, re-grade, audit,
//     bot messages, the step's completion
//   - tests can't be graded by hand
//   - gradebook + student card on the admin panel
//   - crons: due reminders once per due date; mentor digest
// Throwaway rows are deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/grading-smoke.ts

import "../src/db/load-env";

import { createHmac } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import {
  ageCategories,
  auditLog,
  courseEnrollments,
  courses,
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
import { createSolutionTx } from "../src/lib/problems/solutions";
import { addNode, addSteps, createCourse, enrollStudents, updateCourse, updateStep } from "../src/lib/courses/mutations";
import { addStudent, markBotStarted } from "../src/lib/students/mutations";
import { createAgeCategory, createSource, createTopic } from "../src/lib/taxonomy/mutations";
import { getGradebook, getStudentCard } from "../src/lib/courses/grading";
import { removeMentor } from "../src/lib/courses/mentor";
import { sendDueReminders, sendMentorDigests } from "../src/lib/courses/notifications";
import { createTestTx } from "../src/lib/tests/mutations";
import { GET as courseRoute } from "../src/app/api/tg/student/courses/[id]/route";
import { POST as linkRoute } from "../src/app/api/tg/student/courses/[id]/mentor/route";
import { GET as stepRoute } from "../src/app/api/tg/student/steps/[id]/route";
import { POST as doneRoute } from "../src/app/api/tg/student/steps/[id]/done/route";
import { GET as menteesRoute } from "../src/app/api/tg/mentor/route";
import { GET as viewLink, POST as acceptLink } from "../src/app/api/tg/mentor/link/[token]/route";
import { GET as menteeRoute, DELETE as leaveRoute } from "../src/app/api/tg/mentor/[student]/[course]/route";
import { GET as menteeStepRoute, POST as gradeRoute } from "../src/app/api/tg/mentor/[student]/[course]/[step]/route";

const TOKEN = "123456:FAKE-grading-smoke-token";
process.env.TELEGRAM_BOT_TOKEN = TOKEN;
process.env.TELEGRAM_BOT_USERNAME = "smoke_bot";

// Background tasks (notify → waitUntil) are collected so the smoke can await them.
const pendingTasks: Promise<unknown>[] = [];
const flush = async () => {
  while (pendingTasks.length) await Promise.all(pendingTasks.splice(0));
};
(globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] = {
  cf: undefined,
  ctx: { waitUntil: (p: Promise<unknown>) => pendingTasks.push(p) },
  env: {},
};

// Stubbed Bot API: every sendMessage is recorded and "delivered".
const sent: Array<{ chat_id: number; text: string }> = [];
globalThis.fetch = (async (_url: string, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
}) as typeof fetch;
const to = (chatId: number) => sent.filter((m) => m.chat_id === chatId).map((m) => m.text);

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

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

/** Call a route handler as Telegram user `tgId`. */
async function call<P extends Record<string, string>>(
  handler: (req: Request, ctx: { params: Promise<P> }) => Promise<Response>,
  tgId: number,
  params: P,
  json?: unknown
) {
  const headers = new Headers({ authorization: `tma ${initData(tgId)}` });
  if (json !== undefined) headers.set("content-type", "application/json");
  const res = await handler(
    new Request("http://local.test/api/x", {
      method: json !== undefined ? "POST" : "GET",
      headers,
      body: json !== undefined ? JSON.stringify(json) : undefined,
    }),
    { params: Promise.resolve(params) }
  );
  await flush();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- smoke reads loose JSON
  return { status: res.status, body: (await res.json()) as any };
}

const TAG = Date.now();
const tg = (n: number) => 7_200_000_000_000 + (TAG % 1_000_000_000) * 100 + n;

async function makeTeacher(n: number) {
  const [u] = await db
    .insert(users)
    .values({
      email: `grading-smoke-${n}-${TAG}@local.test`,
      passwordHash: "!unusable",
      fullName: `Grading smoke ${n}`,
      telegramId: tg(n),
    })
    .returning({ id: users.id });
  return u!.id;
}

const tokenOf = (url: string) => /startapp=m_([A-Za-z0-9_-]{22})$/.exec(url)?.[1] ?? "";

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
    const p1 = (await createProblemTx({ bodyMd: "Birinchi masala", sourceId, ...tax }, A)).id;
    const p2 = (await createProblemTx({ bodyMd: "Ikkinchi masala", sourceId, ...tax }, A)).id;
    await db.update(problems).set({ answerMd: "JAVOB-42" }).where(eq(problems.id, p1));
    await createSolutionTx(p1, "Yechim: $x = 2$", A);
    const test = await createTestTx(
      { kind: "closed", bodyMd: "2+2?", options: [{ bodyMd: "4", isCorrect: true }, { bodyMd: "5", isCorrect: false }] },
      A
    );
    const C = await createCourse(A, "Tekshirish kursi");
    const point = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", C, "1-bob"), "Stage"), "Nuqta");
    const [, sP1, sP2, sT] = await addSteps(A, point, null, [
      { kind: "text", bodyMd: "Kirish" },
      { kind: "problem", problemId: p1 },
      { kind: "problem", problemId: p2 },
      { kind: "test", testQuestionId: test.id },
    ]);
    await updateStep(A, sP1!, { maxPoints: 5, dueAt: null });
    await updateStep(A, sP2!, { maxPoints: 3, dueAt: null });
    await updateCourse(A, C, { status: "published", sequentialUnlock: false, maxAttempts: null });

    const [s1, s2, m1, m2, x] = [tg(11), tg(12), tg(21), tg(22), tg(31)];
    tgIds.push(s1, s2, m1, m2, x);
    const S1 = await addStudent(A, { telegramId: s1, fullName: "Ali" });
    const S2 = await addStudent(A, { telegramId: s2, fullName: "Vali" });
    await enrollStudents(A, C, [S1, S2]);
    await flush();
    const at = { student: S1, course: C };
    const newLink = async (tgId: number) => {
      const r = await call(linkRoute, tgId, { id: C }, { action: "link" });
      assert(r.status === 200, `link ${JSON.stringify(r)}`);
      return tokenOf(r.body.url);
    };

    // ---- [1] naming the mentor --------------------------------------------------
    assert((await call(linkRoute, x, { id: C }, { action: "link" })).status === 404, "not enrolled → no link");
    const token = await newLink(s1);
    assert(token.length === 22 && (await newLink(s1)) === token, "an unused link is given again");
    const v = await call(viewLink, m1, { token });
    assert(v.status === 200 && v.body.studentName === "Ali" && v.body.own === false, "link shows who asks");
    assert((await call(viewLink, s1, { token })).body.own === true, "own link flagged");
    assert((await call(acceptLink, s1, { token }, {})).status === 409, "nobody mentors themselves");
    assert((await call(menteeRoute, m1, at)).status === 404, "nothing before accepting");
    sent.length = 0;
    const race = await Promise.all([call(acceptLink, m1, { token }, {}), call(acceptLink, m2, { token }, {})]);
    const statuses = race.map((r) => r.status);
    assert(statuses.filter((n) => n === 200).length === 1, `one link, one mentor (${statuses})`);
    const [M, other] = statuses[0] === 200 ? [m1, m2] : [m2, m1];
    assert(to(s1).some((t) => /ustozingiz bo'ldi/.test(t)), "student told");
    assert(to(tg(1)).some((t) => /Ustoz belgilandi: Ali/.test(t)), "admin told who sees the answers");
    assert((await call(acceptLink, other, { token }, {})).status === 404, "the link is used up");
    const [setAudit] = await db.select().from(auditLog).where(and(eq(auditLog.targetId, S1), eq(auditLog.action, "mentor.set")));
    assert((setAudit?.details as { mentorTelegramId?: number })?.mentorTelegramId === M, "audited with the mentor's Telegram ID");
    assert((await call(courseRoute, s1, { id: C })).body.course?.mentorName !== null, "student sees the mentor");
    console.log("[1] mentor link: one-time, race-safe, not oneself, announced and audited");

    // ---- [2] who sees the answers ------------------------------------------------
    const seen = await call(menteeStepRoute, M, { ...at, step: sP1! });
    assert(seen.status === 200 && seen.body.answerMd === "JAVOB-42" && /x = 2/.test(seen.body.solutions[0]), "mentor sees answer + solution");
    for (const [who, id] of [["student", s1], ["classmate", s2], ["other", other], ["stranger", x]] as const) {
      assert((await call(menteeStepRoute, id, { ...at, step: sP1! })).status === 404, `${who} → 404`);
      assert((await call(gradeRoute, id, { ...at, step: sP1! }, { action: "grade", score: 5 })).status === 404, `${who} can't grade`);
    }
    assert((await call(menteeStepRoute, M, { student: S2, course: C, step: sP1! })).status === 404, "not this mentor's student → 404");
    assert(!JSON.stringify((await call(stepRoute, s1, { id: sP1! })).body).includes("JAVOB"), "student never gets the answer");
    const tv = await call(menteeStepRoute, M, { ...at, step: sT! });
    assert(tv.body.test.options.some((o: { isCorrect: boolean }) => o.isCorrect), "tests show the key to the mentor");
    console.log("[2] answers: the mentor only");

    // ---- [3] Yechdim → grade / return ------------------------------------------------
    await call(doneRoute, s1, { id: sP1! }, { done: true });
    const list = (await call(menteesRoute as never, M, {})).body.mentees;
    assert(list.length === 1 && list[0].waiting === 1 && list[0].studentName === "Ali", "one solved problem waits");
    const grade = (json: unknown, step = sP1!) => call(gradeRoute, M, { ...at, step }, json);
    const bad: [unknown, RegExp][] = [
      [{ action: "nuke" }, /amal/],
      [{ action: "grade", score: 6 }, /0 dan 5/],
      [{ action: "grade", score: -1 }, /0 dan 5/],
      [{ action: "grade", score: "abc" }, /0 dan 5/],
      [{ action: "grade" }, /0 dan 5/],
      [{ action: "return", comment: "  " }, /sabab/],
      [{ action: "grade", score: 1, comment: "x".repeat(2001) }, /2000/],
    ];
    for (const [json, re] of bad) {
      const r = await grade(json);
      assert(r.status === 400 && re.test(r.body.error), `refused ${JSON.stringify(json).slice(0, 60)} (${JSON.stringify(r.body)})`);
    }
    assert((await grade({ action: "grade", score: 1 }, sT!)).status === 400, "tests are graded automatically");
    const subs = () => db.select().from(submissions).where(eq(submissions.studentId, S1));
    assert((await subs()).length === 0, "refusals write nothing");
    sent.length = 0;
    const g = await grade({ action: "grade", score: "4,5", comment: " Yaxshi " });
    assert(g.status === 200 && g.body.score === 4.5, "4,5 → 4.5");
    assert(to(s1).some((t) => /4\.5 \/ 5 ball/.test(t) && /Yaxshi/.test(t)), "student told the grade");
    await grade({ action: "grade", score: 5 });
    const [row] = await subs();
    assert((await subs()).length === 1 && row!.score === 5 && row!.gradedBy === null && row!.gradedByMentorId, "re-graded in place, by the mentor");
    const audits = await db.select().from(auditLog).where(eq(auditLog.targetId, row!.id)).orderBy(auditLog.createdAt);
    const d = audits[1]!.details as { from: { score: number }; to: { score: number } };
    assert(audits.length === 2 && d.from.score === 4.5 && d.to.score === 5, "audit keeps from → to");
    let view = (await call(stepRoute, s1, { id: sP1! })).body;
    assert(view.check.status === "graded" && view.check.score === 5, "student sees the score");
    // Return: the step reopens; Yechdim again puts it back in the queue.
    await grade({ action: "return", comment: "Isbot yo'q" });
    view = (await call(stepRoute, s1, { id: sP1! })).body;
    assert(view.check.status === "returned" && view.check.done === false && view.check.comment === "Isbot yo'q", "returned with the reason, step reopened");
    await call(doneRoute, s1, { id: sP1! }, { done: true });
    assert((await call(menteesRoute as never, M, {})).body.mentees[0].waiting === 1, "waits again");
    await grade({ action: "grade", score: 5 });
    // The mentor may grade without waiting for "Yechdim".
    await grade({ action: "grade", score: 2 }, sP2!);
    const mc = (await call(menteeRoute, M, at)).body;
    assert(mc.score === 7 && mc.progress.completed === 2 && mc.steps.length === 3, `mentee course ${mc.score} ${mc.progress.completed}`);
    console.log("[3] Yechdim → waiting → grade / return, validation, audit, messages");

    // ---- [4] gradebook + student card -------------------------------------------------
    await updateStep(A, sP2!, { maxPoints: 3, dueAt: new Date(Date.now() - 1000) });
    const book = await getGradebook(A, C);
    const ali = book!.rows.find((r) => r.studentId === S1)!;
    const vali = book!.rows.find((r) => r.studentId === S2)!;
    assert(book!.steps.length === 3 && ali.total === 7, `Ali 5 + 2 (${ali.total})`);
    assert(vali.total === 0 && vali.cells[1]!.late === true && !vali.cells[1]!.done, "Vali: past due and not done → late");
    await call(doneRoute, s2, { id: sP1! }, { done: true });
    const vali2 = (await getGradebook(A, C))!.rows.find((r) => r.studentId === S2)!;
    assert(vali2.cells[0]!.done && vali2.cells[0]!.score === null, "Vali: done, not graded");
    assert((await getGradebook(B, C)) === null, "other owner → null");
    const card = await getStudentCard(A, S1);
    assert(card?.courses[0]?.row.total === 7 && (await getStudentCard(B, S1)) === null, "student card, owner only");
    console.log("[4] gradebook and student card");

    // ---- [5] crons -----------------------------------------------------------------------
    await updateStep(A, sP2!, { maxPoints: 3, dueAt: new Date(Date.now() + 12 * 3_600_000) });
    // Only accounts the bot may write to are reminded.
    await markBotStarted(s2);
    await markBotStarted(M);
    sent.length = 0;
    await sendDueReminders();
    assert(to(s2).filter((t) => /Eslatma/.test(t)).length === 1 && to(s1).length === 0, `only the one who hasn't done it (${JSON.stringify([to(s1), to(s2)])})`);
    sent.length = 0;
    await sendDueReminders();
    assert(to(s2).length === 0, "second run: no repeat");
    await grade({ action: "return", comment: "Qayta" });
    await call(doneRoute, s1, { id: sP1! }, { done: true });
    sent.length = 0;
    await sendMentorDigests();
    assert(to(M).length === 1 && /1 ta o'quvchingiz/.test(to(M)[0]!), `digest (${to(M)[0]})`);
    assert(to(other).length === 0, "not a mentor → no digest");
    console.log("[5] crons: due reminder once; mentor digest");

    // ---- [6] ending it ----------------------------------------------------------------------
    // The student names another teacher: the old one loses access at once.
    await call(acceptLink, other, { token: await newLink(s1) }, {});
    assert((await call(menteeRoute, M, at)).status === 404 && (await call(menteeRoute, other, at)).status === 200, "replaced");
    assert((await call(leaveRoute, M, at)).status === 404, "a former mentor can't remove the new one");
    assert((await call(leaveRoute, other, at)).status === 200 && (await call(menteeRoute, other, at)).status === 404, "mentor leaves");
    await call(acceptLink, M, { token: await newLink(s1) }, {});
    assert((await removeMentor(S1, C, { ownerId: B }).then(() => true, () => false)) === false, "another owner can't remove");
    await removeMentor(S1, C, { ownerId: A });
    assert((await call(menteeStepRoute, M, { ...at, step: sP1! })).status === 404, "removed by the admin");
    await call(acceptLink, M, { token: await newLink(s1) }, {});
    assert((await call(linkRoute, s1, { id: C }, { action: "remove" })).status === 200, "removed by the student");
    assert((await call(menteeRoute, M, at)).status === 404, "access gone");
    const old = await newLink(s1);
    await db.update(courseEnrollments).set({ mentorTokenExpiresAt: new Date(Date.now() - 1000) }).where(eq(courseEnrollments.studentId, S1));
    assert((await call(viewLink, M, { token: old })).status === 404, "expired link");
    assert((await newLink(s1)) !== old, "a new link after expiry");
    console.log("[6] replaced / left / removed by admin / by student / expired link");
  } finally {
    if (tgIds.length) {
      const subIds = (
        await db
          .select({ id: submissions.id })
          .from(submissions)
          .innerJoin(students, eq(students.id, submissions.studentId))
          .where(inArray(students.telegramId, tgIds))
      ).map((r) => r.id);
      const sids = (await db.select({ id: students.id }).from(students).where(inArray(students.telegramId, tgIds))).map((r) => r.id);
      if (sids.length) await db.delete(auditLog).where(inArray(auditLog.targetId, sids));
      await db.delete(rateLimits).where(inArray(rateLimits.key, tgIds.map((t) => `api:tg${t}`)));
      if (subIds.length) await db.delete(auditLog).where(and(inArray(auditLog.targetId, subIds), eq(auditLog.targetType, "submission")));
      await db.delete(students).where(inArray(students.telegramId, tgIds)); // cascades submissions, reminders
    }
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
  console.log("\nGrading smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Grading smoke FAILED:", e);
  process.exit(1);
});
