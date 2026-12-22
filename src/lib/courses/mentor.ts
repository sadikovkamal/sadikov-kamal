import "server-only";

import { randomBytes } from "crypto";
import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courseEnrollments,
  courses,
  problemSolutions,
  problems,
  stepProgress,
  students,
  submissions,
  teacherStudents,
  users,
} from "@/db/schema";
import { audit } from "@/lib/audit";
import { mentorLink } from "@/lib/sales/links";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { appButton, background, deliver, notify } from "@/lib/telegram/notify";
import { courseProgress, COUNTED_STEP } from "./progress-rule";
import { checkStatus, loadQuestion, lockStep, orderedSteps, stepResults } from "./student";

/**
 * The mentor ("ustoz") of a student in one course: a Telegram account the
 * student names by sending a one-time link. Only the mentor sees the
 * answers and solutions of problems, looks at the student's notebook and
 * gives the points. Every entry point re-checks the mentor's enrollment
 * row, so removing the mentor closes everything at once.
 */

/** Refusal: the HTTP status the route answers and a message for the user. */
export class MentorError extends Error {
  constructor(
    public status: 400 | 404 | 409 | 503,
    message: string
  ) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const md = (s: string) => resolveImageRefs(s, getR2PublicUrlOrEmpty());
const LINK_DAYS = 7;
const MAX_COMMENT = 2000;

const tgName = (s: { firstName: string | null; lastName: string | null; tgUsername: string | null }) =>
  [s.firstName, s.lastName].filter(Boolean).join(" ") || s.tgUsername || "Foydalanuvchi";

/** Active enrollments in open courses, with the student as the admin names them. */
function openEnrollments(tx: Pick<typeof db, "select"> = db) {
  return tx
    .select({
      courseId: courses.id,
      courseTitle: courses.title,
      ownerId: courses.ownerId,
      studentId: students.id,
      studentTelegramId: students.telegramId,
      studentName: sql<string>`coalesce(${teacherStudents.fullName}, nullif(concat_ws(' ', ${students.firstName}, ${students.lastName}), ''), 'O''quvchi')`,
      mentorId: courseEnrollments.mentorId,
      token: courseEnrollments.mentorToken,
      tokenExpiresAt: courseEnrollments.mentorTokenExpiresAt,
    })
    .from(courseEnrollments)
    .innerJoin(
      courses,
      and(eq(courses.id, courseEnrollments.courseId), eq(courses.status, "published"))
    )
    .innerJoin(users, and(eq(users.id, courses.ownerId), isNull(users.disabledAt)))
    .innerJoin(students, eq(students.id, courseEnrollments.studentId))
    .leftJoin(
      teacherStudents,
      and(
        eq(teacherStudents.teacherId, courses.ownerId),
        eq(teacherStudents.studentId, students.id)
      )
    )
    .$dynamic();
}

const active = isNull(courseEnrollments.removedAt);
const at = (studentId: string, courseId: string) =>
  and(eq(courseEnrollments.studentId, studentId), eq(courseEnrollments.courseId, courseId), active);

// ---- naming the mentor -------------------------------------------------------

/** The student's link for their teacher: single use, 7 days; an unused one is given again. */
export async function createMentorLink(studentId: string, courseId: string) {
  if (!UUID.test(courseId)) throw new MentorError(404, "Kurs topilmadi");
  if (!mentorLink("x")) throw new MentorError(503, "Havola yaratib bo'lmadi. Adminga yozing.");
  const [row] = await openEnrollments().where(at(studentId, courseId));
  if (!row) throw new MentorError(404, "Kurs topilmadi");
  const soon = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const keep = row.token && row.tokenExpiresAt && row.tokenExpiresAt > soon;
  const token = keep ? row.token! : randomBytes(16).toString("base64url");
  const expiresAt = keep
    ? row.tokenExpiresAt!
    : new Date(Date.now() + LINK_DAYS * 24 * 60 * 60 * 1000);
  if (!keep) {
    await db
      .update(courseEnrollments)
      .set({ mentorToken: token, mentorTokenExpiresAt: expiresAt })
      .where(at(studentId, courseId));
  }
  return {
    url: mentorLink(token)!,
    text: `Assalomu alaykum! "${row.courseTitle}" kursida masalalarimni tekshirib borasizmi?`,
    expiresAt,
  };
}

async function byToken(tx: Pick<typeof db, "select">, token: string) {
  const [row] = await openEnrollments(tx).where(
    and(
      eq(courseEnrollments.mentorToken, token),
      gt(courseEnrollments.mentorTokenExpiresAt, new Date()),
      active
    )
  );
  if (!row) throw new MentorError(404, "Havola eskirgan yoki ishlatilgan. O'quvchidan yangisini so'rang.");
  return row;
}

/** What the link asks for, before the teacher agrees. */
export async function viewMentorLink(viewerId: string, token: string) {
  const row = await byToken(db, token);
  return {
    courseTitle: row.courseTitle,
    studentName: row.studentName,
    own: row.studentId === viewerId,
  };
}

/** The opener becomes the mentor; the link is used up. */
export async function acceptMentorLink(viewerId: string, token: string) {
  const out = await db.transaction(async (tx) => {
    const row = await byToken(tx, token);
    if (row.studentId === viewerId) {
      throw new MentorError(409, "O'zingizga ustoz bo'la olmaysiz. Havolani ustozingizga yuboring.");
    }
    // The token in the condition: of two people opening one link, one wins.
    const [won] = await tx
      .update(courseEnrollments)
      .set({ mentorId: viewerId, mentorToken: null, mentorTokenExpiresAt: null })
      .where(and(eq(courseEnrollments.mentorToken, token), active))
      .returning({ studentId: courseEnrollments.studentId });
    if (!won) throw new MentorError(409, "Havola hozirgina ishlatildi");
    const [mentor] = await tx.select().from(students).where(eq(students.id, viewerId));
    await audit(tx, {
      actorId: null,
      action: "mentor.set",
      targetType: "student",
      targetId: row.studentId,
      details: {
        course: row.courseTitle,
        student: row.studentName,
        mentor: tgName(mentor!),
        mentorTelegramId: mentor!.telegramId,
      },
    });
    const [admin] = await tx
      .select({ telegramId: users.telegramId })
      .from(users)
      .where(eq(users.id, row.ownerId));
    return { row, name: tgName(mentor!), username: mentor!.tgUsername, admin: admin?.telegramId };
  });
  const { row, name, username, admin } = out;
  await background(
    (async () => {
      await deliver(
        row.studentTelegramId,
        `${name} "${row.courseTitle}" kursida ustozingiz bo'ldi. Endi masalalaringizni u tekshiradi.`,
        appButton("Kursni ochish", `/tg/c/${row.courseId}`)
      );
      // The mentor sees the answers: the admin should know who it is.
      if (admin) {
        await deliver(
          admin,
          `Ustoz belgilandi: ${row.studentName} — "${row.courseTitle}". Ustoz: ${name}` +
            `${username ? ` (@${username})` : ""}.`
        );
      }
    })()
  );
  return { studentId: row.studentId, courseId: row.courseId };
}

/**
 * End the mentorship: by the student, by the mentor (`mentorId`), or by
 * the admin (`ownerId`). An unused link dies too.
 */
export async function removeMentor(
  studentId: string,
  courseId: string,
  by: { mentorId?: string; ownerId?: string } = {}
): Promise<void> {
  if (!UUID.test(courseId) || !UUID.test(studentId)) throw new MentorError(404, "Topilmadi");
  const done = await db
    .update(courseEnrollments)
    .set({ mentorId: null, mentorToken: null, mentorTokenExpiresAt: null })
    .where(
      and(
        at(studentId, courseId),
        by.mentorId ? eq(courseEnrollments.mentorId, by.mentorId) : undefined,
        by.ownerId
          ? sql`EXISTS (SELECT 1 FROM ${courses} WHERE ${courses.id} = ${courseEnrollments.courseId} AND ${courses.ownerId} = ${by.ownerId})`
          : undefined
      )
    )
    .returning({ id: courseEnrollments.studentId });
  if (done.length === 0) throw new MentorError(404, "Topilmadi");
}

// ---- the mentor's side -------------------------------------------------------

/** Students (per course) this account mentors, with how many solved problems wait. */
export async function listMentees(mentorId: string) {
  return (await db.execute(sql`
    SELECT e.student_id AS "studentId", e.course_id AS "courseId", c.title AS "courseTitle",
      coalesce(ts.full_name, nullif(concat_ws(' ', stu.first_name, stu.last_name), ''), 'O''quvchi') AS "studentName",
      n.total, n.completed, n.waiting
    FROM course_enrollments e
    JOIN courses c ON c.id = e.course_id AND c.status = 'published'
    JOIN users u ON u.id = c.owner_id AND u.disabled_at IS NULL
    JOIN students stu ON stu.id = e.student_id
    LEFT JOIN teacher_students ts ON ts.teacher_id = c.owner_id AND ts.student_id = e.student_id
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE ${COUNTED_STEP})::int AS total,
        count(sp.completed_at) FILTER (WHERE ${COUNTED_STEP})::int AS completed,
        count(*) FILTER (
          WHERE s.kind = 'problem' AND sp.completed_at IS NOT NULL
            AND coalesce(last.status, '') <> 'graded')::int AS waiting
      FROM course_steps s
      JOIN course_points p ON p.id = s.point_id
      JOIN course_stages st ON st.id = p.stage_id
      JOIN course_chapters ch ON ch.id = st.chapter_id
      LEFT JOIN step_progress sp ON sp.step_id = s.id AND sp.student_id = e.student_id
      LEFT JOIN LATERAL (
        SELECT x.status FROM submissions x
        WHERE x.step_id = s.id AND x.student_id = e.student_id
        ORDER BY x.attempt_no DESC LIMIT 1) last ON true
      WHERE ch.course_id = c.id AND s.hidden_at IS NULL
    ) n
    WHERE e.mentor_id = ${mentorId} AND e.removed_at IS NULL
    ORDER BY n.waiting > 0 DESC, 4, c.title, e.course_id
  `)) as unknown as Array<{
    studentId: string;
    courseId: string;
    courseTitle: string;
    studentName: string;
    total: number;
    completed: number;
    waiting: number;
  }>;
}

async function menteeEnrollment(mentorId: string, studentId: string, courseId: string) {
  const [row] =
    UUID.test(studentId) && UUID.test(courseId)
      ? await openEnrollments().where(
          and(at(studentId, courseId), eq(courseEnrollments.mentorId, mentorId))
        )
      : [];
  if (!row) throw new MentorError(404, "Topilmadi");
  return row;
}

/** Test and problem steps in course order with the student's results. */
async function menteeSteps(studentId: string, courseId: string) {
  const [all, results] = await Promise.all([
    orderedSteps(studentId, { id: courseId, sequentialUnlock: false }),
    stepResults(studentId, courseId),
  ]);
  const steps = all.flatMap((s) => {
    if (s.kind !== "test" && s.kind !== "problem") return [];
    const r = results.get(s.id);
    const status = checkStatus(r?.status);
    return [
      {
        id: s.id,
        kind: s.kind,
        chapterTitle: s.chapterTitle,
        pointTitle: s.pointTitle,
        maxPoints: s.maxPoints,
        problemId: s.problemId,
        testQuestionId: s.testQuestionId,
        done: s.completed,
        status,
        score: status === "graded" ? (r?.score ?? null) : null,
        isCorrect: r?.isCorrect ?? null,
        /** Marked solved, the mentor hasn't checked it yet. */
        waiting: s.kind === "problem" && s.completed && status !== "graded",
      },
    ];
  });
  return { steps, progress: courseProgress(all) };
}

export async function getMenteeCourse(mentorId: string, studentId: string, courseId: string) {
  const e = await menteeEnrollment(mentorId, studentId, courseId);
  const { steps, progress } = await menteeSteps(e.studentId, e.courseId);
  return {
    student: { id: e.studentId, name: e.studentName },
    course: { id: e.courseId, title: e.courseTitle },
    progress,
    score: steps.reduce((n, s) => n + (s.score ?? 0), 0),
    maxScore: steps.reduce((n, s) => n + (s.maxPoints ?? 0), 0),
    steps,
  };
}

/** One step with everything the mentor needs to check it: answer, solutions, attempts. */
export async function getMenteeStep(
  mentorId: string,
  studentId: string,
  courseId: string,
  stepId: string
) {
  const e = await menteeEnrollment(mentorId, studentId, courseId);
  const { steps } = await menteeSteps(e.studentId, e.courseId);
  const index = steps.findIndex((s) => s.id === stepId);
  const step = steps[index];
  if (!step) throw new MentorError(404, "Topilmadi");
  const [last] = await db
    .select({
      comment: submissions.comment,
      optionId: submissions.optionId,
      answerText: submissions.answerText,
      attemptNo: submissions.attemptNo,
    })
    .from(submissions)
    .where(and(eq(submissions.stepId, step.id), eq(submissions.studentId, e.studentId)))
    .orderBy(desc(submissions.attemptNo))
    .limit(1);
  // "Keyingisi": the next solved, unchecked problem — after this one, else from the top.
  const next =
    steps.slice(index + 1).find((s) => s.waiting) ?? steps.slice(0, index).find((s) => s.waiting);
  const { problemId, testQuestionId, ...shown } = step;
  const base = {
    student: { id: e.studentId, name: e.studentName },
    course: { id: e.courseId, title: e.courseTitle },
    step: { ...shown, comment: step.status ? (last?.comment ?? null) : null },
    prevId: steps[index - 1]?.id ?? null,
    nextId: steps[index + 1]?.id ?? null,
    nextWaitingId: next?.id ?? null,
  };
  if (step.kind === "test") {
    const q = await loadQuestion(testQuestionId!);
    return {
      ...base,
      bodyMd: md(q.bodyMd),
      answerMd: null,
      solutions: q.explanationMd ? [md(q.explanationMd)] : [],
      test: {
        options: q.options.map((o) => ({ id: o.id, bodyMd: md(o.bodyMd), isCorrect: o.isCorrect })),
        answers: q.answers.map((a) => a.answerText),
        chosenOptionId: last?.optionId ?? null,
        answerText: last?.answerText ?? null,
        attempts: last?.attemptNo ?? 0,
      },
    };
  }
  const [[p], solutions] = await Promise.all([
    db
      .select({ bodyMd: problems.bodyMd, answerMd: problems.answerMd })
      .from(problems)
      .where(eq(problems.id, problemId!)),
    db
      .select({ bodyMd: problemSolutions.bodyMd })
      .from(problemSolutions)
      .where(eq(problemSolutions.problemId, problemId!))
      .orderBy(asc(problemSolutions.position), asc(problemSolutions.createdAt)),
  ]);
  return {
    ...base,
    bodyMd: md(p?.bodyMd ?? ""),
    answerMd: p?.answerMd ? md(p.answerMd) : null,
    solutions: solutions.map((s) => md(s.bodyMd)),
    test: null,
  };
}

/**
 * The mentor looked at the notebook: points (0..max) finish the step,
 * "return" (with a reason) asks the student to redo it. The student
 * doesn't have to mark the problem first. Re-grading is allowed; each
 * change is audited, and the student hears about it from the bot.
 */
export async function gradeProblem(
  mentorId: string,
  studentId: string,
  courseId: string,
  stepId: string,
  input: { action?: unknown; score?: unknown; comment?: unknown }
) {
  const e = await menteeEnrollment(mentorId, studentId, courseId);
  const { steps } = await menteeSteps(e.studentId, e.courseId);
  const step = steps.find((s) => s.id === stepId);
  if (!step) throw new MentorError(404, "Topilmadi");
  if (step.kind !== "problem") throw new MentorError(400, "Testlar avtomatik tekshiriladi");
  if (input.action !== "grade" && input.action !== "return") {
    throw new MentorError(400, "Noto'g'ri amal");
  }
  const graded = input.action === "grade";
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";
  if (comment.length > MAX_COMMENT) {
    throw new MentorError(400, `Izoh ${MAX_COMMENT} belgidan oshmasin`);
  }
  if (!graded && !comment) throw new MentorError(400, "Qaytarish sababini izohda yozing");
  const max = step.maxPoints ?? 0;
  const raw = input.score;
  const score = !graded
    ? null
    : typeof raw === "number"
      ? raw
      : typeof raw === "string" && raw.trim()
        ? Number(raw.trim().replace(",", "."))
        : NaN;
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > max)) {
    throw new MentorError(400, `Ball 0 dan ${max} gacha bo'lishi kerak`);
  }

  const now = new Date();
  const to = {
    status: graded ? ("graded" as const) : ("returned" as const),
    score,
    comment: comment || null,
  };
  const verdict = { ...to, gradedBy: null, gradedByMentorId: mentorId, gradedAt: now, updatedAt: now };
  await db.transaction(async (tx) => {
    await lockStep(tx, e.studentId, step.id);
    const [last] = await tx
      .select()
      .from(submissions)
      .where(and(eq(submissions.stepId, step.id), eq(submissions.studentId, e.studentId)))
      .orderBy(desc(submissions.attemptNo))
      .limit(1);
    const [row] = last
      ? await tx
          .update(submissions)
          .set(verdict)
          .where(eq(submissions.id, last.id))
          .returning({ id: submissions.id })
      : await tx
          .insert(submissions)
          .values({ ...verdict, kind: "problem", stepId: step.id, studentId: e.studentId, attemptNo: 1 })
          .returning({ id: submissions.id });
    await tx
      .insert(stepProgress)
      .values({ studentId: e.studentId, stepId: step.id, completedAt: graded ? now : null })
      .onConflictDoUpdate({
        target: [stepProgress.studentId, stepProgress.stepId],
        set: {
          completedAt: graded
            ? sql`coalesce(${stepProgress.completedAt}, excluded.completed_at)`
            : null,
        },
      });
    const [mentor] = await tx.select().from(students).where(eq(students.id, mentorId));
    await audit(tx, {
      actorId: null,
      action: graded ? "submission.grade" : "submission.return",
      targetType: "submission",
      targetId: row!.id,
      details: {
        student: e.studentName,
        mentor: tgName(mentor!),
        from: last && { status: last.status, score: last.score, comment: last.comment },
        to,
      },
    });
  });
  const where = `"${e.courseTitle}" kursidagi "${step.pointTitle}" masalangiz`;
  await notify(
    e.studentTelegramId,
    (graded
      ? `${where} tekshirildi: ${score} / ${max} ball.`
      : `${where} qaytarildi — qayta ishlab, ustozingizga ko'rsating.`) +
      (comment ? `\nUstoz izohi: ${comment}` : ""),
    appButton("Ochish", `/tg/s/${step.id}`)
  );
  return { status: to.status, score };
}
