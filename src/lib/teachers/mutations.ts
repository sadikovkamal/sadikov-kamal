import "server-only";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sessions, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { defaultAgeCategories } from "@/lib/taxonomy/age-category-codes";
import { createPasswordToken, unusablePasswordHash } from "./password-tokens";

export interface TeacherInput {
  fullName: string;
  /** Normalised to lowercase here; login lowercases too. */
  email: string;
  telegramId: number | null;
}

/** Unique-violation → field the admin has to change. */
export class TeacherConflictError extends Error {}

function conflict(e: unknown): never {
  // Drizzle wraps the postgres-js error in `cause`.
  const pg = ((e as { cause?: unknown }).cause ?? e) as {
    code?: string;
    constraint_name?: string;
  };
  if (pg.code === "23505") {
    throw new TeacherConflictError(
      pg.constraint_name?.includes("telegram")
        ? "Bu Telegram ID boshqa hisobga biriktirilgan"
        : "Bu email bilan hisob allaqachon mavjud"
    );
  }
  throw e;
}

/**
 * Create a teacher with an unusable password, the default age ladder,
 * and a 24h "set password" token (returned raw, shown once). The
 * problem bank and the rest of the taxonomy start empty.
 */
export async function createTeacher(
  input: TeacherInput,
  actorId: string | null = null
): Promise<{ id: string; token: string }> {
  const passwordHash = await unusablePasswordHash();
  let id: string;
  try {
    id = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          fullName: input.fullName,
          email: input.email.toLowerCase(),
          telegramId: input.telegramId,
          passwordHash,
          isTeacher: true,
        })
        .returning({ id: users.id });
      await tx.insert(ageCategories).values(defaultAgeCategories(u!.id));
      await audit(tx, {
        actorId,
        action: "teacher.create",
        targetType: "user",
        targetId: u!.id,
        details: { fullName: input.fullName, email: input.email.toLowerCase() },
      });
      return u!.id;
    });
  } catch (e) {
    conflict(e);
  }
  const token = await createPasswordToken(id, "set");
  return { id, token };
}

/**
 * Changing the email or Telegram ID re-points who can log in / grade as
 * this teacher, so the old and new values go to the audit log.
 */
export async function updateTeacher(
  id: string,
  input: TeacherInput,
  actorId: string | null = null
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [before] = await tx
        .select({
          fullName: users.fullName,
          email: users.email,
          telegramId: users.telegramId,
        })
        .from(users)
        .where(and(eq(users.id, id), eq(users.isTeacher, true)))
        .for("update");
      if (!before) throw new Error("O'qituvchi topilmadi");
      const after = {
        fullName: input.fullName,
        email: input.email.toLowerCase(),
        telegramId: input.telegramId,
      };
      await tx
        .update(users)
        .set({ ...after, updatedAt: new Date() })
        .where(eq(users.id, id));
      const changes: Record<string, { old: unknown; new: unknown }> = {};
      for (const key of ["fullName", "email", "telegramId"] as const) {
        if (before[key] !== after[key]) {
          changes[key] = { old: before[key], new: after[key] };
        }
      }
      if (Object.keys(changes).length > 0) {
        await audit(tx, {
          actorId,
          action: "teacher.update",
          targetType: "user",
          targetId: id,
          details: { fullName: after.fullName, changes },
        });
      }
    });
  } catch (e) {
    conflict(e);
  }
}

/** Block (and log out everywhere) or unblock. Data is never deleted. */
export async function setTeacherDisabled(
  id: string,
  disabled: boolean,
  actorId: string | null = null
): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await tx
      .update(users)
      .set({ disabledAt: disabled ? new Date() : null, updatedAt: new Date() })
      .where(and(eq(users.id, id), eq(users.isTeacher, true)))
      .returning({ id: users.id, fullName: users.fullName });
    if (rows.length === 0) throw new Error("O'qituvchi topilmadi");
    await audit(tx, {
      actorId,
      action: disabled ? "teacher.block" : "teacher.unblock",
      targetType: "user",
      targetId: id,
      details: { fullName: rows[0]!.fullName },
    });
    if (disabled) await tx.delete(sessions).where(eq(sessions.userId, id));
  });
}
