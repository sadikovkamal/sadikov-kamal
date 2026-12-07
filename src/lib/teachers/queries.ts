import "server-only";

import { asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { courses, problems, teacherStudents, users } from "@/db/schema";

export interface TeacherRow {
  id: string;
  fullName: string;
  email: string;
  telegramId: number | null;
  isAdmin: boolean;
  disabledAt: Date | null;
  problemCount: number;
  courseCount: number;
  studentCount: number;
}

/** Every teacher account (blocked ones included) with its problem, course and student counts. */
export async function listTeachers(): Promise<TeacherRow[]> {
  const [rows, counts, courseCounts, studentCounts] = await Promise.all([
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        telegramId: users.telegramId,
        isAdmin: users.isAdmin,
        disabledAt: users.disabledAt,
      })
      .from(users)
      .where(eq(users.isTeacher, true))
      .orderBy(asc(users.createdAt)),
    db
      .select({
        ownerId: problems.createdBy,
        count: sql<number>`count(*)::int`,
      })
      .from(problems)
      .groupBy(problems.createdBy),
    db
      .select({ ownerId: courses.ownerId, count: sql<number>`count(*)::int` })
      .from(courses)
      .groupBy(courses.ownerId),
    db
      .select({ ownerId: teacherStudents.teacherId, count: sql<number>`count(*)::int` })
      .from(teacherStudents)
      // Current group only: removed students keep their row for history.
      .where(isNull(teacherStudents.removedAt))
      .groupBy(teacherStudents.teacherId),
  ]);
  const byOwner = new Map(counts.map((c) => [c.ownerId, c.count]));
  const coursesBy = new Map(courseCounts.map((c) => [c.ownerId, c.count]));
  const studentsBy = new Map(studentCounts.map((c) => [c.ownerId, c.count]));
  return rows.map((r) => ({
    ...r,
    problemCount: byOwner.get(r.id) ?? 0,
    courseCount: coursesBy.get(r.id) ?? 0,
    studentCount: studentsBy.get(r.id) ?? 0,
  }));
}
