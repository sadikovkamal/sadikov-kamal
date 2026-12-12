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
  "teacher.update": "O'qituvchi ma'lumoti o'zgartirildi",
  "teacher.reset_password": "Parol tiklash havolasi berildi",
  "view_as.start": "Ko'rish rejimi ochildi",
  "course.archive": "Kurs arxivlandi",
  "course.status": "Kurs holati o'zgardi",
  "submission.grade": "Ball qo'yildi",
  "submission.return": "Yechim qaytarildi",
  "test.regrade": "Test javoblari qayta baholandi",
  "import.undo": "Import bekor qilindi",
  // export (temporary) — see src/lib/export/config.ts
  "export.problems": "Eksport: masalalar rejasi",
  "export.part": "Eksport: masalalar ZIP",
  "export.taxonomy": "Eksport: taksonomiya",
  "export.tests": "Eksport: testlar",
  "taxonomy.delete": "Taksonomiya: o'chirish",
} as const;

export interface AuditRow {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: Date;
  actorName: string | null;
  /** Opaque keyset cursor (microsecond created_at + id) for the next page. */
  cursor: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PG_TS = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2}){0,2}|Z)?$/;

/** Parse an `AuditRow.cursor`; null for anything malformed (caller ignores it). */
export function parseAuditCursor(raw: string | undefined | null): { ts: string; id: string } | null {
  if (!raw) return null;
  const at = raw.lastIndexOf("~");
  if (at <= 0) return null;
  const ts = raw.slice(0, at);
  const id = raw.slice(at + 1);
  if (!UUID.test(id) || !PG_TS.test(ts)) return null;
  // Postgres prints "+05" / "+00"; JS Date wants "+05:00". Catches e.g. month 13.
  const iso = ts.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  if (Number.isNaN(Date.parse(iso))) return null;
  return { ts, id };
}

/**
 * Newest first, keyset-paged on (created_at, id). `cursor` is the last
 * row's `AuditRow.cursor` — full microsecond precision plus the id
 * tie-break, so no row is skipped or repeated. A malformed cursor is
 * ignored. `before` (a Date) is the legacy coarse form.
 */
export async function listAudit(opts: {
  action?: string;
  cursor?: string;
  before?: Date;
  limit?: number;
}): Promise<AuditRow[]> {
  const limit = opts.limit ?? 50;
  const conds: SQL[] = [];
  if (opts.action) conds.push(eq(auditLog.action, opts.action));
  const cursor = parseAuditCursor(opts.cursor);
  if (cursor) {
    conds.push(sql`(${auditLog.createdAt}, ${auditLog.id}) < (${cursor.ts}::timestamptz, ${cursor.id}::uuid)`);
  } else if (opts.before) {
    conds.push(lt(auditLog.createdAt, opts.before));
  }
  const rows = await db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      targetType: auditLog.targetType,
      targetId: auditLog.targetId,
      details: auditLog.details,
      createdAt: auditLog.createdAt,
      createdAtText: sql<string>`${auditLog.createdAt}::text`,
      actorName: users.fullName,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(limit);
  return rows.map(({ createdAtText, ...r }) => ({
    ...r,
    details: (r.details ?? {}) as Record<string, unknown>,
    cursor: `${createdAtText}~${r.id}`,
  }));
}
