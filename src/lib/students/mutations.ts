import "server-only";

import { randomBytes } from "crypto";
import { z } from "zod";
import { and, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { invites, students, teacherStudents, users } from "@/db/schema";

/** Add / rename form (web panel and Mini App). */
export const studentInputSchema = z.object({
  fullName: z.string().trim().min(1, "Ismni kiriting").max(100),
  // Telegram user ids are positive integers well below 2^53.
  telegramId: z
    .string()
    .trim()
    .regex(/^\d{1,15}$/, "Telegram ID faqat raqamlardan iborat")
    .transform(Number)
    .refine((n) => n > 0, "Telegram ID noto'g'ri"),
});

/** Bot greeting after joining a teacher's group (by ID or invite). */
export const welcomeText = (teacherName: string) =>
  `Siz ${teacherName} o'quvchilari ro'yxatiga qo'shildingiz. ` +
  `Darslar va topshiriqlar shu bot orqali keladi.`;

/** Duplicate add → message the teacher sees. */
export class StudentConflictError extends Error {}

/** Telegram profile fields we keep on `students`. */
export interface TelegramProfile {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

/** Insert the student row if missing; returns its id. */
async function upsertStudent(
  tx: Pick<typeof db, "insert">,
  telegramId: number,
  profile?: TelegramProfile
): Promise<string> {
  const fields = profile && {
    firstName: profile.first_name,
    lastName: profile.last_name ?? null,
    tgUsername: profile.username ?? null,
  };
  const [row] = await tx
    .insert(students)
    .values({ telegramId, ...fields })
    .onConflictDoUpdate({
      target: students.telegramId,
      // No-op update when there's no profile, so RETURNING still yields the id.
      set: fields ? { ...fields, updatedAt: new Date() } : { telegramId },
    })
    .returning({ id: students.id });
  return row!.id;
}

/**
 * Link a student (by Telegram id) to the teacher's group. Re-adding a
 * removed student restores the link with the new name; adding one who
 * is already in the group throws StudentConflictError.
 */
export async function addStudent(
  ownerId: string,
  input: { telegramId: number; fullName: string }
): Promise<string> {
  return db.transaction(async (tx) => {
    const studentId = await upsertStudent(tx, input.telegramId);
    const [linked] = await tx
      .insert(teacherStudents)
      .values({ teacherId: ownerId, studentId, fullName: input.fullName })
      .onConflictDoUpdate({
        target: [teacherStudents.teacherId, teacherStudents.studentId],
        set: { fullName: input.fullName, removedAt: null, updatedAt: new Date() },
        setWhere: isNotNull(teacherStudents.removedAt),
      })
      .returning({ studentId: teacherStudents.studentId });
    if (!linked) throw new StudentConflictError("Bu o'quvchi allaqachon guruhingizda");
    return studentId;
  });
}

export async function renameStudent(
  ownerId: string,
  studentId: string,
  fullName: string
): Promise<void> {
  const rows = await db
    .update(teacherStudents)
    .set({ fullName, updatedAt: new Date() })
    .where(
      and(
        eq(teacherStudents.teacherId, ownerId),
        eq(teacherStudents.studentId, studentId),
        isNull(teacherStudents.removedAt)
      )
    )
    .returning({ studentId: teacherStudents.studentId });
  if (rows.length === 0) throw new Error("O'quvchi topilmadi");
}

/** Remove from the group. The link row stays (removed_at) for history. */
export async function removeStudent(ownerId: string, studentId: string): Promise<void> {
  const rows = await db
    .update(teacherStudents)
    .set({ removedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(teacherStudents.teacherId, ownerId),
        eq(teacherStudents.studentId, studentId),
        isNull(teacherStudents.removedAt)
      )
    )
    .returning({ studentId: teacherStudents.studentId });
  if (rows.length === 0) throw new Error("O'quvchi topilmadi");
}

/** Webhook /start or Mini App with write access: the bot can reach them. */
export async function markBotStarted(telegramId: number): Promise<void> {
  await db
    .update(students)
    .set({
      botStartedAt: sql`coalesce(${students.botStartedAt}, now())`,
      botBlockedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(students.telegramId, telegramId));
}

// ---- invites ---------------------------------------------------------------

/** start_param allows [A-Za-z0-9_-]{1,64}; 16 random bytes → 22 chars. */
export const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

export async function createInvite(
  ownerId: string,
  input: { days: number; maxUses: number }
): Promise<string> {
  const token = randomBytes(16).toString("base64url");
  await db.insert(invites).values({
    token,
    teacherId: ownerId,
    expiresAt: new Date(Date.now() + input.days * 24 * 60 * 60 * 1000),
    maxUses: input.maxUses,
  });
  return token;
}

export async function revokeInvite(ownerId: string, inviteId: string): Promise<void> {
  const rows = await db
    .update(invites)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(invites.id, inviteId), eq(invites.teacherId, ownerId), isNull(invites.revokedAt))
    )
    .returning({ id: invites.id });
  if (rows.length === 0) throw new Error("Havola topilmadi");
}

export type RedeemResult =
  | { ok: true; teacherId: string; teacherName: string; studentId: string; joined: boolean }
  | { ok: false; reason: "invalid" | "expired" | "revoked" | "used_up" };

class InviteUnavailable extends Error {}

/**
 * Join the invite's teacher group as `user` (from verified initData).
 * Idempotent: a student already in the group gets `joined: false` and
 * uses nothing. Otherwise one use is claimed with a conditional UPDATE
 * (`use_count < max_uses`), so parallel redemptions can't exceed
 * max_uses; student + link are written in the same transaction.
 */
export async function redeemInvite(
  token: string,
  user: TelegramProfile
): Promise<RedeemResult> {
  if (!INVITE_TOKEN_RE.test(token)) return { ok: false, reason: "invalid" };
  const [row] = await db
    .select({ invite: invites, teacherName: users.fullName })
    .from(invites)
    .innerJoin(users, eq(users.id, invites.teacherId))
    // A blocked teacher's links stop working.
    .where(and(eq(invites.token, token), isNull(users.disabledAt)))
    .limit(1);
  if (!row) return { ok: false, reason: "invalid" };
  const { invite, teacherName } = row;
  const joinedAs = (studentId: string, joined: boolean) =>
    ({ ok: true, teacherId: invite.teacherId, teacherName, studentId, joined }) as const;

  const [existing] = await db
    .select({ studentId: students.id })
    .from(students)
    .innerJoin(teacherStudents, eq(teacherStudents.studentId, students.id))
    .where(
      and(
        eq(students.telegramId, user.id),
        eq(teacherStudents.teacherId, invite.teacherId),
        isNull(teacherStudents.removedAt)
      )
    )
    .limit(1);
  if (existing) return joinedAs(existing.studentId, false);

  const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ").slice(0, 100);
  try {
    const studentId = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(invites)
        .set({ useCount: sql`${invites.useCount} + 1` })
        .where(
          and(
            eq(invites.id, invite.id),
            isNull(invites.revokedAt),
            gt(invites.expiresAt, new Date()),
            lt(invites.useCount, invites.maxUses)
          )
        )
        .returning({ id: invites.id });
      if (!claimed) throw new InviteUnavailable();
      const id = await upsertStudent(tx, user.id, user);
      await tx
        .insert(teacherStudents)
        .values({ teacherId: invite.teacherId, studentId: id, fullName })
        .onConflictDoUpdate({
          target: [teacherStudents.teacherId, teacherStudents.studentId],
          // Re-join after removal keeps the teacher's earlier name for them.
          set: { removedAt: null, updatedAt: new Date() },
        });
      return id;
    });
    return joinedAs(studentId, true);
  } catch (e) {
    if (!(e instanceof InviteUnavailable)) throw e;
    // Re-read: tell the student why (state may have changed meanwhile).
    const [now] = await db.select().from(invites).where(eq(invites.id, invite.id));
    const reason = now?.revokedAt
      ? "revoked"
      : now && now.expiresAt <= new Date()
        ? "expired"
        : "used_up";
    return { ok: false, reason };
  }
}
