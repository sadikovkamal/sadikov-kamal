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
  problemSolutions,
  stepProgress,
  submissionImages,
  submissions,
  testOpenAnswers,
  testOptions,
  testQuestions,
  users,
} from "@/db/schema";
import { checkAnswer } from "@/lib/tests/check-answer";
import { toCheckable } from "@/lib/tests/queries";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { IMAGE_EXTENSION, sniffImageMime } from "@/lib/storage/image-mime";
import type { SubmissionsBucket } from "@/lib/storage/submissions-bucket";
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
  // A step whose deadline has passed no longer blocks the ones after it:
  // the student can't submit to it any more, so waiting for it to be
  // "completed" would lock the rest of a sequential course for good.
  const now = Date.now();
  let blocked = false;
  return rows.map((r) => {
    const locked = course.sequentialUnlock && blocked;
    const pastDue = !!r.dueAt && r.dueAt.getTime() <= now;
    if (!r.completed && !pastDue) blocked = true;
    return { ...r, locked, pastDue };
  });
}

/**
 * The student's attempts across a course, attempt-ordered, reduced per
 * step to what the course tree shows: latest status, latest graded score.
 */
async function stepResults(studentId: string, courseId: string) {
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
  const [steps, results] = await Promise.all([
    orderedSteps(studentId, course),
    stepResults(studentId, course.id),
  ]);
  type StepRow = {
    id: string;
    kind: string;
    completed: boolean;
    locked: boolean;
    /** Graded steps only (test/problem); null for text/video. */
    maxPoints: number | null;
    dueAt: Date | null;
    /** Latest attempt: "submitted" | "graded" | "returned"; null = none yet. */
    status: string | null;
    /** Latest graded score. */
    score: number | null;
    /** Tests: verdict of the latest attempt. */
    isCorrect: boolean | null;
  };
  type Point = { id: string; title: string; locked: boolean; steps: StepRow[] };
  type Stage = { id: string; title: string; points: Point[] };
  const chapters: { id: string; title: string; stages: Stage[] }[] = [];
  for (const s of steps) {
    let ch = chapters.at(-1);
    if (ch?.id !== s.chapterId) chapters.push((ch = { id: s.chapterId, title: s.chapterTitle, stages: [] }));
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
      status: r?.status ?? null,
      score: r?.score ?? null,
      isCorrect: r?.isCorrect ?? null,
    });
  }
  const done = steps.filter((s) => s.completed).length;
  // First step the student can open and still finish ("Davom etish"): a
  // past-due one takes no answers, so it would be a dead end every time.
  const resume = steps.find((s) => !s.completed && !s.locked && !s.pastDue);
  return {
    course: {
      id: course.id,
      title: course.title,
      descriptionMd: md(course.descriptionMd),
      teacherName: course.teacherName,
      sequentialUnlock: course.sequentialUnlock,
    },
    progress: { total: steps.length, completed: done, percent: percent(done, steps.length) },
    resumeStepId: resume?.id ?? null,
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
      gradedAt: submissions.gradedAt,
    })
    .from(submissions)
    .where(and(eq(submissions.studentId, studentId), eq(submissions.stepId, stepId)))
    .orderBy(asc(submissions.attemptNo));
}

type Attempt = Awaited<ReturnType<typeof attemptsOf>>[number];

/**
 * May the student submit (again)? Closed after due_at, while a solution
 * waits for the teacher, once a test answer is correct, and after
 * max_attempts counted attempts — a 'returned' one gives its attempt back.
 * A solution the teacher returned after the deadline may still be sent
 * once more (the student was told to resubmit).
 */
function attemptState(
  maxAttempts: number | null,
  dueAt: Date | null,
  subs: ReadonlyArray<Pick<Attempt, "status" | "isCorrect"> & { gradedAt?: Date | null }>,
  now = new Date()
) {
  const used = subs.filter((s) => s.status !== "returned").length;
  const latest = subs.at(-1);
  const returnedLate =
    !!dueAt &&
    latest?.status === "returned" &&
    !!latest.gradedAt &&
    latest.gradedAt.getTime() > dueAt.getTime();
  const reason =
    dueAt && dueAt.getTime() <= now.getTime() && !returnedLate
      ? "Topshirish muddati tugagan"
      : latest?.status === "submitted"
        ? "Yechimingiz tekshirilmoqda"
        : latest?.isCorrect
          ? "Javobingiz to'g'ri"
          : maxAttempts !== null && used >= maxAttempts
            ? "Urinishlar tugadi"
            : null;
  return { used, max: maxAttempts, canSubmit: reason === null, reason };
}

/**
 * Course setting `solution_visibility` → show the reference answer (test:
 * correct answer + explanation, problem: its solutions)? after_submit /
 * after_graded also wait until the step is closed (no attempt left, the
 * deadline passed, or a correct answer) — otherwise the next try would
 * just copy the answer (e.g. send a blank photo, read, resubmit). A
 * solution still waiting for the teacher may come back for another try,
 * so it reveals nothing either. Tests are graded on submit, so for them
 * both settings mean the same.
 */
function revealAllowed(
  visibility: ActiveCourse["solutionVisibility"],
  subs: ReadonlyArray<Pick<Attempt, "status">>,
  canSubmit: boolean
): boolean {
  if (visibility === "always") return true;
  if (visibility === "never" || canSubmit) return false;
  if (subs.at(-1)?.status === "submitted") return false;
  return visibility === "after_submit"
    ? subs.length > 0
    : subs.some((s) => s.status === "graded");
}

async function loadQuestion(questionId: string) {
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

/** Open a step: access checks, progress, content, attempts and prev/next. */
export async function openStep(studentId: string, stepId: string) {
  const { course, steps, index, step } = await resolveStep(studentId, stepId);
  await recordOpen(studentId, step);
  const next = steps[index + 1];
  const base = {
    course: { id: course.id, title: course.title },
    step: {
      id: step.id,
      kind: step.kind,
      pointTitle: step.pointTitle,
      number: index + 1,
      total: steps.length,
      maxPoints: step.maxPoints,
      dueAt: step.dueAt,
    },
    prevId: steps[index - 1]?.id ?? null,
    nextId: next?.id ?? null,
    // Sequential: the next step opens once everything up to here is done
    // or past due (the rule of orderedSteps, after recordOpen).
    nextLocked:
      !!next &&
      course.sequentialUnlock &&
      !steps.slice(0, index + 1).every((s) => s.completed || s.pastDue),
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

  // One pipelined batch; solutions are read ahead and dropped unless revealed.
  const [subs, [p], images, solutions] = await Promise.all([
    attemptsOf(db, studentId, step.id),
    db
      .select({
        bodyMd: problems.bodyMd,
        answerMd: problems.answerMd,
        originalMd: problems.originalMd,
        originalLang: problems.originalLang,
      })
      .from(problems)
      .where(eq(problems.id, step.problemId!)),
    db
      .select({ id: submissionImages.id, submissionId: submissionImages.submissionId })
      .from(submissionImages)
      .innerJoin(submissions, eq(submissions.id, submissionImages.submissionId))
      .where(and(eq(submissions.studentId, studentId), eq(submissions.stepId, step.id)))
      .orderBy(asc(submissionImages.position)),
    course.solutionVisibility === "never" ? [] : solutionsOf([step.problemId!]),
  ]);
  const attempts = attemptState(course.maxAttempts, step.dueAt, subs);
  const reveal = revealAllowed(course.solutionVisibility, subs, attempts.canSubmit);
  return {
    ...base,
    bodyMd: md(p?.bodyMd ?? ""),
    attempts,
    submissions: subs.map((s) => ({
      ...s,
      images: images.filter((i) => i.submissionId === s.id).map((i) => ({ id: i.id })),
    })),
    solutions: reveal ? solutions.map((s) => md(s.bodyMd)) : null,
    // `# Javob` follows the same visibility rule as the worked solutions.
    answerMd: reveal && p?.answerMd ? md(p.answerMd) : null,
    original: p?.originalMd ? { md: md(p.originalMd), lang: p.originalLang } : null,
  };
}

/** Problems' worked solutions in display order. */
async function solutionsOf(problemIds: string[]) {
  return db
    .select({ problemId: problemSolutions.problemId, bodyMd: problemSolutions.bodyMd })
    .from(problemSolutions)
    .where(inArray(problemSolutions.problemId, problemIds))
    .orderBy(asc(problemSolutions.position), asc(problemSolutions.createdAt));
}

/**
 * Insert the next attempt under a per-student × step lock, re-checking
 * the attempt rules inside it (parallel taps can't both get through),
 * and mark the step done when the course's completion rule says so:
 * "attempt" — always; "passed" — a correct test answer, or a test with no
 * try left (else a wrong answer would lock a sequential course for good).
 * A problem under "passed" is finished by the teacher's grade instead.
 * `extra` runs in the same transaction.
 */
async function insertAttempt(
  studentId: string,
  step: OrderedStep,
  course: Pick<ActiveCourse, "maxAttempts" | "completionRule">,
  values: Omit<typeof submissions.$inferInsert, "studentId" | "stepId" | "attemptNo">,
  extra?: (tx: Pick<typeof db, "insert">, submissionId: string) => Promise<unknown>
): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${studentId}:${step.id}`}, 0))`
    );
    const subs = await attemptsOf(tx, studentId, step.id);
    const state = attemptState(course.maxAttempts, step.dueAt, subs);
    if (!state.canSubmit) throw new StudentStepError(409, state.reason!);
    const [row] = await tx
      .insert(submissions)
      .values({ ...values, studentId, stepId: step.id, attemptNo: (subs.at(-1)?.attemptNo ?? 0) + 1 })
      .returning({ id: submissions.id });
    await extra?.(tx, row!.id);
    const done =
      course.completionRule === "attempt" ||
      (values.kind === "test" &&
        (values.isCorrect === true ||
          !attemptState(course.maxAttempts, step.dueAt, [
            ...subs,
            { status: values.status ?? "submitted", isCorrect: values.isCorrect ?? null },
          ]).canSubmit));
    if (!done) {
      // Still record the visit so "opened" stays true.
      await tx
        .insert(stepProgress)
        .values({ studentId, stepId: step.id })
        .onConflictDoNothing({ target: [stepProgress.studentId, stepProgress.stepId] });
      return row!.id;
    }
    await tx
      .insert(stepProgress)
      .values({ studentId, stepId: step.id, completedAt: new Date() })
      .onConflictDoUpdate({
        target: [stepProgress.studentId, stepProgress.stepId],
        set: { completedAt: sql`coalesce(${stepProgress.completedAt}, excluded.completed_at)` },
      });
    return row!.id;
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
    kind: "test",
    optionId,
    answerText: q.kind === "open" ? text : null,
    isCorrect,
    score: isCorrect ? (step.maxPoints ?? 0) : 0,
    status: "graded",
    gradedAt: new Date(),
  });
  return { isCorrect };
}

export const MAX_SUBMISSION_IMAGES = 5;
/** Server cap; the Mini App compresses to ≤ 1.5 MB JPEG first. */
export const MAX_SUBMISSION_IMAGE_BYTES = 2 * 1024 * 1024;

/**
 * 6.3: a problem solution as 1–5 photos. Types come from the bytes
 * (image-mime.ts); photos go to the PRIVATE bucket first, then the
 * attempt is inserted under the lock — and on failure the photos are
 * deleted again. Waits as 'submitted' for the teacher (Phase 7).
 */
export async function submitProblem(
  studentId: string,
  stepId: string,
  images: Uint8Array[],
  bucket: SubmissionsBucket
): Promise<{ submissionId: string }> {
  const { course, step } = await resolveStep(studentId, stepId);
  if (step.kind !== "problem") throw new StudentStepError(400, "Bu qadam masala emas");
  if (images.length < 1 || images.length > MAX_SUBMISSION_IMAGES) {
    throw new StudentStepError(400, `1 tadan ${MAX_SUBMISSION_IMAGES} tagacha rasm yuboring`);
  }
  const files = images.map((bytes) => {
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_SUBMISSION_IMAGE_BYTES) {
      throw new StudentStepError(400, "Har bir rasm 2 MB dan oshmasligi kerak");
    }
    const mime = sniffImageMime(bytes);
    if (!mime) throw new StudentStepError(400, "Faqat rasm (JPEG, PNG, GIF) yuborish mumkin");
    return { bytes, mime };
  });
  // Cheap pre-check so a closed step uploads nothing (re-checked under the lock).
  const state = attemptState(course.maxAttempts, step.dueAt, await attemptsOf(db, studentId, step.id));
  if (!state.canSubmit) throw new StudentStepError(409, state.reason!);

  const submissionId = crypto.randomUUID();
  const keys = files.map((f, i) => `${studentId}/${submissionId}/${i}${IMAGE_EXTENSION[f.mime]}`);
  try {
    // One at a time: Workers cap simultaneous open connections at 6.
    for (const [i, f] of files.entries()) {
      await bucket.put(keys[i]!, f.bytes, { httpMetadata: { contentType: f.mime } });
    }
    await insertAttempt(
      studentId,
      step,
      course,
      { id: submissionId, kind: "problem", status: "submitted" },
      (tx) =>
        tx.insert(submissionImages).values(
          files.map((f, i) => ({
            submissionId,
            storageKey: keys[i]!,
            contentType: f.mime,
            sizeBytes: f.bytes.byteLength,
            position: i,
          }))
        )
    );
  } catch (e) {
    await bucket.delete(keys).catch((err) => console.error("[submissions] cleanup:", err));
    throw e;
  }
  return { submissionId };
}

/**
 * "Baholarim": every test/problem step of the student's courses with the
 * latest attempt's status and comment, the latest graded score, and the
 * problem's solutions when the course's visibility setting allows.
 */
export async function listGrades(studentId: string) {
  // Four queries whatever the number of courses.
  const mine = await activeCourses(studentId);
  if (mine.length === 0) return { courses: [] };
  const steps = await db
    .select({
      id: courseSteps.id,
      kind: courseSteps.kind,
      maxPoints: courseSteps.maxPoints,
      problemId: courseSteps.problemId,
      dueAt: courseSteps.dueAt,
      pointTitle: coursePoints.title,
      courseId: courseChapters.courseId,
    })
    .from(courseSteps)
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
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
      isCorrect: submissions.isCorrect,
      gradedAt: submissions.gradedAt,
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
        const reveal =
          s.kind === "problem" &&
          revealAllowed(
            course.solutionVisibility,
            own,
            attemptState(course.maxAttempts, s.dueAt, own).canSubmit
          );
        return {
          stepId: s.id,
          kind: s.kind,
          pointTitle: s.pointTitle,
          maxPoints: s.maxPoints,
          status: own.at(-1)?.status ?? null,
          score: own.findLast((x) => x.status === "graded")?.score ?? null,
          comment: own.at(-1)?.comment ?? null,
          problemId: reveal ? s.problemId : null,
        };
      }),
  }));
  const ids = [
    ...new Set(perCourse.flatMap((c) => c.rows.flatMap((r) => (r.problemId ? [r.problemId] : [])))),
  ];
  const solutions = ids.length ? await solutionsOf(ids) : [];
  return {
    courses: perCourse
      .filter((c) => c.rows.length > 0)
      .map(({ course, rows }) => ({
        id: course.id,
        title: course.title,
        score: rows.reduce((sum, r) => sum + (r.score ?? 0), 0),
        maxScore: rows.reduce((sum, r) => sum + (r.maxPoints ?? 0), 0),
        steps: rows.map(({ problemId, ...r }) => ({
          ...r,
          solutions: problemId
            ? solutions.filter((x) => x.problemId === problemId).map((x) => md(x.bodyMd))
            : null,
        })),
      })),
  };
}

/**
 * A submission photo if `viewer` may see it: the student who sent it,
 * the course's teacher, or an admin (read-only view). Null otherwise —
 * the route answers 404 either way.
 */
export async function submissionImageFor(
  imageId: string,
  viewer: { studentId?: string | null; teacherId?: string | null; admin?: boolean }
) {
  if (!UUID.test(imageId)) return null;
  const [row] = await db
    .select({
      storageKey: submissionImages.storageKey,
      contentType: submissionImages.contentType,
      studentId: submissions.studentId,
      ownerId: courses.ownerId,
    })
    .from(submissionImages)
    .innerJoin(submissions, eq(submissions.id, submissionImages.submissionId))
    .innerJoin(courseSteps, eq(courseSteps.id, submissions.stepId))
    .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
    .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
    .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
    .innerJoin(courses, eq(courses.id, courseChapters.courseId))
    .where(eq(submissionImages.id, imageId));
  if (!row) return null;
  const allowed =
    viewer.admin === true ||
    (!!viewer.studentId && row.studentId === viewer.studentId) ||
    (!!viewer.teacherId && row.ownerId === viewer.teacherId);
  return allowed ? row : null;
}

