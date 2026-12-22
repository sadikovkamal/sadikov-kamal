import "server-only";

import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  courses,
  courseChapters,
  courseStages,
  coursePoints,
  courseSteps,
  courseEnrollments,
  coursePrograms,
  problems,
  students,
  teacherStudents,
  testQuestions,
  testOptions,
} from "@/db/schema";
import { compareIds } from "./import/format";

/** Route params reach these getters raw; a non-UUID would make Postgres throw. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listCourses(ownerId: string) {
  return db
    .select({
      id: courses.id,
      title: courses.title,
      status: courses.status,
      updatedAt: courses.updatedAt,
      priceUzs: courses.priceUzs,
      externalId: courses.externalId,
      program: {
        id: coursePrograms.id,
        externalId: coursePrograms.externalId,
        title: coursePrograms.title,
        grade: coursePrograms.grade,
      },
      stepCount: sql<number>`(
        SELECT count(*)::int FROM course_steps s
        JOIN course_points p ON p.id = s.point_id
        JOIN course_stages st ON st.id = p.stage_id
        JOIN course_chapters ch ON ch.id = st.chapter_id
        WHERE ch.course_id = courses.id AND s.hidden_at IS NULL)`,
      studentCount: sql<number>`(
        SELECT count(*)::int FROM course_enrollments e
        WHERE e.course_id = courses.id AND e.removed_at IS NULL)`,
    })
    .from(courses)
    .leftJoin(coursePrograms, eq(coursePrograms.id, courses.programId))
    .where(eq(courses.ownerId, ownerId))
    // Archived last; then programs in order (courses without one after
    // them), courses in order, most recently touched first among equals.
    .orderBy(
      sql`${courses.status} = 'archived'`,
      sql`${coursePrograms.position} NULLS LAST`,
      asc(coursePrograms.id),
      asc(courses.position),
      desc(courses.updatedAt)
    );
}

/** Choices of the settings form: programs, and courses that have an id. */
export async function listCourseChoices(ownerId: string) {
  const [programs, withId] = await Promise.all([
    db
      .select({ id: coursePrograms.id, title: coursePrograms.title })
      .from(coursePrograms)
      .where(eq(coursePrograms.ownerId, ownerId))
      .orderBy(asc(coursePrograms.position), asc(coursePrograms.id)),
    db
      .select({ externalId: courses.externalId, title: courses.title })
      .from(courses)
      .where(and(eq(courses.ownerId, ownerId), isNotNull(courses.externalId))),
  ]);
  return {
    programs,
    courses: withId
      .map((c) => ({ externalId: c.externalId!, title: c.title }))
      .sort((a, b) => compareIds(a.externalId, b.externalId)),
  };
}

export async function getCourse(ownerId: string, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const [c] = await db
    .select()
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.ownerId, ownerId)))
    .limit(1);
  return c ?? null;
}

/**
 * The whole course as a tree, ordered by position. Problem/test steps
 * carry the linked bank row's current code and body (links, not copies).
 */
export async function getCourseTree(ownerId: string, courseId: string) {
  const course = await getCourse(ownerId, courseId);
  if (!course) return null;
  const [chapters, stages, points, steps] = await Promise.all([
    db
      .select()
      .from(courseChapters)
      .where(eq(courseChapters.courseId, courseId))
      // id breaks position ties the same way the student view does.
      .orderBy(asc(courseChapters.position), asc(courseChapters.id)),
    db
      .select({ id: courseStages.id, chapterId: courseStages.chapterId, title: courseStages.title })
      .from(courseStages)
      .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
      .where(eq(courseChapters.courseId, courseId))
      .orderBy(asc(courseStages.position), asc(courseStages.id)),
    db
      .select({ id: coursePoints.id, stageId: coursePoints.stageId, title: coursePoints.title })
      .from(coursePoints)
      .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
      .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
      .where(eq(courseChapters.courseId, courseId))
      .orderBy(asc(coursePoints.position), asc(coursePoints.id)),
    db
      .select({
        step: courseSteps,
        problem: { id: problems.id, code: problems.code, bodyMd: problems.bodyMd },
        test: {
          id: testQuestions.id,
          code: testQuestions.code,
          kind: testQuestions.kind,
          bodyMd: testQuestions.bodyMd,
        },
      })
      .from(courseSteps)
      .innerJoin(coursePoints, eq(coursePoints.id, courseSteps.pointId))
      .innerJoin(courseStages, eq(courseStages.id, coursePoints.stageId))
      .innerJoin(courseChapters, eq(courseChapters.id, courseStages.chapterId))
      .leftJoin(problems, eq(problems.id, courseSteps.problemId))
      .leftJoin(testQuestions, eq(testQuestions.id, courseSteps.testQuestionId))
      .where(eq(courseChapters.courseId, courseId))
      .orderBy(asc(courseSteps.position), asc(courseSteps.id)),
  ]);
  const stepsOf = (pointId: string) =>
    steps
      .filter((s) => s.step.pointId === pointId)
      .map(({ step, problem, test }) => ({ ...step, problem, test }));
  return {
    course,
    chapters: chapters.map((ch) => ({
      id: ch.id,
      title: ch.title,
      externalId: ch.externalId,
      outcome: ch.outcome,
      optional: ch.optional,
      stages: stages
        .filter((st) => st.chapterId === ch.id)
        .map((st) => ({
          id: st.id,
          title: st.title,
          points: points
            .filter((p) => p.stageId === st.id)
            .map((p) => ({ id: p.id, title: p.title, steps: stepsOf(p.id) })),
        })),
    })),
  };
}

export type CourseTree = NonNullable<Awaited<ReturnType<typeof getCourseTree>>>;
export type TreeStep = CourseTree["chapters"][number]["stages"][number]["points"][number]["steps"][number];

/** Closed-test options for the student preview (correct flags left out). */
export async function getOptionsFor(questionIds: string[]) {
  if (questionIds.length === 0) return [];
  return db
    .select({ questionId: testOptions.questionId, id: testOptions.id, bodyMd: testOptions.bodyMd })
    .from(testOptions)
    .where(inArray(testOptions.questionId, questionIds))
    .orderBy(asc(testOptions.position));
}

const mentors = alias(students, "mentors");

/** Students currently enrolled, named as the owner names them. */
export async function listEnrollments(ownerId: string, courseId: string, onlyStudentId?: string) {
  if (!UUID.test(courseId)) return [];
  return db
    .select({
      id: students.id,
      fullName: teacherStudents.fullName,
      tgUsername: students.tgUsername,
      enrolledAt: courseEnrollments.enrolledAt,
      inGroup: sql<boolean>`${teacherStudents.removedAt} IS NULL`,
      /** Telegram account that checks their problems. */
      mentorName: sql<
        string | null
      >`coalesce(nullif(concat_ws(' ', ${mentors.firstName}, ${mentors.lastName}), ''), ${mentors.tgUsername})`,
      mentorId: courseEnrollments.mentorId,
    })
    .from(courseEnrollments)
    .innerJoin(courses, eq(courses.id, courseEnrollments.courseId))
    .innerJoin(students, eq(students.id, courseEnrollments.studentId))
    .innerJoin(
      teacherStudents,
      and(eq(teacherStudents.studentId, students.id), eq(teacherStudents.teacherId, ownerId))
    )
    .leftJoin(mentors, eq(mentors.id, courseEnrollments.mentorId))
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        eq(courses.ownerId, ownerId),
        isNull(courseEnrollments.removedAt),
        onlyStudentId ? eq(courseEnrollments.studentId, onlyStudentId) : undefined
      )
    )
    .orderBy(asc(teacherStudents.fullName));
}
