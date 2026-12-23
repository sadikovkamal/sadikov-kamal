import "server-only";

import { and, asc, desc, eq, gt, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { startAppUrl } from "@/lib/sales/links";
import { invites, studentRequests, students, teacherStudents, users } from "@/db/schema";

export interface StudentRow {
  id: string;
  telegramId: number;
  fullName: string;
  tgUsername: string | null;
  botStartedAt: Date | null;
  botBlockedAt: Date | null;
  createdAt: Date;
}

/** The teacher's current group (removed students excluded). */
export async function listStudents(ownerId: string): Promise<StudentRow[]> {
  return db
    .select({
      id: students.id,
      telegramId: students.telegramId,
      fullName: teacherStudents.fullName,
      tgUsername: students.tgUsername,
      botStartedAt: students.botStartedAt,
      botBlockedAt: students.botBlockedAt,
      createdAt: teacherStudents.createdAt,
    })
    .from(teacherStudents)
    .innerJoin(students, eq(students.id, teacherStudents.studentId))
    .where(and(eq(teacherStudents.teacherId, ownerId), isNull(teacherStudents.removedAt)))
    // id breaks ties: same-name students must not swap between pages.
    .orderBy(asc(teacherStudents.fullName), asc(students.id));
}

/** Requests the teacher sent that the student hasn't answered yet. */
export async function listStudentRequests(ownerId: string) {
  return db
    .select({
      id: studentRequests.id,
      telegramId: studentRequests.telegramId,
      fullName: studentRequests.fullName,
      createdAt: studentRequests.createdAt,
    })
    .from(studentRequests)
    .where(eq(studentRequests.teacherId, ownerId))
    .orderBy(desc(studentRequests.createdAt));
}

/** Requests waiting for this Telegram account (active teachers only). */
export async function listRequestsFor(telegramId: number) {
  return db
    .select({ id: studentRequests.id, teacherName: users.fullName })
    .from(studentRequests)
    .innerJoin(users, eq(users.id, studentRequests.teacherId))
    .where(and(eq(studentRequests.telegramId, telegramId), isNull(users.disabledAt)))
    .orderBy(desc(studentRequests.createdAt));
}

/** Invites that can still be used (group ones, or one course's). */
export async function listActiveInvites(ownerId: string, courseId: string | null = null) {
  return db
    .select({
      id: invites.id,
      token: invites.token,
      expiresAt: invites.expiresAt,
      maxUses: invites.maxUses,
      useCount: invites.useCount,
    })
    .from(invites)
    .where(
      and(
        eq(invites.teacherId, ownerId),
        // Group invites on /admin/students, a course's own on its page.
        courseId ? eq(invites.courseId, courseId) : isNull(invites.courseId),
        isNull(invites.revokedAt),
        gt(invites.expiresAt, new Date()),
        lt(invites.useCount, invites.maxUses)
      )
    )
    .orderBy(desc(invites.createdAt));
}

/** `https://t.me/<bot>?startapp=<token>`, or null without TELEGRAM_BOT_USERNAME. */
export const inviteUrl = (token: string): string | null => startAppUrl(token);
