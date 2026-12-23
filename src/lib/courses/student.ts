import "server-only";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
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
  students,
  submissions,
  testOpenAnswers,
  testOptions,
  testQuestions,
  users,
} from "@/db/schema";
import { checkAnswer } from "@/lib/tests/check-answer";
import { toCheckable } from "@/lib/tests/queries";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { chapterProgress, COUNTED_STEP, countsInProgress, courseProgress, lockedSteps, percent } from "./progress-rule";
import { parseYouTubeId } from "./youtube";

/**
 * Student side of a course (Mini App, roadmap Phase 6). Every entry point
 * re-checks on the server: active enrollment, published course, active
 * teacher, step not hidden and — in sequential mode — unlocked.
 * Tests grade themselves; problems are shown without an answer and checked
 * by the student's mentor (mentor.ts).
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

const COURSE_OF_STEP = (stepId: string) => sql`(
  SELECT ch.course_id FROM course_steps s
  JOIN course_points p ON p.id = s.point_id
  JOIN course_stages st ON st.id = p.stage_id
  JOIN course_chapters ch ON ch.id = st.chapter_id
  WHERE s.id = ${stepId})`;

/**
 * The courses `studentId` may study now: active enrollment, published,
 * teacher not blocked. Narrowed to one course, or to the course of a step.
 */
function activeCourses(studentId: string, only?: { courseId: string } | { stepId: string }) {
  return db
    .select({
      id: courses.id,
      title: courses.title,
      descriptionMd: courses.descriptionMd,
      sequentialUnlock: courses.sequentialUnlock,
      solutionVisibility: courses.solutionVisibility,
      completionRule: courses.completionRule,
      maxAttempts: courses.maxAttempts,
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
    .where(
      and(
        !only
          ? undefined
          : "courseId" in only
            ? eq(courses.id, only.courseId)
            : eq(courses.id, COURSE_OF_STEP(only.stepId)),
        eq(courses.status, "published"),
        isNull(users.disabledAt)
      )
    )
    .orderBy(asc(courses.title), asc(courses.id));
}

/** The course if `studentId` may study it now, else null. */
async function activeCourse(studentId: string, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const [c] = await activeCourses(studentId, { courseId });
  return c ?? null;
}

export type ActiveCourse = Awaited<ReturnType<typeof activeCourses>>[number];

/**
 * Visible steps in course order with the student's completion; what is
 * locked in sequential mode is decided in progress-rule.ts.
 */
export async function orderedSteps(
  studentId: string,
  course: Pick<ActiveCourse, "id" | "sequentialUnlock">
) {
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
      outcome: courseChapters.outcome,
      optional: courseChapters.optional,
      completed: sql<boolean>`${stepProgress.completedAt} IS NOT NULL`,
      opened: sql<boolean>`${stepProgress.stepId} IS NOT NULL`,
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
  const now = Date.now();
  const steps = rows.map((r) => ({ ...r, pastDue: !!r.dueAt && r.dueAt.getTime() <= now }));
  const locked = lockedSteps(steps, course.sequentialUnlock);
  return steps.map((s, i) => ({ ...s, locked: locked[i]! }));
}

/**
 * The student's attempts across a course, attempt-ordered, reduced per
 * step to what the course tree shows: latest status, latest graded score.
 */
export async function stepResults(studentId: string, courseId: string) {
  const rows = await db
    .select({
      stepId: submissions.stepId,
      status: submissions.status,
      score: submissions.score,
      isCorrect: submissions.isCorrect,
    })
    .from(submissions)
    .innerJoin(courseSteps, eq(courseSteps.id, submissions.stepId))
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
    .where(and(eq(submissions.studentId, studentId), eq(courseChapters.courseId, courseId)))
    .orderBy(asc(submissions.attemptNo));
  const byStep = new Map<
    string,
    { status: (typeof rows)[number]["status"]; score: number | null; isCorrect: boolean | null }
  >();
  for (const r of rows) {
    const prev = byStep.get(r.stepId);
    byStep.set(r.stepId, {
      status: r.status,
      score: r.status === "graded" ? r.score : (prev?.score ?? null),
      isCorrect: r.isCorrect,
    });
  }
  return byStep;
}

export type OrderedStep = Awaited<ReturnType<typeof orderedSteps>>[number];

export interface ProgramRef {
  id: string;
  title: string;
  grade: string | null;
}
/** For raw queries with `course_programs g` left-joined. */
export const PROGRAM_JSON = sql.raw(
  "CASE WHEN g.id IS NOT NULL THEN json_build_object('id', g.id, 'title', g.title, 'grade', g.grade) END"
);

/** "Kurslarim": active enrollments in published courses, with progress. */
export async function listMyCourses(studentId: string) {
  const rows = (await db.execute(sql`
    SELECT c.id, c.title, ${PROGRAM_JSON} AS program,
      count(s.id)::int AS total, count(sp.completed_at)::int AS completed
    FROM course_enrollments e
    JOIN courses c ON c.id = e.course_id
    JOIN users u ON u.id = c.owner_id
    LEFT JOIN course_programs g ON g.id = c.program_id
    LEFT JOIN course_chapters ch ON ch.course_id = c.id
    LEFT JOIN course_stages st ON st.chapter_id = ch.id
    LEFT JOIN course_points p ON p.stage_id = st.id
    LEFT JOIN course_steps s ON s.point_id = p.id AND ${COUNTED_STEP}
    LEFT JOIN step_progress sp ON sp.step_id = s.id AND sp.student_id = e.student_id
    WHERE e.student_id = ${studentId} AND e.removed_at IS NULL
      AND c.status = 'published' AND u.disabled_at IS NULL
    GROUP BY c.id, g.id
    ORDER BY g.position NULLS LAST, g.id, c.position, c.title, c.id
  `)) as unknown as Array<{
    id: string;
    title: string;
    program: ProgramRef | null;
    total: number;
    completed: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    program: r.program,
    total: r.total,
    completed: r.completed,
    percent: percent(r.completed, r.total),
  }));
}

/** Course tree (chapter → stage → point → steps) with locks, or null. */
export async function getCourseView(studentId: string, courseId: string) {
  const course = await activeCourse(studentId, courseId);
  if (!course) return null;
  const [steps, results, mentor] = await Promise.all([
    orderedSteps(studentId, course),
    stepResults(studentId, course.id),
    mentorName(studentId, course.id),
  ]);
  type StepRow = {
    id: string;
    kind: string;
    completed: boolean;
    locked: boolean;
    /** Graded steps only (test/problem); null for text/video. */
    maxPoints: number | null;
    dueAt: Date | null;
    /** Test: "graded" once answered. Problem: the mentor's "graded" | "returned". */
    status: string | null;
    /** Latest graded score. */
    score: number | null;
    /** Tests: verdict of the latest attempt. */
    isCorrect: boolean | null;
  };
  type Point = { id: string; title: string; locked: boolean; steps: StepRow[] };
  type Stage = { id: string; title: string; points: Point[] };
  const byChapter = chapterProgress(steps);
  const chapters = byChapter.map((c) => ({
    id: c.id,
    title: c.steps[0]!.chapterTitle,
    outcome: c.steps[0]!.outcome,
    optional: c.optional,
    total: c.steps.length,
    completed: c.completed,
    done: c.done,
    locked: c.steps[0]!.locked,
    stages: [] as Stage[],
  }));
  let at = 0;
  for (const s of steps) {
    if (chapters[at]!.id !== s.chapterId) at++;
    const ch = chapters[at]!;
    let st = ch.stages.at(-1);
    if (st?.id !== s.stageId) ch.stages.push((st = { id: s.stageId, title: s.stageTitle, points: [] }));
    let p = st.points.at(-1);
    if (p?.id !== s.pointId) st.points.push((p = { id: s.pointId, title: s.pointTitle, locked: s.locked, steps: [] }));
    const r = results.get(s.id);
    p.steps.push({
      id: s.id,
      kind: s.kind,
      completed: s.completed,
      locked: s.locked,
      maxPoints: s.maxPoints,
      dueAt: s.dueAt,
      status: checkStatus(r?.status),
      score: r?.score ?? null,
      isCorrect: r?.isCorrect ?? null,
    });
  }
  // First step the student can open and still finish ("Davom etish"): a
  // past-due one takes no answers, so it would be a dead end every time.
  // Extra chapters come after the required work.
  const open = steps.filter((s) => !s.completed && !s.locked && !s.pastDue);
  const resume = open.find(countsInProgress) ?? open[0];
  return {
    course: {
      id: course.id,
      title: course.title,
      descriptionMd: md(course.descriptionMd),
      mentorName: mentor,
      sequentialUnlock: course.sequentialUnlock,
    },
    progress: courseProgress(steps),
    /** Required chapters: "3 / 7 kichik kurs o'zlashtirildi". */
    mastered: {
      total: byChapter.filter(countsInProgress).length,
      completed: byChapter.filter((c) => countsInProgress(c) && c.done).length,
    },
    resumeStepId: resume?.id ?? null,
    resumeChapterId: resume?.chapterId ?? null,
    chapters,
  };
}

/**
 * The step with its course and position, after every access check.
 * 404 = not the student's (or hidden), 403 = locked in sequential mode.
 */
async function resolveStep(studentId: string, stepId: string) {
  if (!UUID.test(stepId)) throw notFound();
  const [course] = await activeCourses(studentId, { stepId });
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
  // Nothing left to record: skip the write on every re-open.
  if (step.completed || (step.opened && !completesOnOpen)) return;
  await db
    .insert(stepProgress)
    .values({ studentId, stepId: step.id, completedAt: completesOnOpen ? new Date() : null })
    .onConflictDoUpdate({
      target: [stepProgress.studentId, stepProgress.stepId],
      set: { completedAt: sql`coalesce(${stepProgress.completedAt}, excluded.completed_at)` },
    });
  if (completesOnOpen) step.completed = true;
}

type Reader = Pick<typeof db, "select">;

/** The student's attempts at a step, oldest first. */
async function attemptsOf(tx: Reader, studentId: string, stepId: string) {
  return tx
    .select({
      id: submissions.id,
      attemptNo: submissions.attemptNo,
      status: submissions.status,
      optionId: submissions.optionId,
      answerText: submissions.answerText,
      isCorrect: submissions.isCorrect,
      score: submissions.score,
      comment: submissions.comment,
      createdAt: submissions.createdAt,
    })
    .from(submissions)
    .where(and(eq(submissions.studentId, studentId), eq(submissions.stepId, stepId)))
    .orderBy(asc(submissions.attemptNo));
}

type Attempt = Awaited<ReturnType<typeof attemptsOf>>[number];

/**
 * May the student answer the test (again)? Closed after due_at, once an
 * answer is correct, and after max_attempts attempts.
 */
function attemptState(
  maxAttempts: number | null,
  dueAt: Date | null,
  subs: ReadonlyArray<Pick<Attempt, "isCorrect">>,
  now = new Date()
) {
  const used = subs.length;
  const reason =
    dueAt && dueAt.getTime() <= now.getTime()
      ? "Topshirish muddati tugagan"
      : subs.at(-1)?.isCorrect
        ? "Javobingiz to'g'ri"
        : maxAttempts !== null && used >= maxAttempts
          ? "Urinishlar tugadi"
          : null;
  return { used, max: maxAttempts, canSubmit: reason === null, reason };
}

/**
 * Course setting `solution_visibility` → show a test's correct answer and
 * explanation? after_submit / after_graded (the same thing: tests are
 * graded at once) wait until the step is closed, or the next try would
 * just copy the answer.
 */
function revealAllowed(
  visibility: ActiveCourse["solutionVisibility"],
  subs: ReadonlyArray<unknown>,
  canSubmit: boolean
): boolean {
  if (visibility === "always") return true;
  return visibility !== "never" && !canSubmit && subs.length > 0;
}

/** A bank test with its options and accepted answers. */
export async function loadQuestion(questionId: string) {
  const [[q], options, answers] = await Promise.all([
    db
      .select({
        kind: testQuestions.kind,
        bodyMd: testQuestions.bodyMd,
        explanationMd: testQuestions.explanationMd,
        originalMd: testQuestions.originalMd,
        originalLang: testQuestions.originalLang,
      })
      .from(testQuestions)
      .where(eq(testQuestions.id, questionId)),
    db
      .select()
      .from(testOptions)
      .where(eq(testOptions.questionId, questionId))
      .orderBy(asc(testOptions.position)),
    db
      .select()
      .from(testOpenAnswers)
      .where(eq(testOpenAnswers.questionId, questionId))
      .orderBy(asc(testOpenAnswers.position)),
  ]);
  if (!q) throw notFound();
  return { ...q, options, answers };
}

/**
 * Where to go after a finished chapter: the nearest unfinished one after
 * it, else one left behind (required ones first). Null = everything is
 * done, or the rest is closed.
 */
function nextChapter(
  chapters: ReturnType<typeof chapterProgress<OrderedStep>>,
  at: number,
  isLocked: (s: OrderedStep) => boolean
) {
  const ahead = chapters.slice(at + 1);
  const behind = chapters.slice(0, at);
  for (const ch of [...ahead, ...behind.filter(countsInProgress), ...behind.filter((c) => c.optional)]) {
    const step = ch.steps.find((s) => !s.completed && !s.pastDue && !isLocked(s));
    if (step) return { title: step.chapterTitle, optional: ch.optional, stepId: step.id };
  }
  return null;
}

/** Open a step: access checks, progress, content, attempts and prev/next. */
export async function openStep(studentId: string, stepId: string) {
  const { course, steps, index, step } = await resolveStep(studentId, stepId);
  const before = step.completed;
  await recordOpen(studentId, step);
  const next = steps[index + 1];
  // Asked again: recordOpen may just have completed this step.
  const locked = lockedSteps(steps, course.sequentialUnlock);
  const chapters = chapterProgress(steps);
  const at = chapters.findIndex((c) => c.id === step.chapterId);
  const chapter = chapters[at]!;
  const base = {
    course: { id: course.id, title: course.title },
    step: {
      id: step.id,
      kind: step.kind,
      pointTitle: step.pointTitle,
      /** Place in its chapter. */
      number: chapter.steps.findIndex((s) => s.id === step.id) + 1,
      total: chapter.steps.length,
      maxPoints: step.maxPoints,
      dueAt: step.dueAt,
    },
    prevId: steps[index - 1]?.id ?? null,
    nextId: next?.id ?? null,
    nextLocked: !!next && locked[index + 1]!,
    chapter: {
      title: step.chapterTitle,
      outcome: step.outcome,
      done: chapter.done,
      /** This very opening finished it (a text or video was the last thing left). */
      finishedNow: chapter.done && !before && step.completed,
      next: chapter.done ? nextChapter(chapters, at, (s) => locked[steps.indexOf(s)]!) : null,
    },
  };

  if (step.kind === "text" || step.kind === "video") {
    const [s] = await db
      .select({ bodyMd: courseSteps.bodyMd, videoUrl: courseSteps.videoUrl })
      .from(courseSteps)
      .where(eq(courseSteps.id, step.id));
    return step.kind === "text"
      ? { ...base, bodyMd: md(s?.bodyMd ?? "") }
      : { ...base, videoId: s?.videoUrl ? parseYouTubeId(s.videoUrl) : null };
  }

  if (step.kind === "test") {
    const [subs, q] = await Promise.all([
      attemptsOf(db, studentId, step.id),
      loadQuestion(step.testQuestionId!),
    ]);
    const attempts = attemptState(course.maxAttempts, step.dueAt, subs);
    const reveal = revealAllowed(course.solutionVisibility, subs, attempts.canSubmit);
    return {
      ...base,
      bodyMd: md(q.bodyMd),
      original: q.originalMd ? { md: md(q.originalMd), lang: q.originalLang } : null,
      test: {
        kind: q.kind,
        options: q.options.map((o) => ({ id: o.id, bodyMd: md(o.bodyMd) })),
        // Numeric keyboard when every accepted answer is a number.
        numeric: q.answers.length > 0 && q.answers.every((a) => a.matchMode === "number"),
      },
      attempts,
      submissions: subs,
      solution: reveal
        ? {
            correctOptionId: q.options.find((o) => o.isCorrect)?.id ?? null,
            answers: q.answers.map((a) => a.answerText),
            explanationMd: q.explanationMd ? md(q.explanationMd) : null,
          }
        : null,
    };
  }

  // A problem: the statement only. Its answer and solutions go to the
  // mentor alone (mentor.ts), whatever the course settings say.
  const [subs, [p], mentor] = await Promise.all([
    attemptsOf(db, studentId, step.id),
    db
      .select({
        bodyMd: problems.bodyMd,
        originalMd: problems.originalMd,
        originalLang: problems.originalLang,
      })
      .from(problems)
      .where(eq(problems.id, step.problemId!)),
    mentorName(studentId, course.id),
  ]);
  const last = subs.at(-1);
  return {
    ...base,
    bodyMd: md(p?.bodyMd ?? ""),
    original: p?.originalMd ? { md: md(p.originalMd), lang: p.originalLang } : null,
    check: {
      done: step.completed,
      status: checkStatus(last?.status),
      score: last?.status === "graded" ? last.score : null,
      comment: last?.comment ?? null,
      mentorName: mentor,
    },
  };
}

/**
 * "Yechdim" on a problem step (or taking it back): the student works on
 * paper and shows it to their mentor, nothing is uploaded. A graded
 * problem stays done.
 */
export async function setProblemDone(studentId: string, stepId: string, done: unknown) {
  if (typeof done !== "boolean") throw new StudentStepError(400, "Noto'g'ri so'rov");
  const { step } = await resolveStep(studentId, stepId);
  if (step.kind !== "problem") throw new StudentStepError(400, "Bu qadam masala emas");
  await db.transaction(async (tx) => {
    await lockStep(tx, studentId, step.id);
    if (!done && (await attemptsOf(tx, studentId, step.id)).at(-1)?.status === "graded") {
      throw new StudentStepError(409, "Ustozingiz bu masalani baholagan");
    }
    await tx
      .insert(stepProgress)
      .values({ studentId, stepId: step.id, completedAt: done ? new Date() : null })
      .onConflictDoUpdate({
        target: [stepProgress.studentId, stepProgress.stepId],
        set: {
          completedAt: done
            ? sql`coalesce(${stepProgress.completedAt}, excluded.completed_at)`
            : null,
        },
      });
  });
  return { done };
}

/** Serialize writes to one student × step (answers, "Yechdim", mentor's grade). */
export const lockStep = (tx: Pick<typeof db, "execute">, studentId: string, stepId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${studentId}:${stepId}`}, 0))`);

/** The mentor's verdict on a problem; photos sent before 0039 ("submitted") are just "done". */
export const checkStatus = (status: string | null | undefined) =>
  status === "graded" || status === "returned" ? status : null;

/** Telegram name of the student's mentor in this course, or null. */
async function mentorName(studentId: string, courseId: string): Promise<string | null> {
  const [row] = await db
    .select({ first: students.firstName, last: students.lastName, username: students.tgUsername })
    .from(courseEnrollments)
    .innerJoin(students, eq(students.id, courseEnrollments.mentorId))
    .where(
      and(eq(courseEnrollments.courseId, courseId), eq(courseEnrollments.studentId, studentId))
    );
  if (!row) return null;
  return [row.first, row.last].filter(Boolean).join(" ") || row.username || "Ustoz";
}

/**
 * Insert the next test attempt under a per-student × step lock, re-checking
 * the attempt rules inside it (parallel taps can't both get through),
 * and mark the step done when the course's completion rule says so:
 * "attempt" — always; "passed" — a correct answer, or no try left (else a
 * wrong answer would lock a sequential course for good).
 */
async function insertAttempt(
  studentId: string,
  step: OrderedStep,
  course: Pick<ActiveCourse, "maxAttempts" | "completionRule">,
  values: { optionId: string | null; answerText: string | null; isCorrect: boolean; score: number }
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockStep(tx, studentId, step.id);
    const subs = await attemptsOf(tx, studentId, step.id);
    const state = attemptState(course.maxAttempts, step.dueAt, subs);
    if (!state.canSubmit) throw new StudentStepError(409, state.reason!);
    await tx.insert(submissions).values({
      ...values,
      kind: "test",
      status: "graded",
      gradedAt: new Date(),
      studentId,
      stepId: step.id,
      attemptNo: (subs.at(-1)?.attemptNo ?? 0) + 1,
    });
    const done =
      course.completionRule === "attempt" ||
      values.isCorrect ||
      !attemptState(course.maxAttempts, step.dueAt, [...subs, values]).canSubmit;
    if (!done) {
      // Still record the visit so "opened" stays true.
      await tx
        .insert(stepProgress)
        .values({ studentId, stepId: step.id })
        .onConflictDoNothing({ target: [stepProgress.studentId, stepProgress.stepId] });
      return;
    }
    await tx
      .insert(stepProgress)
      .values({ studentId, stepId: step.id, completedAt: new Date() })
      .onConflictDoUpdate({
        target: [stepProgress.studentId, stepProgress.stepId],
        set: { completedAt: sql`coalesce(${stepProgress.completedAt}, excluded.completed_at)` },
      });
  });
}

/** 6.2: answer a test step; graded at once with checkAnswer. */
export async function answerTest(
  studentId: string,
  stepId: string,
  answer: { optionId?: unknown; text?: unknown }
): Promise<{ isCorrect: boolean }> {
  const { course, step } = await resolveStep(studentId, stepId);
  if (step.kind !== "test") throw new StudentStepError(400, "Bu qadam test emas");
  const q = await loadQuestion(step.testQuestionId!);
  const optionId =
    q.kind === "closed" && typeof answer.optionId === "string" ? answer.optionId : null;
  const text = q.kind === "open" && typeof answer.text === "string" ? answer.text.trim() : "";
  if (q.kind === "closed" && !q.options.some((o) => o.id === optionId)) {
    throw new StudentStepError(400, "Variantni tanlang");
  }
  if (q.kind === "open" && (text === "" || text.length > 200)) {
    throw new StudentStepError(400, "Javobni kiriting (200 belgigacha)");
  }
  const isCorrect = checkAnswer(toCheckable(q), { optionId, text });
  await insertAttempt(studentId, step, course, {
    optionId,
    answerText: q.kind === "open" ? text : null,
    isCorrect,
    score: isCorrect ? (step.maxPoints ?? 0) : 0,
  });
  return { isCorrect };
}

/**
 * "Baholarim": every test/problem step of the student's courses with its
 * score, the mentor's comment, and whether a problem is marked solved.
 */
export async function listGrades(studentId: string) {
  // Three queries whatever the number of courses.
  const mine = await activeCourses(studentId);
  if (mine.length === 0) return { courses: [] };
  const steps = await db
    .select({
      id: courseSteps.id,
      kind: courseSteps.kind,
      maxPoints: courseSteps.maxPoints,
      done: sql<boolean>`${stepProgress.completedAt} IS NOT NULL`,
      pointTitle: coursePoints.title,
      courseId: courseChapters.courseId,
    })
    .from(courseSteps)
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
    .leftJoin(
      stepProgress,
      and(eq(stepProgress.stepId, courseSteps.id), eq(stepProgress.studentId, studentId))
    )
    .where(
      and(
        inArray(courseChapters.courseId, mine.map((c) => c.id)),
        isNull(courseSteps.hiddenAt),
        inArray(courseSteps.kind, ["test", "problem"])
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
  if (steps.length === 0) return { courses: [] };
  const subs = await db
    .select({
      stepId: submissions.stepId,
      status: submissions.status,
      score: submissions.score,
      comment: submissions.comment,
    })
    .from(submissions)
    .where(
      and(eq(submissions.studentId, studentId), inArray(submissions.stepId, steps.map((s) => s.id)))
    )
    .orderBy(asc(submissions.attemptNo));
  const subsByStep = new Map<string, typeof subs>();
  for (const x of subs) {
    const bucket = subsByStep.get(x.stepId);
    if (bucket) bucket.push(x);
    else subsByStep.set(x.stepId, [x]);
  }

  const perCourse = mine.map((course) => ({
    course,
    rows: steps
      .filter((s) => s.courseId === course.id)
      .map((s) => {
        const own = subsByStep.get(s.id) ?? [];
        return {
          stepId: s.id,
          kind: s.kind,
          pointTitle: s.pointTitle,
          maxPoints: s.maxPoints,
          status: checkStatus(own.at(-1)?.status),
          done: s.done,
          score: own.findLast((x) => x.status === "graded")?.score ?? null,
          comment: own.at(-1)?.comment ?? null,
        };
      }),
  }));
  return {
    courses: perCourse
      .filter((c) => c.rows.length > 0)
      .map(({ course, rows }) => ({
        id: course.id,
        title: course.title,
        score: rows.reduce((sum, r) => sum + (r.score ?? 0), 0),
        maxScore: rows.reduce((sum, r) => sum + (r.maxPoints ?? 0), 0),
        steps: rows,
      })),
  };
}

