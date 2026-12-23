import "server-only";

import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { audit } from "@/lib/audit";

/** The admin's own account (/admin/settings). */

export const MIN_PASSWORD_LENGTH = 12;
/** Same cost factor as login / seeds. */
export const BCRYPT_COST = 12;

/** Refusal with a message for the admin. */
export class AccountError extends Error {}

export async function updateProfile(
  userId: string,
  input: { fullName: string; email: string; telegramId: number | null }
): Promise<void> {
  const email = input.email.toLowerCase();
  try {
    await db.transaction(async (tx) => {
      // A former teacher account may still hold this Telegram id.
      if (input.telegramId !== null) {
        await tx
          .update(users)
          .set({ telegramId: null })
          .where(and(eq(users.telegramId, input.telegramId), eq(users.isAdmin, false)));
      }
      const [before] = await tx
        .select({ fullName: users.fullName, email: users.email, telegramId: users.telegramId })
        .from(users)
        .where(eq(users.id, userId))
        .for("update");
      await tx
        .update(users)
        .set({ fullName: input.fullName, email, telegramId: input.telegramId, updatedAt: new Date() })
        .where(eq(users.id, userId));
      await audit(tx, {
        actorId: userId,
        action: "account.update",
        targetType: "user",
        targetId: userId,
        details: { from: before, to: { ...input, email } },
      });
    });
  } catch (e) {
    const pg = ((e as { cause?: unknown }).cause ?? e) as { code?: string };
    if (pg.code === "23505") throw new AccountError("Bu email boshqa (eski) hisobda band");
    throw e;
  }
}

/** Checks the current password; every session is closed afterwards. */
export async function changePassword(userId: string, current: string, next: string): Promise<void> {
  if (next.length < MIN_PASSWORD_LENGTH) {
    throw new AccountError(`Yangi parol kamida ${MIN_PASSWORD_LENGTH} belgi bo'lsin`);
  }
  // bcrypt reads only the first 72 bytes.
  if (new TextEncoder().encode(next).length > 72) throw new AccountError("Parol juda uzun");
  const [u] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, userId));
  if (!u || !(await bcrypt.compare(current, u.hash))) throw new AccountError("Joriy parol noto'g'ri");
  const passwordHash = await bcrypt.hash(next, BCRYPT_COST);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await audit(tx, { actorId: userId, action: "account.password", targetType: "user", targetId: userId });
  });
}
