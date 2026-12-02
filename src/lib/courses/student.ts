import "server-only";

import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courses,
  courseChapters,
  courseEnrollments,
  coursePoints,
  courseStages,
  courseSteps,
  problems,
  stepProgress,
  testOpenAnswers,
  testOptions,
  testQuestions,
  users,
} from "@/db/schema";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { parseYouTubeId } from "./youtube";

/**
 * Student side of a course (Mini App, roadmap Phase 6). Every entry point
 * re-checks on the server: active enrollment, published course, active
 * teacher, step not hidden and — in sequential mode — unlocked.
 */

/** Refusal: the HTTP status the route answers and a message for the student. */
export class StudentStepError extends Error {
  constructor(
    public status: 400 | 403 | 404 | 409,
    message: string
  ) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new StudentStepError(404, "Topilmadi");
const md = (s: string) => resolveImageRefs(s, getR2PublicUrlOrEmpty());

/** The course if `studentId` may study it now, else null. */
async function activeCourse(studentId: string, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const [c] = await db
    .select({
      id: courses.id,
      title: courses.title,
      descriptionMd: courses.descriptionMd,
      sequentialUnlock: courses.sequentialUnlock,
      solutionVisibility: courses.solutionVisibility,
      maxAttempts: courses.maxAttempts,
      teacherName: users.fullName,
    })
    .from(courses)
    .innerJoin(
      courseEnrollments,
      and(
        eq(courseEnrollments.courseId, courses.id),
        eq(courseEnrollments.studentId, studentId),
        isNull(courseEnrollments.removedAt)
      )
    )
    .innerJoin(users, eq(users.id, courses.ownerId))
    .where(and(eq(courses.id, courseId), eq(courses.status, "published"), isNull(users.disabledAt)))
    .limit(1);
  return c ?? null;
}

export type ActiveCourse = NonNullable<Awaited<ReturnType<typeof activeCourse>>>;

/**
 * Visible steps in course order with the student's completion. Sequential
 * mode locks everything after the first unfinished step (roadmap §2).
 */
async function orderedSteps(studentId: string, course: ActiveCourse) {
  const rows = await db
    .select({
      id: courseSteps.id,
      kind: courseSteps.kind,
      maxPoints: courseSteps.maxPoints,
      dueAt: courseSteps.dueAt,
      problemId: courseSteps.problemId,
      testQuestionId: courseSteps.testQuestionId,
      pointId: coursePoints.id,
      pointTitle: coursePoints.title,
      stageId: courseStages.id,
      stageTitle: courseStages.title,
      chapterId: courseChapters.id,
      chapterTitle: courseChapters.title,
      completed: sql<boolean>`${stepProgress.completedAt} IS NOT NULL`,
    })
    .from(courseSteps)
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
    .leftJoin(
      stepProgress,
      and(eq(stepProgress.stepId, courseSteps.id), eq(stepProgress.studentId, studentId))
    )
    .where(and(eq(courseChapters.courseId, course.id), isNull(courseSteps.hiddenAt)))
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
  let blocked = false;
  return rows.map((r) => {
    const locked = course.sequentialUnlock && blocked;
    if (!r.completed) blocked = true;
    return { ...r, locked };
  });
}

export type OrderedStep = Awaited<ReturnType<typeof orderedSteps>>[number];

const percent = (done: number, total: number) => (total ? Math.round((100 * done) / total) : 0);

/** "Kurslarim": active enrollments in published courses, with progress. */
export async function listMyCourses(studentId: string) {
  const rows = (await db.execute(sql`
    SELECT c.id, c.title, u.full_name AS teacher_name,
      count(s.id)::int AS total, count(sp.completed_at)::int AS completed
    FROM course_enrollments e
    JOIN courses c ON c.id = e.course_id
    JOIN users u ON u.id = c.owner_id
    LEFT JOIN course_chapters ch ON ch.course_id = c.id
    LEFT JOIN course_stages st ON st.chapter_id = ch.id
    LEFT JOIN course_points p ON p.stage_id = st.id
    LEFT JOIN course_steps s ON s.point_id = p.id AND s.hidden_at IS NULL
    LEFT JOIN step_progress sp ON sp.step_id = s.id AND sp.student_id = e.student_id
    WHERE e.student_id = ${studentId} AND e.removed_at IS NULL
      AND c.status = 'published' AND u.disabled_at IS NULL
    GROUP BY c.id, c.title, u.full_name
    ORDER BY c.title
  `)) as unknown as Array<{
    id: string;
    title: string;
    teacher_name: string;
    total: number;
    completed: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    teacherName: r.teacher_name,
    total: r.total,
    completed: r.completed,
    percent: percent(r.completed, r.total),
  }));
}

/** Course tree (chapter → stage → point → steps) with locks, or null. */
export async function getCourseView(studentId: string, courseId: string) {
  const course = await activeCourse(studentId, courseId);
  if (!course) return null;
  const steps = await orderedSteps(studentId, course);
  type Point = { id: string; title: string; locked: boolean; steps: { id: string; kind: string; completed: boolean; locked: boolean }[] };
  type Stage = { id: string; title: string; points: Point[] };
  const chapters: { id: string; title: string; stages: Stage[] }[] = [];
  for (const s of steps) {
    let ch = chapters.at(-1);
    if (ch?.id !== s.chapterId) chapters.push((ch = { id: s.chapterId, title: s.chapterTitle, stages: [] }));
    let st = ch.stages.at(-1);
    if (st?.id !== s.stageId) ch.stages.push((st = { id: s.stageId, title: s.stageTitle, points: [] }));
    let p = st.points.at(-1);
    if (p?.id !== s.pointId) st.points.push((p = { id: s.pointId, title: s.pointTitle, locked: s.locked, steps: [] }));
    p.steps.push({ id: s.id, kind: s.kind, completed: s.completed, locked: s.locked });
  }
  const done = steps.filter((s) => s.completed).length;
  return {
    course: {
      id: course.id,
      title: course.title,
      descriptionMd: md(course.descriptionMd),
      teacherName: course.teacherName,
      sequentialUnlock: course.sequentialUnlock,
    },
    progress: { total: steps.length, completed: done, percent: percent(done, steps.length) },
    chapters,
  };
}

/**
 * The step with its course and position, after every access check.
 * 404 = not the student's (or hidden), 403 = locked in sequential mode.
 */
export async function resolveStep(studentId: string, stepId: string) {
  if (!UUID.test(stepId)) throw notFound();
  const [row] = await db
    .select({ courseId: courseChapters.courseId })
    .from(courseSteps)
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
    .where(eq(courseSteps.id, stepId));
  const course = row && (await activeCourse(studentId, row.courseId));
  if (!course) throw notFound();
  const steps = await orderedSteps(studentId, course);
  const index = steps.findIndex((s) => s.id === stepId);
  if (index < 0) throw notFound();
  if (steps[index]!.locked) {
    throw new StudentStepError(403, "Bu qadam hali yopiq. Avval oldingi qadamlarni bajaring.");
  }
  return { course, steps, index, step: steps[index]! };
}

/** Mark the step opened; text and video count as done on open (roadmap §2). */
async function recordOpen(studentId: string, step: OrderedStep) {
  const completesOnOpen = step.kind === "text" || step.kind === "video";
  await db
    .insert(stepProgress)
    .values({ studentId, stepId: step.id, completedAt: completesOnOpen ? new Date() : null })
    .onConflictDoUpdate({
      target: [stepProgress.studentId, stepProgress.stepId],
      set: { completedAt: sql`coalesce(${stepProgress.completedAt}, excluded.completed_at)` },
    });
  if (completesOnOpen) step.completed = true;
}

/** Open a step: access checks, progress, content and prev/next. */
export async function openStep(studentId: string, stepId: string) {
  const { course, steps, index, step } = await resolveStep(studentId, stepId);
  await recordOpen(studentId, step);
  const next = steps[index + 1];
  const content = await stepContent(step);
  return {
    course: { id: course.id, title: course.title },
    step: {
      id: step.id,
      kind: step.kind,
      chapterTitle: step.chapterTitle,
      stageTitle: step.stageTitle,
      pointTitle: step.pointTitle,
      number: index + 1,
      total: steps.length,
      maxPoints: step.maxPoints,
      dueAt: step.dueAt,
      completed: step.completed,
    },
    prevId: steps[index - 1]?.id ?? null,
    nextId: next?.id ?? null,
    // Sequential: the next step opens once everything up to here is done.
    nextLocked:
      !!next && course.sequentialUnlock && !steps.slice(0, index + 1).every((s) => s.completed),
    ...content,
  };
}

/** What the student reads: text, video, problem statement or test question. */
async function stepContent(step: OrderedStep) {
  if (step.kind === "text" || step.kind === "video") {
    const [s] = await db
      .select({ bodyMd: courseSteps.bodyMd, videoUrl: courseSteps.videoUrl })
      .from(courseSteps)
      .where(eq(courseSteps.id, step.id));
    return step.kind === "text"
      ? { bodyMd: md(s?.bodyMd ?? "") }
      : { videoId: s?.videoUrl ? parseYouTubeId(s.videoUrl) : null };
  }
  if (step.kind === "problem") {
    const [p] = await db
      .select({ bodyMd: problems.bodyMd })
      .from(problems)
      .where(eq(problems.id, step.problemId!));
    return { bodyMd: md(p?.bodyMd ?? "") };
  }
  const qid = step.testQuestionId!;
  const [[q], options, answers] = await Promise.all([
    db
      .select({ kind: testQuestions.kind, bodyMd: testQuestions.bodyMd })
      .from(testQuestions)
      .where(eq(testQuestions.id, qid)),
    db
      .select({ id: testOptions.id, bodyMd: testOptions.bodyMd })
      .from(testOptions)
      .where(eq(testOptions.questionId, qid))
      .orderBy(asc(testOptions.position)),
    db
      .select({ matchMode: testOpenAnswers.matchMode })
      .from(testOpenAnswers)
      .where(eq(testOpenAnswers.questionId, qid)),
  ]);
  return {
    bodyMd: md(q?.bodyMd ?? ""),
    test: {
      kind: q?.kind ?? "closed",
      options: options.map((o) => ({ id: o.id, bodyMd: md(o.bodyMd) })),
      // Numeric keyboard when every accepted answer is a number.
      numeric: answers.length > 0 && answers.every((a) => a.matchMode === "number"),
    },
  };
}
