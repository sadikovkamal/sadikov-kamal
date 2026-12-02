import "server-only";

import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { problems, users } from "@/db/schema";

export interface TeacherRow {
  id: string;
  fullName: string;
  email: string;
  telegramId: number | null;
  isAdmin: boolean;
  disabledAt: Date | null;
  problemCount: number;
}

/** Every teacher account (blocked ones included) with its problem count. */
export async function listTeachers(): Promise<TeacherRow[]> {
  const [rows, counts] = await Promise.all([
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
  ]);
  const byOwner = new Map(counts.map((c) => [c.ownerId, c.count]));
  return rows.map((r) => ({ ...r, problemCount: byOwner.get(r.id) ?? 0 }));
}
