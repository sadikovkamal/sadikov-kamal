import "server-only";

import { and, desc, eq, lt, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, users } from "@/db/schema";

// --- Audit log viewer (roadmap 8.1.3) ----------------------------------------

export const AUDIT_ACTIONS = {
  "order.confirm": "Buyurtma tasdiqlandi",
  "order.cancel": "Buyurtma bekor qilindi",
  "order.refund": "To'lov qaytarildi",
  "promo.create": "Promokod yaratildi",
  "promo.disable": "Promokod to'xtatildi",
  "promo.enable": "Promokod yoqildi",
  "mentor.set": "Ustoz belgilandi",
  "account.update": "Hisob ma'lumoti o'zgardi",
  "account.password": "Parol o'zgardi",
  "platform.single_admin": "Yagona admin rejimi",
  // Written before the platform had a single admin.
  "teacher.create": "O'qituvchi yaratildi",
  "teacher.block": "O'qituvchi bloklandi",
  "teacher.unblock": "O'qituvchi blokdan chiqarildi",
  "teacher.update": "O'qituvchi ma'lumoti o'zgartirildi",
  "teacher.reset_password": "Parol tiklash havolasi berildi",
  "view_as.start": "Ko'rish rejimi ochildi",
  "course.archive": "Kurs arxivlandi",
  "course.status": "Kurs holati o'zgardi",
  "submission.grade": "Ball qo'yildi",
  "submission.return": "Masala qaytarildi",
  "test.regrade": "Test javoblari qayta baholandi",
  "exam.published": "Olimpiada e'lon qilindi",
  "exam.draft": "Olimpiada qoralamaga qaytarildi",
  "exam.archived": "Olimpiada arxivlandi",
  "exam.delete": "Olimpiada o'chirildi",
  "bank.publish": "Bank: public qilindi",
  "bank.hide": "Bank: private qilindi",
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
