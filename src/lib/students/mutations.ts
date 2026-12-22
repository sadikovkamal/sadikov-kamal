import "server-only";

import { randomBytes } from "crypto";
import { z } from "zod";
import { and, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courseEnrollments,
  courses,
  invites,
  studentRequests,
  students,
  teacherStudents,
  users,
} from "@/db/schema";
import { upsertEnrollment } from "@/lib/courses/mutations";
import { TOKEN } from "@/lib/sales/links";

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
  `Kurslaringiz shu bot ilovasida ochiladi.`;

/** Duplicate add → message the teacher sees. */
export class StudentConflictError extends Error {}

/** Telegram profile fields we keep on `students`. */
export interface TelegramProfile {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

/**
 * Every Telegram account that opens the Mini App or starts the bot gets a
 * row: anyone may buy a course or be named a mentor. Returns its id; a
 * known account costs one read, a write only when the profile changed.
 */
export async function ensureStudent(profile: TelegramProfile): Promise<string> {
  const [row] = await db
    .select({
      id: students.id,
      first: students.firstName,
      last: students.lastName,
      username: students.tgUsername,
    })
    .from(students)
    .where(eq(students.telegramId, profile.id));
  const same =
    row &&
    row.first === profile.first_name &&
    row.last === (profile.last_name ?? null) &&
    row.username === (profile.username ?? null);
  return same ? row.id : upsertStudent(db, profile.id, profile);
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

/** Bot message asking the student to confirm a teacher's request. */
export const requestText = (teacherName: string) =>
  `${teacherName} sizni o'quvchilari ro'yxatiga qo'shmoqchi. ` +
  `Rozi bo'lsangiz, ilovani ochib tasdiqlang.`;

/**
 * Teacher adds a Telegram ID: nothing is linked yet — the student gets a
 * request to accept in the Mini App (so a mistyped or foreign ID never
 * shows the teacher someone else's name and username). Asking again
 * refreshes the typed name. Throws StudentConflictError when the account
 * is already in the group.
 */
export async function requestStudent(
  ownerId: string,
  input: { telegramId: number; fullName: string }
): Promise<void> {
  const [member] = await db
    .select({ id: students.id })
    .from(students)
    .innerJoin(teacherStudents, eq(teacherStudents.studentId, students.id))
    .where(
      and(
        eq(students.telegramId, input.telegramId),
        eq(teacherStudents.teacherId, ownerId),
        isNull(teacherStudents.removedAt)
      )
    )
    .limit(1);
  if (member) throw new StudentConflictError("Bu o'quvchi allaqachon guruhingizda");
  await db
    .insert(studentRequests)
    .values({ teacherId: ownerId, telegramId: input.telegramId, fullName: input.fullName })
    .onConflictDoUpdate({
      target: [studentRequests.teacherId, studentRequests.telegramId],
      set: { fullName: input.fullName, createdAt: new Date() },
    });
}

/** Teacher withdraws a request that wasn't answered yet. */
export async function cancelStudentRequest(ownerId: string, requestId: string): Promise<void> {
  const rows = await db
    .delete(studentRequests)
    .where(and(eq(studentRequests.id, requestId), eq(studentRequests.teacherId, ownerId)))
    .returning({ id: studentRequests.id });
  if (rows.length === 0) throw new Error("So'rov topilmadi");
}

/**
 * Student answers a request (Mini App). Accept links them to the group
 * under the teacher's typed name; either way the request is gone. Null
 * when it isn't theirs or no longer exists (or the teacher is blocked).
 */
export async function answerStudentRequest(
  requestId: string,
  user: TelegramProfile,
  accept: boolean
): Promise<{ teacherName: string } | null> {
  return db.transaction(async (tx) => {
    const [req] = await tx
      .delete(studentRequests)
      .where(and(eq(studentRequests.id, requestId), eq(studentRequests.telegramId, user.id)))
      .returning();
    if (!req) return null;
    const [teacher] = await tx
      .select({ fullName: users.fullName })
      .from(users)
      .where(and(eq(users.id, req.teacherId), isNull(users.disabledAt)));
    if (!teacher) return null;
    if (accept) {
      const studentId = await upsertStudent(tx, user.id, user);
      await tx
        .insert(teacherStudents)
        .values({ teacherId: req.teacherId, studentId, fullName: req.fullName })
        .onConflictDoUpdate({
          target: [teacherStudents.teacherId, teacherStudents.studentId],
          set: { fullName: req.fullName, removedAt: null, updatedAt: new Date() },
        });
    }
    return { teacherName: teacher.fullName };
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

/**
 * Remove from the group and from the teacher's courses. The rows stay
 * (removed_at) for history.
 */
export async function removeStudent(ownerId: string, studentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await tx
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
    await tx
      .update(courseEnrollments)
      .set({ removedAt: new Date() })
      .where(
        and(
          eq(courseEnrollments.studentId, studentId),
          isNull(courseEnrollments.removedAt),
          inArray(
            courseEnrollments.courseId,
            tx.select({ id: courses.id }).from(courses).where(eq(courses.ownerId, ownerId))
          )
        )
      );
  });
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

/** The user blocked the bot (webhook my_chat_member → "kicked"). */
export async function markBotBlocked(telegramId: number): Promise<void> {
  const now = new Date();
  await db
    .update(students)
    .set({ botBlockedAt: now, updatedAt: now })
    .where(eq(students.telegramId, telegramId));
}

// ---- invites ---------------------------------------------------------------


/** Group invite, or a course invite when `courseId` (the owner's) is given. */
export async function createInvite(
  ownerId: string,
  input: { days: number; maxUses: number; courseId?: string }
): Promise<string> {
  if (input.courseId) {
    const [own] = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.id, input.courseId), eq(courses.ownerId, ownerId)));
    if (!own) throw new Error("Kurs topilmadi");
  }
  const token = randomBytes(16).toString("base64url");
  await db.insert(invites).values({
    token,
    teacherId: ownerId,
    courseId: input.courseId ?? null,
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
  | {
      ok: true;
      teacherId: string;
      teacherName: string;
      studentId: string;
      /** Something changed (new group member and/or new course enrollment). */
      joined: boolean;
      /** The student wasn't in the teacher's group before this call. */
      newMember: boolean;
    }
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
  if (!TOKEN.test(token)) return { ok: false, reason: "invalid" };
  const [row] = await db
    .select({ invite: invites, teacherName: users.fullName })
    .from(invites)
    .innerJoin(users, eq(users.id, invites.teacherId))
    // A blocked teacher's links stop working.
    .where(and(eq(invites.token, token), isNull(users.disabledAt)))
    .limit(1);
  if (!row) return { ok: false, reason: "invalid" };
  const { invite, teacherName } = row;
  const joinedAs = (studentId: string, joined: boolean, newMember = joined) =>
    ({ ok: true, teacherId: invite.teacherId, teacherName, studentId, joined, newMember }) as const;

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
  // A course invite still has work to do for a group member not yet in
  // that course: it goes through the claim below (and uses one use).
  const done =
    existing &&
    (!invite.courseId ||
      (
        await db
          .select({ id: courseEnrollments.studentId })
          .from(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.courseId, invite.courseId),
              eq(courseEnrollments.studentId, existing.studentId),
              isNull(courseEnrollments.removedAt)
            )
          )
      ).length > 0);
  if (existing && done) return joinedAs(existing.studentId, false);
  type Outcome = { studentId: string; joined: boolean; newMember: boolean };

  const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ").slice(0, 100);
  try {
    const out = await db.transaction(async (tx): Promise<Outcome> => {
      // Parallel opens of the same link by one account (double tap, reload)
      // queue here; the second one then sees the first one's rows and
      // uses nothing.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`invite:${invite.teacherId}:${user.id}`}, 0))`
      );
      const [member] = await tx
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
      if (member) {
        const enrolled =
          !invite.courseId ||
          (
            await tx
              .select({ id: courseEnrollments.studentId })
              .from(courseEnrollments)
              .where(
                and(
                  eq(courseEnrollments.courseId, invite.courseId),
                  eq(courseEnrollments.studentId, member.studentId),
                  isNull(courseEnrollments.removedAt)
                )
              )
          ).length > 0;
        if (enrolled) return { studentId: member.studentId, joined: false, newMember: false };
      }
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
      if (invite.courseId) await upsertEnrollment(tx, invite.courseId, id);
      return { studentId: id, joined: true, newMember: !member };
    });
    return joinedAs(out.studentId, out.joined, out.newMember);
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
