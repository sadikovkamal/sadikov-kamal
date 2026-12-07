import "server-only";

import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { PgSelect } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  courses,
  courseChapters,
  coursePoints,
  courseStages,
  courseSteps,
  problems,
  stepProgress,
  submissionImages,
  submissions,
  students,
  teacherStudents,
} from "@/db/schema";
import { audit } from "@/lib/audit";
import { listSolutions } from "@/lib/problems/solutions";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { appButton, notify } from "@/lib/telegram/notify";
import { getCourse, listEnrollments } from "./queries";

/**
 * Teacher side of submissions (roadmap Phase 7): grading queue, grading,
 * gradebook. Every query is narrowed to `ownerId`'s courses; a foreign or
 * unknown id looks like "not found".
 */

/** Refusal with the HTTP status a route answers and a message for the teacher. */
export class GradingError extends Error {
  constructor(
    public status: 400 | 404,
    message: string
  ) {
    super(message);
  }
}

export const STATUS_LABEL = {
  submitted: "Baholanmagan",
  graded: "Baholangan",
  returned: "Qaytarilgan",
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const md = (s: string) => resolveImageRefs(s, getR2PublicUrlOrEmpty());

export interface QueueFilters {
  courseId?: string;
  stepId?: string;
  studentId?: string;
  /** "pending" (default) = only waiting for a grade; "all" = history too. */
  status: "pending" | "all";
}

/** Filters from a query string; invalid ids are dropped, never sent to SQL. */
export function parseQueueFilters(get: (key: string) => string | null | undefined): QueueFilters {
  const id = (k: string) => {
    const v = get(k);
    return v && UUID.test(v) ? v : undefined;
  };
  return {
    courseId: id("course"),
    stepId: id("step"),
    studentId: id("student"),
    status: get("status") === "all" ? "all" : "pending",
  };
}

/** `course=…&step=…` for links that keep the queue's filters. */
export function queueQuery(f: QueueFilters): string {
  const p = new URLSearchParams();
  if (f.courseId) p.set("course", f.courseId);
  if (f.stepId) p.set("step", f.stepId);
  if (f.studentId) p.set("student", f.studentId);
  if (f.status === "all") p.set("status", "all");
  return p.toString();
}

/** submissions → step → … → course, for queries that filter on the owner. */
function joinChain<T extends PgSelect>(q: T) {
  return q
    .innerJoin(courseSteps, eq(courseSteps.id, submissions.stepId))
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
    .innerJoin(courses, eq(courses.id, courseChapters.courseId))
    .innerJoin(students, eq(students.id, submissions.studentId))
    .leftJoin(
      teacherStudents,
      and(eq(teacherStudents.teacherId, courses.ownerId), eq(teacherStudents.studentId, students.id))
    )
    .leftJoin(problems, eq(problems.id, courseSteps.problemId));
}

/** The teacher's name for the student, else their Telegram name. */
const studentName = sql<string>`coalesce(${teacherStudents.fullName}, ${students.firstName}, 'O''quvchi')`;

function queueWhere(ownerId: string, f: QueueFilters): SQL {
  return and(
    eq(courses.ownerId, ownerId),
    eq(submissions.kind, "problem"),
    f.courseId ? eq(courses.id, f.courseId) : undefined,
    f.stepId ? eq(courseSteps.id, f.stepId) : undefined,
    f.studentId ? eq(submissions.studentId, f.studentId) : undefined,
    f.status === "pending" ? eq(submissions.status, "submitted") : undefined
  )!;
}

/** Waiting first (oldest first), then the rest newest first. */
const queueOrder = [
  sql`${submissions.status} <> 'submitted'`,
  sql`CASE WHEN ${submissions.status} = 'submitted' THEN ${submissions.createdAt} END ASC`,
  desc(submissions.createdAt),
  asc(submissions.id),
];

/** Queue page size (web panel and Mini App). */
export const QUEUE_PAGE_SIZE = 100;

/** 7.1.1: problem submissions of the teacher's courses, ungraded first. */
export async function listQueue(
  ownerId: string,
  f: QueueFilters,
  limit = QUEUE_PAGE_SIZE,
  offset = 0
) {
  return joinChain(db.select({
    id: submissions.id,
    status: submissions.status,
    score: submissions.score,
    attemptNo: submissions.attemptNo,
    createdAt: submissions.createdAt,
    late: sql<boolean>`coalesce(${submissions.createdAt} > ${courseSteps.dueAt}, false)`,
    stepId: courseSteps.id,
    maxPoints: courseSteps.maxPoints,
    pointTitle: coursePoints.title,
    problemCode: problems.code,
    courseId: courses.id,
    courseTitle: courses.title,
    studentId: submissions.studentId,
    studentName,
  }).from(submissions).$dynamic())
    .where(queueWhere(ownerId, f))
    .orderBy(...queueOrder)
    .limit(limit)
    .offset(offset);
}

/** How many submissions the queue holds under these filters (for paging). */
export async function countQueue(ownerId: string, f: QueueFilters): Promise<number> {
  const [row] = await joinChain(
    db.select({ n: sql<number>`count(*)::int` }).from(submissions).$dynamic()
  ).where(queueWhere(ownerId, f));
  return row?.n ?? 0;
}

/** `?page=` → 1-based page number (garbage → 1). */
export function parseQueuePage(raw: string | null | undefined): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) && n > 1 && n < 100000 ? n : 1;
}

/** Next waiting submission under the same filters ("Keyingisi"), or null. */
export async function nextPendingId(ownerId: string, f: QueueFilters, afterId: string) {
  if (!UUID.test(afterId)) return null;
  const [row] = await joinChain(db.select({ id: submissions.id }).from(submissions).$dynamic())
    .where(
      and(
        queueWhere(ownerId, { ...f, status: "pending" }),
        sql`${submissions.id} <> ${afterId}`
      )
    )
    .orderBy(...queueOrder)
    .limit(1);
  return row?.id ?? null;
}

/** Filter choices: the teacher's courses, the chosen course's problem steps. */
export async function queueFilterOptions(ownerId: string, courseId?: string) {
  const [courseRows, stepRows] = await Promise.all([
    db
      .select({ id: courses.id, title: courses.title })
      .from(courses)
      .where(eq(courses.ownerId, ownerId))
      .orderBy(asc(courses.title)),
    courseId ? stepsOfCourse(ownerId, courseId, true) : [],
  ]);
  return {
    courses: courseRows,
    steps: stepRows.map((s) => ({
      id: s.id,
      label: `${s.pointTitle}${s.problemCode ? ` · ${s.problemCode}` : ""}`,
    })),
  };
}

/** Visible test/problem (or only problem) steps of a course in course order. */
async function stepsOfCourse(ownerId: string, courseId: string, problemsOnly = false) {
  return db
    .select({
      id: courseSteps.id,
      kind: courseSteps.kind,
      maxPoints: courseSteps.maxPoints,
      dueAt: courseSteps.dueAt,
      pointTitle: coursePoints.title,
      problemCode: problems.code,
    })
    .from(courseSteps)
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
    .innerJoin(courses, eq(courses.id, courseChapters.courseId))
    .leftJoin(problems, eq(problems.id, courseSteps.problemId))
    .where(
      and(
        eq(courses.id, courseId),
        eq(courses.ownerId, ownerId),
        isNull(courseSteps.hiddenAt),
        problemsOnly ? eq(courseSteps.kind, "problem") : undefined
      )
    )
    .orderBy(
      asc(courseChapters.position),
      asc(courseChapters.id),
      asc(courseStages.position),
      asc(courseStages.id),
      asc(coursePoints.position),
      asc(coursePoints.id),
      asc(courseSteps.position),
      asc(courseSteps.id)
    );
}

/** 7.1.2: one submission with the problem, its solutions, photos and the student's other attempts. */
export async function getSubmissionForGrading(ownerId: string, submissionId: string) {
  if (!UUID.test(submissionId)) return null;
  const [s] = await joinChain(db.select({
    id: submissions.id,
    status: submissions.status,
    score: submissions.score,
    comment: submissions.comment,
    attemptNo: submissions.attemptNo,
    createdAt: submissions.createdAt,
    gradedAt: submissions.gradedAt,
    stepId: courseSteps.id,
    maxPoints: courseSteps.maxPoints,
    dueAt: courseSteps.dueAt,
    pointTitle: coursePoints.title,
    problemId: problems.id,
    problemCode: problems.code,
    problemBodyMd: problems.bodyMd,
    courseId: courses.id,
    courseTitle: courses.title,
    studentId: submissions.studentId,
    studentName,
  }).from(submissions).$dynamic())
    .where(
      and(
        eq(submissions.id, submissionId),
        eq(courses.ownerId, ownerId),
        eq(submissions.kind, "problem")
      )
    )
    .limit(1);
  if (!s) return null;
  const [images, solutions, attempts] = await Promise.all([
    db
      .select({ id: submissionImages.id })
      .from(submissionImages)
      .where(eq(submissionImages.submissionId, s.id))
      .orderBy(asc(submissionImages.position)),
    s.problemId ? listSolutions(ownerId, s.problemId) : [],
    db
      .select({
        id: submissions.id,
        attemptNo: submissions.attemptNo,
        status: submissions.status,
        score: submissions.score,
      })
      .from(submissions)
      .where(and(eq(submissions.stepId, s.stepId), eq(submissions.studentId, s.studentId)))
      .orderBy(asc(submissions.attemptNo)),
  ]);
  const { problemBodyMd, ...rest } = s;
  return {
    ...rest,
    late: !!s.dueAt && s.createdAt > s.dueAt,
    problemBodyMd: md(problemBodyMd ?? ""),
    solutions: solutions.map((x) => md(x.bodyMd)),
    images: images.map((i) => i.id),
    attempts,
  };
}

const MAX_COMMENT = 2000;

/**
 * 7.1.2 / 7.1.4: grade (score 0..max_points) or return (the student gets
 * the attempt back) a problem submission. Re-grading is allowed; every
 * change writes audit_log in the same transaction. The student is
 * notified after commit (never blocks: notify → waitUntil).
 */
export async function gradeSubmission(
  ownerId: string,
  submissionId: string,
  input: { action?: unknown; score?: unknown; comment?: unknown }
) {
  if (!UUID.test(submissionId)) throw new GradingError(404, "Topilmadi");
  const action = input.action === "grade" || input.action === "return" ? input.action : null;
  if (!action) throw new GradingError(400, "Noto'g'ri amal");
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";
  if (comment.length > MAX_COMMENT) {
    throw new GradingError(400, `Izoh ${MAX_COMMENT} belgidan oshmasin`);
  }
  if (action === "return" && !comment) {
    throw new GradingError(400, "Qaytarish sababini izohda yozing");
  }

  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        status: submissions.status,
        score: submissions.score,
        comment: submissions.comment,
        maxPoints: courseSteps.maxPoints,
        stepId: courseSteps.id,
        pointTitle: coursePoints.title,
        courseTitle: courses.title,
        telegramId: students.telegramId,
        studentId: submissions.studentId,
      })
      .from(submissions)
      .innerJoin(courseSteps, eq(courseSteps.id, submissions.stepId))
      .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
      .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
      .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
      .innerJoin(courses, eq(courses.id, courseChapters.courseId))
      .innerJoin(students, eq(students.id, submissions.studentId))
      .where(
        and(
          eq(submissions.id, submissionId),
          eq(courses.ownerId, ownerId),
          eq(submissions.kind, "problem")
        )
      )
      .for("update", { of: submissions });
    if (!row) throw new GradingError(404, "Topilmadi");

    const max = row.maxPoints ?? 0;
    let score: number | null = null;
    if (action === "grade") {
      score =
        typeof input.score === "number"
          ? input.score
          : typeof input.score === "string" && input.score.trim()
            ? Number(input.score.trim().replace(",", "."))
            : NaN;
      if (!Number.isFinite(score) || score < 0 || score > max) {
        throw new GradingError(400, `Ball 0 dan ${max} gacha bo'lishi kerak`);
      }
    }
    const to = {
      status: action === "grade" ? ("graded" as const) : ("returned" as const),
      score,
      comment: comment || null,
    };
    await tx
      .update(submissions)
      .set({ ...to, gradedBy: ownerId, gradedAt: new Date(), updatedAt: new Date() })
      .where(eq(submissions.id, submissionId));
    // A graded solution finishes its step (for "passed" courses this is
    // the moment it counts as done; for "attempt" ones it already is).
    if (action === "grade") {
      await tx
        .insert(stepProgress)
        .values({ studentId: row.studentId, stepId: row.stepId, completedAt: new Date() })
        .onConflictDoUpdate({
          target: [stepProgress.studentId, stepProgress.stepId],
          set: { completedAt: sql`coalesce(${stepProgress.completedAt}, excluded.completed_at)` },
        });
    }
    await audit(tx, {
      actorId: ownerId,
      action: action === "grade" ? "submission.grade" : "submission.return",
      targetType: "submission",
      targetId: submissionId,
      details: {
        from: { status: row.status, score: row.score, comment: row.comment },
        to,
      },
    });
    return { ...row, ...to, max };
  });

  const where = `"${result.courseTitle}" kursidagi "${result.pointTitle}" masalangiz`;
  await notify(
    result.telegramId,
    (result.status === "graded"
      ? `${where} baholandi: ${result.score} / ${result.max} ball.`
      : `${where} qaytarildi — yechimni qayta yuboring.`) +
      (result.comment ? `\nO'qituvchi izohi: ${result.comment}` : ""),
    appButton("Ochish", `/tg/s/${result.stepId}`)
  );
  return { status: result.status, score: result.score };
}

/**
 * 7.2.1: course gradebook — enrolled students × test/problem steps.
 * A cell shows the latest attempt's status, the latest graded score and
 * `late` (deadline passed with nothing handed in, or handed in after it).
 * Progress counts every visible step done, like the student's "Kurslarim".
 */
export async function getGradebook(ownerId: string, courseId: string, onlyStudentId?: string) {
  const course = await getCourse(ownerId, courseId);
  if (!course) return null;
  const [allSteps, enrolled] = await Promise.all([
    stepsOfCourse(ownerId, courseId),
    // The student card needs one row, not the whole class.
    listEnrollments(ownerId, courseId, onlyStudentId),
  ]);
  const people = enrolled;
  const steps = allSteps.filter((s) => s.kind === "test" || s.kind === "problem");
  const stepIds = allSteps.map((s) => s.id);
  const studentIds = people.map((p) => p.id);
  const [subs, done] =
    stepIds.length && studentIds.length
      ? await Promise.all([
          db
            .select({
              stepId: submissions.stepId,
              studentId: submissions.studentId,
              id: submissions.id,
              status: submissions.status,
              score: submissions.score,
              createdAt: submissions.createdAt,
            })
            .from(submissions)
            .where(and(inArray(submissions.stepId, stepIds), inArray(submissions.studentId, studentIds)))
            .orderBy(asc(submissions.attemptNo)),
          db
            .select({ stepId: stepProgress.stepId, studentId: stepProgress.studentId })
            .from(stepProgress)
            .where(
              and(
                inArray(stepProgress.stepId, stepIds),
                inArray(stepProgress.studentId, studentIds),
                isNotNull(stepProgress.completedAt)
              )
            ),
        ])
      : [[], []];

  // Index once instead of filtering inside the students × steps loops.
  // `subs` is attempt-ordered, so each bucket stays attempt-ordered.
  const subsByCell = new Map<string, typeof subs>();
  for (const x of subs) {
    const key = `${x.stepId}:${x.studentId}`;
    const bucket = subsByCell.get(key);
    if (bucket) bucket.push(x);
    else subsByCell.set(key, [x]);
  }
  const doneByStudent = new Map<string, number>();
  for (const d of done) doneByStudent.set(d.studentId, (doneByStudent.get(d.studentId) ?? 0) + 1);

  const now = Date.now();
  const rows = people.map((p) => {
    const cells = steps.map((s) => {
      const mine = subsByCell.get(`${s.id}:${p.id}`) ?? [];
      const latest = mine.at(-1);
      const handedIn = mine.findLast((x) => x.status !== "returned");
      const due = s.dueAt?.getTime();
      return {
        stepId: s.id,
        kind: s.kind,
        submissionId: latest?.id ?? null,
        status: latest?.status ?? null,
        score: mine.findLast((x) => x.status === "graded")?.score ?? null,
        late: due !== undefined && (handedIn ? handedIn.createdAt.getTime() > due : due < now),
      };
    });
    const completed = doneByStudent.get(p.id) ?? 0;
    return {
      studentId: p.id,
      fullName: p.fullName,
      cells,
      total: cells.reduce((sum, c) => sum + (c.score ?? 0), 0),
      completed,
      percent: allSteps.length ? Math.round((100 * completed) / allSteps.length) : 0,
    };
  });
  return {
    course: { id: course.id, title: course.title },
    steps: steps.map((s) => ({
      id: s.id,
      kind: s.kind,
      pointTitle: s.pointTitle,
      maxPoints: s.maxPoints,
      dueAt: s.dueAt,
    })),
    maxTotal: steps.reduce((sum, s) => sum + (s.maxPoints ?? 0), 0),
    totalSteps: allSteps.length,
    rows,
  };
}

/** 7.2.2: the student's results in each of this teacher's courses (null if not in the group). */
export async function getStudentCard(ownerId: string, studentId: string) {
  if (!UUID.test(studentId)) return null;
  const [member] = await db
    .select({ fullName: teacherStudents.fullName, telegramId: students.telegramId, tgUsername: students.tgUsername })
    .from(teacherStudents)
    .innerJoin(students, eq(students.id, teacherStudents.studentId))
    .where(and(eq(teacherStudents.teacherId, ownerId), eq(teacherStudents.studentId, studentId)))
    .limit(1);
  if (!member) return null;
  const enrolledIn = await db.execute(sql`
    SELECT c.id FROM course_enrollments e JOIN courses c ON c.id = e.course_id
    WHERE e.student_id = ${studentId} AND e.removed_at IS NULL AND c.owner_id = ${ownerId}
    ORDER BY c.title
  `) as unknown as Array<{ id: string }>;
  const books = await Promise.all(enrolledIn.map(({ id }) => getGradebook(ownerId, id, studentId)));
  const courseResults = books.flatMap((book) => {
    const row = book?.rows[0];
    return book && row ? [{ ...book, row }] : [];
  });
  return { student: { id: studentId, ...member }, courses: courseResults };
}
