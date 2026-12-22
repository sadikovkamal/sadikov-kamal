import "server-only";

import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courses,
  courseChapters,
  coursePoints,
  courseStages,
  courseSteps,
  problems,
  stepProgress,
  submissions,
  students,
  teacherStudents,
} from "@/db/schema";
import { getCourse, listEnrollments } from "./queries";
import { countsInProgress, courseProgress } from "./progress-rule";
import { checkStatus } from "./student";

/**
 * Results on the admin panel (read-only): course gradebook and student
 * card. Tests grade themselves, problems are graded by the student's
 * mentor in the Mini App (mentor.ts). A foreign or unknown id looks like
 * "not found".
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Visible steps of a course in course order. */
async function stepsOfCourse(ownerId: string, courseId: string) {
  return db
    .select({
      id: courseSteps.id,
      kind: courseSteps.kind,
      maxPoints: courseSteps.maxPoints,
      dueAt: courseSteps.dueAt,
      optional: courseChapters.optional,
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
        isNull(courseSteps.hiddenAt)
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

/**
 * 7.2.1: course gradebook — enrolled students × test/problem steps.
 * A cell shows the latest verdict, the latest graded score, whether the
 * step is done, and `late` (test: not answered by the deadline; problem:
 * still not marked solved after it).
 * Progress counts the steps of the required chapters, like the student's "Kurslarim".
 */
export async function getGradebook(ownerId: string, courseId: string, onlyStudentId?: string) {
  const course = await getCourse(ownerId, courseId);
  if (!course) return null;
  const [allSteps, enrolled] = await Promise.all([
    stepsOfCourse(ownerId, courseId),
    // The student card needs one row, not the whole class.
    listEnrollments(ownerId, courseId, onlyStudentId),
  ]);
  const steps = allSteps.filter((s) => s.kind === "test" || s.kind === "problem");
  const stepIds = allSteps.map((s) => s.id);
  const studentIds = enrolled.map((p) => p.id);
  const [subs, done] =
    stepIds.length && studentIds.length
      ? await Promise.all([
          db
            .select({
              stepId: submissions.stepId,
              studentId: submissions.studentId,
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
  const doneCells = new Set(done.map((d) => `${d.stepId}:${d.studentId}`));

  const now = Date.now();
  const rows = enrolled.map((p) => {
    const cells = steps.map((s) => {
      const mine = subsByCell.get(`${s.id}:${p.id}`) ?? [];
      const cellDone = doneCells.has(`${s.id}:${p.id}`);
      const due = s.dueAt?.getTime();
      const first = mine[0]?.createdAt.getTime();
      const handedIn = s.kind === "test" ? first !== undefined && first <= (due ?? first) : cellDone;
      return {
        stepId: s.id,
        kind: s.kind,
        status: checkStatus(mine.at(-1)?.status),
        done: cellDone,
        score: mine.findLast((x) => x.status === "graded")?.score ?? null,
        late: due !== undefined && due < now && !handedIn,
      };
    });
    const progress = courseProgress(
      allSteps.map((s) => ({ optional: s.optional, completed: doneCells.has(`${s.id}:${p.id}`) }))
    );
    return {
      studentId: p.id,
      fullName: p.fullName,
      cells,
      total: cells.reduce((sum, c) => sum + (c.score ?? 0), 0),
      completed: progress.completed,
      percent: progress.percent,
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
    totalSteps: allSteps.filter(countsInProgress).length,
    rows,
  };
}

/** 7.2.2: the student's results in each course (null if not in the group). */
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
