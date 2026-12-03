import "server-only";

import { and, count, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, courses, problems, students, submissions, testQuestions, users } from "@/db/schema";

/** Day buckets in Tashkent time, so "today" matches what teachers see. */
const DAY = (col: typeof submissions.createdAt | typeof students.createdAt) =>
  sql<string>`to_char(date_trunc('day', ${col} AT TIME ZONE 'Asia/Tashkent'), 'YYYY-MM-DD')`;

export interface PlatformOverview {
  teachers: { active: number; blocked: number };
  courses: { draft: number; published: number; archived: number };
  students: { total: number; last30: number };
  submissions: { total: number; last30: number; waiting: number };
  content: { problems: number; tests: number };
  /** Last 30 days, oldest first, zero-filled. */
  activity: { day: string; submissions: number; students: number }[];
}

/** Platform-wide counts for the admin dashboard (roadmap 8.1.1). */
export async function getPlatformOverview(days = 30): Promise<PlatformOverview> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [teacherRows, courseRows, studentRow, student30, subRow, sub30, waiting, problemRow, testRow, subDays, studentDays] =
    await Promise.all([
      db
        .select({ blocked: sql<boolean>`${users.disabledAt} is not null`, n: count() })
        .from(users)
        .where(eq(users.isTeacher, true))
        .groupBy(sql`${users.disabledAt} is not null`),
      db.select({ status: courses.status, n: count() }).from(courses).groupBy(courses.status),
      db.select({ n: count() }).from(students),
      db.select({ n: count() }).from(students).where(gte(students.createdAt, since)),
      db.select({ n: count() }).from(submissions),
      db.select({ n: count() }).from(submissions).where(gte(submissions.createdAt, since)),
      db.select({ n: count() }).from(submissions).where(eq(submissions.status, "submitted")),
      db.select({ n: count() }).from(problems),
      db.select({ n: count() }).from(testQuestions),
      db
        .select({ day: DAY(submissions.createdAt), n: count() })
        .from(submissions)
        .where(gte(submissions.createdAt, since))
        .groupBy(sql`1`),
      db
        .select({ day: DAY(students.createdAt), n: count() })
        .from(students)
        .where(gte(students.createdAt, since))
        .groupBy(sql`1`),
    ]);

  const byStatus = new Map(courseRows.map((r) => [r.status, r.n]));
  const subBy = new Map(subDays.map((r) => [r.day, r.n]));
  const stuBy = new Map(studentDays.map((r) => [r.day, r.n]));
  const activity: PlatformOverview["activity"] = [];
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" });
  for (let i = days - 1; i >= 0; i--) {
    const day = fmt.format(new Date(Date.now() - i * 24 * 60 * 60 * 1000));
    activity.push({ day, submissions: subBy.get(day) ?? 0, students: stuBy.get(day) ?? 0 });
  }

  return {
    teachers: {
      active: teacherRows.find((r) => !r.blocked)?.n ?? 0,
      blocked: teacherRows.find((r) => r.blocked)?.n ?? 0,
    },
    courses: {
      draft: byStatus.get("draft") ?? 0,
      published: byStatus.get("published") ?? 0,
      archived: byStatus.get("archived") ?? 0,
    },
    students: { total: studentRow[0]?.n ?? 0, last30: student30[0]?.n ?? 0 },
    submissions: { total: subRow[0]?.n ?? 0, last30: sub30[0]?.n ?? 0, waiting: waiting[0]?.n ?? 0 },
    content: { problems: problemRow[0]?.n ?? 0, tests: testRow[0]?.n ?? 0 },
    activity,
  };
}

// --- Audit log viewer (roadmap 8.1.3) ----------------------------------------

export const AUDIT_ACTIONS = {
  "teacher.create": "O'qituvchi yaratildi",
  "teacher.block": "O'qituvchi bloklandi",
  "teacher.unblock": "O'qituvchi blokdan chiqarildi",
  "course.archive": "Kurs arxivlandi",
  "course.status": "Kurs holati o'zgardi",
  "submission.grade": "Ball qo'yildi",
  "submission.return": "Yechim qaytarildi",
} as const;

export interface AuditRow {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: Date;
  actorName: string | null;
}

/** Newest first. `before` is the createdAt of the last row seen (keyset paging). */
export async function listAudit(opts: { action?: string; before?: Date; limit?: number }): Promise<AuditRow[]> {
  const limit = opts.limit ?? 50;
  const conds: SQL[] = [];
  if (opts.action) conds.push(eq(auditLog.action, opts.action));
  if (opts.before) conds.push(lt(auditLog.createdAt, opts.before));
  const rows = await db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      targetType: auditLog.targetType,
      targetId: auditLog.targetId,
      details: auditLog.details,
      createdAt: auditLog.createdAt,
      actorName: users.fullName,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(limit);
  return rows.map((r) => ({ ...r, details: (r.details ?? {}) as Record<string, unknown> }));
}
