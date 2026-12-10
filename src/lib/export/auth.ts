import "server-only";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { ageCategories, sources, topics, users, type User } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { getViewedTeacher } from "@/lib/auth/scope";
import { EXPORT_ENABLED } from "./config";
import type { ExportFilter } from "./problems";

/**
 * Gate of every export route: the feature flag, then an admin session.
 * Returns the admin, or the Response to send (404 off, 401 no session,
 * 403 not an admin). Route handlers can't use redirect-based guards: a
 * fetch caller must see a status code.
 */
export async function exportGate(): Promise<{ user: User } | { response: Response }> {
  const json = (status: number, error: string) =>
    Response.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });
  if (!EXPORT_ENABLED) return { response: json(404, "Eksport o'chirilgan") };
  const user = await getCurrentUser();
  if (!user) return { response: json(401, "Tizimga kirilmagan") };
  if (!user.isAdmin) return { response: json(403, "Faqat admin uchun") };
  return { user };
}

const uuid = z.uuid();
const optUuid = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .pipe(uuid.nullable());

export const exportQuerySchema = z.object({
  owner: optUuid,
  source: optUuid,
  topic: optUuid,
  age: optUuid,
});

export interface ExportTarget {
  owner: { id: string; fullName: string };
  filter: ExportFilter;
  /** Human-readable filter for the audit log, e.g. "manba S000002 (Kitob)". */
  filterLabel: string;
}

/**
 * Whose bank is exported: `?owner=` (any teacher account), else the
 * teacher the admin is viewing, else the admin's own bank.
 */
export async function resolveTarget(
  user: User,
  params: URLSearchParams
): Promise<ExportTarget | { error: string }> {
  const parsed = exportQuerySchema.safeParse({
    owner: params.get("owner") ?? undefined,
    source: params.get("source") ?? undefined,
    topic: params.get("topic") ?? undefined,
    age: params.get("age") ?? undefined,
  });
  if (!parsed.success) return { error: "So'rov parametrlari noto'g'ri" };
  const q = parsed.data;
  const ownerId = q.owner ?? (await getViewedTeacher())?.id ?? (user.isTeacher ? user.id : null);
  if (!ownerId) return { error: "O'qituvchi tanlanmagan" };
  const [owner] = await db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .where(and(eq(users.id, ownerId), eq(users.isTeacher, true)))
    .limit(1);
  if (!owner) return { error: "O'qituvchi topilmadi" };
  const label = async (
    t: typeof sources | typeof topics | typeof ageCategories,
    id: string | null,
    what: string
  ): Promise<string | null> => {
    if (!id) return null;
    const [r] = await db
      .select({ code: t.code, name: t.name })
      .from(t)
      .where(and(eq(t.id, id), eq(t.ownerId, owner.id)))
      .limit(1);
    return r ? `${what} ${r.code} (${r.name})` : `${what} ?`;
  };
  const labels = (
    await Promise.all([
      label(sources, q.source, "manba"),
      label(topics, q.topic, "mavzu"),
      label(ageCategories, q.age, "yosh"),
    ])
  ).filter(Boolean);
  return {
    owner,
    filter: { sourceId: q.source, topicId: q.topic, ageCategoryId: q.age },
    filterLabel: labels.length ? labels.join(", ") : "hammasi",
  };
}

/** One audit_log row per export request (the only write this feature makes). */
export async function auditExport(
  user: User,
  action: "export.problems" | "export.part" | "export.taxonomy" | "export.tests",
  target: ExportTarget,
  details: Record<string, unknown>
): Promise<void> {
  await audit(db, {
    actorId: user.id,
    action,
    targetType: "user",
    targetId: target.owner.id,
    details: { owner: target.owner.fullName, filter: target.filterLabel, ...details },
  });
}

export const PROBLEM_CODE = /^P\d{7,}$/;

/** Download headers: attachment, never cached, never sniffed. */
export function fileResponse(bytes: Uint8Array, filename: string, type: string, extra: Record<string, string> = {}) {
  return new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}
