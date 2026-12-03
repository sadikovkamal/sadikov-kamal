// Phase 7 grading, end to end against a real DB with a fake bot token
// and a stubbed Bot API (no Telegram):
//   - grading queue: owner only, pending first, filters, status=all
//   - grading view: problem, solutions, photos, attempts, late; foreign → null
//   - grade / return: validation, re-grade, audit_log in the same tx,
//     student notified; returned → the student can resubmit
//   - teacher Mini App routes (/api/tg/teacher/submissions*): auth, queue,
//     view + nextId, POST grade
//   - "yangi yechim keldi" per submission vs the daily digest opt-in
//   - gradebook + student card: cells, total, late, progress
//   - crons: due reminders once per student × step × due date; teacher digest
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
  courses,
  problems,
  sources,
  students,
  submissions,
  topics,
  users,
} from "../src/db/schema";
import { createProblemTx } from "../src/lib/problems/mutations";
import { createSolutionTx } from "../src/lib/problems/solutions";
import { addNode, addSteps, createCourse, enrollStudents, updateCourse, updateStep } from "../src/lib/courses/mutations";
import { addStudent } from "../src/lib/students/mutations";
import { createAgeCategory, createSource, createTopic } from "../src/lib/taxonomy/mutations";
import {
  GradingError,
  getGradebook,
  getStudentCard,
  getSubmissionForGrading,
  gradeSubmission,
  listQueue,
  nextPendingId,
  parseQueueFilters,
} from "../src/lib/courses/grading";
import { sendDueReminders, sendTeacherDigests, setNotifyDigest } from "../src/lib/courses/notifications";
import { GET as stepRoute } from "../src/app/api/tg/student/steps/[id]/route";
import { POST as submitRoute } from "../src/app/api/tg/student/steps/[id]/submit/route";
import { GET as queueRoute } from "../src/app/api/tg/teacher/submissions/route";
import { GET as oneRoute, POST as gradeRoute } from "../src/app/api/tg/teacher/submissions/[id]/route";

const TOKEN = "123456:FAKE-grading-smoke-token";
process.env.TELEGRAM_BOT_TOKEN = TOKEN;

// Background tasks (notify → waitUntil) are collected so the smoke can await them.
const pendingTasks: Promise<unknown>[] = [];
const flush = async () => {
  while (pendingTasks.length) await Promise.all(pendingTasks.splice(0));
};
// In-memory SUBMISSIONS bucket, exposed the way the Worker does.
const bucket = new Map<string, Uint8Array>();
(globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] = {
  cf: undefined,
  ctx: { waitUntil: (p: Promise<unknown>) => pendingTasks.push(p) },
  env: {
    SUBMISSIONS: {
      async put(key: string, value: Uint8Array) {
        bucket.set(key, value);
      },
      async get(key: string) {
        const v = bucket.get(key);
        return v ? { body: new Response(v as BlobPart).body } : null;
      },
      async delete(keys: string | string[]) {
        for (const k of [keys].flat()) bucket.delete(k);
      },
    },
  },
};

// Stubbed Bot API: every sendMessage is recorded and "delivered".
const sent: Array<{ chat_id: number; text: string }> = [];
globalThis.fetch = (async (_url: string, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
}) as typeof fetch;
const to = (chatId: number) => sent.filter((m) => m.chat_id === chatId).map((m) => m.text);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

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

type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

async function call(
  handler: Handler,
  tgId: number,
  id = "",
  init: { json?: unknown; body?: BodyInit; query?: string } = {}
) {
  const headers = new Headers({ authorization: `tma ${initData(tgId)}` });
  if (init.json !== undefined) headers.set("content-type", "application/json");
  const res = await handler(
    new Request(`http://local.test/api/x/${id}${init.query ? `?${init.query}` : ""}`, {
      method: init.json !== undefined || init.body ? "POST" : "GET",
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    }),
    { params: Promise.resolve({ id }) }
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- smoke reads loose JSON
  return { status: res.status, body: (await res.json()) as any };
}

async function refused(p: Promise<unknown>, status: number, re: RegExp) {
  try {
    await p;
  } catch (e) {
    return e instanceof GradingError && e.status === status && re.test(e.message);
  }
  return false;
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
      isTeacher: true,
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
    const p1 = (await createProblemTx({ bodyMd: "Birinchi masala", sourceId, ...tax }, A)).id;
    const p2 = (await createProblemTx({ bodyMd: "Ikkinchi masala", sourceId, ...tax }, A)).id;
    await createSolutionTx(p1, "Yechim: $x = 2$", A);

    // Course C: text + two problems; B's course E with one problem of its own.
    const C = await createCourse(A, "Baholash kursi");
    const point = await addNode(A, "point", await addNode(A, "stage", await addNode(A, "chapter", C, "1-bob"), "Stage"), "Nuqta");
    const [, sP1, sP2] = await addSteps(A, point, null, [
      { kind: "text", bodyMd: "Kirish" },
      { kind: "problem", problemId: p1 },
      { kind: "problem", problemId: p2 },
    ]);
    await updateStep(A, sP1!, { maxPoints: 5, dueAt: null });
    await updateStep(A, sP2!, { maxPoints: 3, dueAt: null });
    await updateCourse(A, C, { status: "published", sequentialUnlock: false, maxAttempts: null });
    const taxB = {
      topicIds: [await createTopic({ name: "TB", parentId: null, description: null }, B)],
      ageCategoryIds: [await createAgeCategory({ name: "AB", description: null }, B)],
    };
    const sourceB = await createSource({ name: "SB", parentId: null, logoStorageKey: null, description: null }, B);
    const pB = (await createProblemTx({ bodyMd: "B masalasi", sourceId: sourceB, ...taxB }, B)).id;
    const E = await createCourse(B, "B kursi");
    const [sE] = await addSteps(B, await addNode(B, "point", await addNode(B, "stage", await addNode(B, "chapter", E, "b"), "s"), "p"), null, [
      { kind: "problem", problemId: pB },
    ]);
    await updateCourse(B, E, { status: "published", sequentialUnlock: false });

    const s1 = tg(11), s2 = tg(12), s3 = tg(13);
    tgIds.push(s1, s2, s3);
    const S1 = await addStudent(A, { telegramId: s1, fullName: "Ali" });
    const S2 = await addStudent(A, { telegramId: s2, fullName: "Vali" });
    const S3 = await addStudent(B, { telegramId: s3, fullName: "Bek" });
    await enrollStudents(A, C, [S1, S2]);
    await enrollStudents(B, E, [S3]);
    await flush();

    const form = () => {
      const f = new FormData();
      f.append("images", new Blob([PNG as BlobPart]), "x.png");
      return f;
    };
    const submit = async (tgId: number, stepId: string) => {
      const r = await call(submitRoute, tgId, stepId, { body: form() });
      await flush();
      return r;
    };

    // ---- [1] new submission → teacher message (unless digest) ---------------
    sent.length = 0;
    const a1 = await submit(s1, sP1!);
    assert(a1.status === 200 && a1.body.submissionId, "S1 submits P1");
    assert(to(tg(1)).some((t) => /Yangi yechim keldi: Ali/.test(t) && t.includes("Baholash kursi")), "teacher told about the new solution");
    await setNotifyDigest(A, true);
    sent.length = 0;
    const b1 = await submit(s2, sP1!);
    assert(b1.status === 200, "S2 submits P1");
    assert(to(tg(1)).length === 0, "digest on → no per-submission message");
    await new Promise((r) => setTimeout(r, 20));
    const a2 = await submit(s1, sP2!);
    assert(a2.status === 200, "S1 submits P2");
    assert((await submit(s3, sE!)).status === 200, "S3 submits to B's course");
    console.log("[1] 'yangi yechim keldi' per submission; digest opt-in silences it");

    // ---- [2] queue ----------------------------------------------------------------
    const pending = parseQueueFilters(() => null);
    const q = await listQueue(A, pending);
    assert(q.length === 3, `A sees 3 waiting (${q.length})`);
    assert(q.map((r) => r.id).join() === [a1, b1, a2].map((r) => r.body.submissionId).join(), "oldest waiting first");
    assert(q.every((r) => r.courseId === C && r.status === "submitted"), "only A's course, only waiting");
    assert(q.find((r) => r.studentId === S1)?.studentName === "Ali", "teacher's name for the student");
    assert((await listQueue(B, pending)).length === 1, "B sees only its own");
    assert((await listQueue(A, parseQueueFilters((k) => ({ step: sP2!, course: C } as Record<string, string>)[k]))).length === 1, "step filter");
    assert((await listQueue(A, parseQueueFilters((k) => (k === "student" ? S2 : null)))).length === 1, "student filter");
    assert((await listQueue(A, parseQueueFilters((k) => (k === "course" ? "' OR 1=1 --" : null)))).length === 3, "garbage id dropped");
    assert((await nextPendingId(A, pending, a1.body.submissionId)) === b1.body.submissionId, "next waiting after the first");
    console.log("[2] queue: owner only, oldest first, filters, next");

    // ---- [3] grading view ----------------------------------------------------------
    const v = await getSubmissionForGrading(A, a1.body.submissionId);
    assert(v && v.problemBodyMd === "Birinchi masala" && v.maxPoints === 5, "problem + max points");
    assert(v.solutions.length === 1 && /x = 2/.test(v.solutions[0]!), "teacher sees the solution");
    assert(v.images.length === 1 && v.attempts.length === 1 && v.late === false, "photo, one attempt, not late");
    assert((await getSubmissionForGrading(B, a1.body.submissionId)) === null, "other teacher → null");
    assert((await getSubmissionForGrading(A, "nope")) === null, "garbage id → null");
    console.log("[3] grading view: problem, solution, photos, attempts; foreign → null");

    // ---- [4] grade / return: validation, audit, notify -------------------------------
    const id1 = a1.body.submissionId as string;
    assert(await refused(gradeSubmission(A, id1, { action: "nuke" }), 400, /amal/), "bad action");
    assert(await refused(gradeSubmission(A, id1, { action: "grade", score: 6 }), 400, /0 dan 5/), "score > max");
    assert(await refused(gradeSubmission(A, id1, { action: "grade", score: -1 }), 400, /0 dan 5/), "score < 0");
    assert(await refused(gradeSubmission(A, id1, { action: "grade", score: "abc" }), 400, /0 dan 5/), "non-number score");
    assert(await refused(gradeSubmission(A, id1, { action: "grade" }), 400, /0 dan 5/), "missing score");
    assert(await refused(gradeSubmission(A, id1, { action: "return", comment: "  " }), 400, /sabab/), "return needs a reason");
    assert(await refused(gradeSubmission(A, id1, { action: "grade", score: 1, comment: "x".repeat(2001) }), 400, /2000/), "comment cap");
    assert(await refused(gradeSubmission(B, id1, { action: "grade", score: 1 }), 404, /Topilmadi/), "other teacher → 404");
    assert(await refused(gradeSubmission(A, "nope", { action: "grade", score: 1 }), 404, /Topilmadi/), "garbage id → 404");
    let audits = await db.select().from(auditLog).where(eq(auditLog.targetId, id1));
    assert(audits.length === 0, "refusals write no audit");

    sent.length = 0;
    const g = await gradeSubmission(A, id1, { action: "grade", score: "4,5", comment: " Yaxshi " });
    await flush();
    assert(g.status === "graded" && g.score === 4.5, "graded 4,5 → 4.5");
    const [row] = await db.select().from(submissions).where(eq(submissions.id, id1));
    assert(row?.status === "graded" && row.score === 4.5 && row.comment === "Yaxshi" && row.gradedBy === A && row.gradedAt, "row updated");
    assert(to(s1).some((t) => /baholandi: 4\.5 \/ 5 ball/.test(t) && /izohi: Yaxshi/.test(t)), "student told the grade");
    await gradeSubmission(A, id1, { action: "grade", score: 5 });
    audits = await db.select().from(auditLog).where(eq(auditLog.targetId, id1)).orderBy(auditLog.createdAt);
    assert(audits.length === 2 && audits.every((x) => x.actorId === A && x.action === "submission.grade"), "re-grade allowed, both audited");
    const d = audits[1]!.details as { from: { score: number }; to: { score: number } };
    assert(d.from.score === 4.5 && d.to.score === 5, "audit keeps from → to");

    // Return S2's attempt: the student may hand in again.
    const id2 = b1.body.submissionId as string;
    sent.length = 0;
    await gradeSubmission(A, id2, { action: "return", comment: "Rasm xira" });
    await flush();
    assert(to(s2).some((t) => /qaytarildi/.test(t) && /Rasm xira/.test(t)), "student told it was returned");
    const [ret] = await db.select().from(submissions).where(eq(submissions.id, id2));
    assert(ret?.status === "returned" && ret.score === null, "returned, no score");
    const step2 = (await call(stepRoute, s2, sP1!)).body;
    assert(step2.attempts.canSubmit, "returned → can submit again");
    const b2 = await submit(s2, sP1!);
    assert(b2.status === 200, "S2 resubmits");
    assert((await getSubmissionForGrading(A, b2.body.submissionId))!.attempts.length === 2, "two attempts listed");
    console.log("[4] grade/return: validation, re-grade, audit from→to, notify, resubmit after return");

    // ---- [5] teacher Mini App routes ---------------------------------------------------
    assert((await call(queueRoute, s1)).status === 403, "student → 403 on teacher routes");
    assert((await call(queueRoute, tg(99))).status === 403, "unknown Telegram user → 403");
    const tq = await call(queueRoute, tg(1));
    assert(tq.status === 200 && tq.body.queue.length === 2, `route queue has 2 waiting (${tq.body.queue?.length})`);
    assert(tq.body.courses.some((c: { id: string }) => c.id === C) && tq.body.students.length === 2, "filter options + group");
    const all = await call(queueRoute, tg(1), "", { query: "status=all" });
    assert(all.body.queue.length === 4 && all.body.queue[0].status === "submitted", "status=all: history after waiting");
    const one = await call(oneRoute, tg(1), a2.body.submissionId);
    assert(one.status === 200 && one.body.submission.problemBodyMd === "Ikkinchi masala" && one.body.nextId === b2.body.submissionId, "view + next");
    assert((await call(oneRoute, tg(2), a2.body.submissionId)).status === 404, "other teacher's view → 404");
    const bad = await call(gradeRoute, tg(1), a2.body.submissionId, { json: { action: "grade", score: 9 } });
    assert(bad.status === 400 && /0 dan 3/.test(bad.body.error), "route refusal → 400 + message");
    assert((await call(gradeRoute, tg(2), a2.body.submissionId, { json: { action: "grade", score: 1 } })).status === 404, "other teacher can't grade");
    const ok = await call(gradeRoute, tg(1), a2.body.submissionId, { json: { action: "grade", score: 3 } });
    await flush();
    assert(ok.status === 200 && ok.body.status === "graded" && ok.body.score === 3, "graded through the Mini App");
    console.log("[5] teacher Mini App: auth, queue, status=all, view + next, grade");

    // ---- [6] gradebook + student card ------------------------------------------------------
    // Deadline just after Ali's P2 attempt and already past.
    const [a2Row] = await db.select({ at: submissions.createdAt }).from(submissions).where(eq(submissions.id, a2.body.submissionId));
    await updateStep(A, sP2!, { maxPoints: 3, dueAt: new Date(a2Row!.at.getTime() + 1) });
    await new Promise((r) => setTimeout(r, 5));
    const book = await getGradebook(A, C);
    assert(book && book.steps.length === 2 && book.maxTotal === 8 && book.totalSteps === 3, "2 graded steps of 3, max 8");
    const ali = book.rows.find((r) => r.studentId === S1)!;
    const vali = book.rows.find((r) => r.studentId === S2)!;
    assert(ali.total === 8 && ali.cells.every((c) => c.status === "graded"), "Ali: 5 + 3");
    assert(ali.cells[1]!.late === false, "handed in before the deadline → not late");
    assert(vali.cells[0]!.status === "submitted" && vali.cells[0]!.score === null, "Vali P1: resubmitted, waiting");
    assert(vali.cells[1]!.status === null && vali.cells[1]!.late === true, "Vali P2: nothing and past due → late");
    assert(vali.total === 0, "Vali total 0");
    assert((await getGradebook(B, C)) === null, "other teacher's gradebook → null");
    const card = await getStudentCard(A, S1);
    assert(card?.student.fullName === "Ali" && card.courses.length === 1 && card.courses[0]!.row.total === 8, "student card");
    assert((await getStudentCard(B, S1)) === null && (await getStudentCard(A, S3)) === null, "card: own group only");
    console.log("[6] gradebook: totals, latest status, late; student card owner-only");

    // ---- [7] crons ---------------------------------------------------------------------------
    // Due within 24 h: Vali hasn't handed in P2 → one reminder, once.
    await updateStep(A, sP2!, { maxPoints: 3, dueAt: new Date(Date.now() + 12 * 3_600_000) });
    sent.length = 0;
    await sendDueReminders();
    assert(to(s2).filter((t) => /Eslatma/.test(t) && /masalasi/.test(t)).length === 1, "Vali reminded");
    assert(to(s1).length === 0, "Ali handed in → no reminder");
    sent.length = 0;
    await sendDueReminders();
    assert(to(s2).length === 0, "second run: no repeat");
    await updateStep(A, sP2!, { maxPoints: 3, dueAt: new Date(Date.now() + 20 * 3_600_000) });
    await sendDueReminders();
    assert(to(s2).length === 1, "moved deadline → a new reminder");
    // Digest: A opted in after a1, so b1, a2 and b2 are fresh; only b2 still waits.
    sent.length = 0;
    await sendTeacherDigests();
    const digest = to(tg(1));
    assert(digest.length === 1 && /3 ta yangi yechim/.test(digest[0]!) && /Baholanmagan: 1 ta/.test(digest[0]!), `digest (${digest[0]})`);
    assert(to(tg(2)).length === 0, "B didn't opt in → no digest");
    sent.length = 0;
    await sendTeacherDigests();
    assert(to(tg(1)).length === 0, "nothing new → no second digest");
    console.log("[7] crons: due reminder once per due date; teacher digest");
  } finally {
    if (tgIds.length) {
      const subIds = (
        await db
          .select({ id: submissions.id })
          .from(submissions)
          .innerJoin(students, eq(students.id, submissions.studentId))
          .where(inArray(students.telegramId, tgIds))
      ).map((r) => r.id);
      if (subIds.length) await db.delete(auditLog).where(and(inArray(auditLog.targetId, subIds), eq(auditLog.targetType, "submission")));
      await db.delete(students).where(inArray(students.telegramId, tgIds)); // cascades submissions, reminders
    }
    if (teacherIds.length) {
      await db.delete(courses).where(inArray(courses.ownerId, teacherIds));
      await db.delete(problems).where(inArray(problems.createdBy, teacherIds));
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
