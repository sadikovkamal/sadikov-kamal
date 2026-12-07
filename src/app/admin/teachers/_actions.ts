"use server";

import { z } from "zod";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import {
  requireAdminWrite,
  findViewableTeacher,
  VIEW_AS_COOKIE,
} from "@/lib/auth/scope";
import {
  createTeacher,
  updateTeacher,
  setTeacherDisabled,
  TeacherConflictError,
} from "@/lib/teachers/mutations";
import { createPasswordToken } from "@/lib/teachers/password-tokens";
import { notify } from "@/lib/telegram/notify";
import { audit } from "@/lib/audit";
import { db } from "@/db";

const idSchema = z.string().uuid();

const teacherSchema = z.object({
  fullName: z.string().trim().min(1, "Ismni kiriting").max(100),
  email: z.string().trim().toLowerCase().email("Email formati noto'g'ri"),
  // Optional; Telegram user ids are positive integers well below 2^53.
  telegramId: z
    .string()
    .trim()
    .regex(/^\d{0,15}$/, "Telegram ID faqat raqamlardan iborat")
    .transform((v) => (v === "" ? null : Number(v))),
});

export type TeacherActionResult = { error: string } | { success: true };
/**
 * `path` is `/set-password#token=…`, shown once; the client prefixes its
 * origin. The token sits in the fragment, which browsers never send to a
 * server (no access logs, proxies or Referer headers).
 */
export type LinkActionResult = { error: string } | { success: true; path: string };

const linkPath = (token: string) =>
  `/set-password#token=${encodeURIComponent(token)}`;

/** 4.3.6: the bot also delivers the link when the teacher has a Telegram ID. */
async function sendLinkViaBot(telegramId: number | null, path: string) {
  const appUrl = process.env.APP_URL?.replace(/\/$/, "");
  if (!telegramId || !appUrl) return;
  await notify(
    telegramId,
    `Sadikov Kamal platformasida parol o'rnatish havolasi (24 soat amal qiladi, ` +
      `bir marta ishlaydi):\n${appUrl}${path}`
  );
}

function friendly(e: unknown, fallback: string): string {
  if (e instanceof TeacherConflictError) return e.message;
  console.error("[teachers]", e);
  return fallback;
}

export async function createTeacherAction(raw: unknown): Promise<LinkActionResult> {
  const admin = await requireAdminWrite();
  const parsed = teacherSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  }
  try {
    const { token } = await createTeacher(parsed.data, admin.id);
    await sendLinkViaBot(parsed.data.telegramId, linkPath(token));
    revalidatePath("/admin/teachers");
    return { success: true, path: linkPath(token) };
  } catch (e) {
    return { error: friendly(e, "O'qituvchini qo'shib bo'lmadi") };
  }
}

export async function updateTeacherAction(
  id: string,
  raw: unknown
): Promise<TeacherActionResult> {
  const admin = await requireAdminWrite();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  const parsed = teacherSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  }
  try {
    await updateTeacher(id, parsed.data, admin.id);
  } catch (e) {
    return { error: friendly(e, "Saqlash muvaffaqiyatsiz tugadi") };
  }
  revalidatePath("/admin/teachers");
  return { success: true };
}

/** "Parolni tiklash": a fresh 24h link; older links stop working. */
export async function resetTeacherPasswordAction(id: string): Promise<LinkActionResult> {
  const admin = await requireAdminWrite();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  const teacher = await findViewableTeacher(id);
  if (!teacher) return { error: "O'qituvchi topilmadi yoki bloklangan" };
  const token = await createPasswordToken(id, "reset");
  // The link is shown to the admin, who could use it to take the account
  // over — so issuing one always leaves a trace.
  await audit(db, {
    actorId: admin.id,
    action: "teacher.reset_password",
    targetType: "user",
    targetId: id,
    details: { fullName: teacher.fullName },
  });
  await sendLinkViaBot(teacher.telegramId, linkPath(token));
  return { success: true, path: linkPath(token) };
}

export async function setTeacherDisabledAction(
  id: string,
  disabled: boolean
): Promise<TeacherActionResult> {
  const admin = await requireAdminWrite();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  if (id === admin.id) return { error: "O'zingizni bloklay olmaysiz" };
  try {
    await setTeacherDisabled(id, disabled, admin.id);
  } catch (e) {
    return { error: friendly(e, "Holatni o'zgartirib bo'lmadi") };
  }
  revalidatePath("/admin/teachers");
  return { success: true };
}

const viewCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

/** Open a teacher's panel read-only ("Ko'rish"). */
export async function startViewAsAction(id: string): Promise<TeacherActionResult> {
  const admin = await requireRole("admin");
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  const teacher = await findViewableTeacher(id);
  if (!teacher) {
    return { error: "O'qituvchi topilmadi yoki bloklangan" };
  }
  await audit(db, {
    actorId: admin.id,
    action: "view_as.start",
    targetType: "user",
    targetId: id,
    details: { fullName: teacher.fullName },
  });
  (await cookies()).set(VIEW_AS_COOKIE, id, viewCookie);
  redirect("/admin");
}

export async function stopViewAsAction(): Promise<void> {
  (await cookies()).delete({ name: VIEW_AS_COOKIE, ...viewCookie });
  redirect("/admin/teachers");
}
