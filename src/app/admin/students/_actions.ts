"use server";

import { hitRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getOwnerScope, requireWriteOwner } from "@/lib/auth/scope";
import { appButton, notify } from "@/lib/telegram/notify";
import {
  cancelStudentRequest,
  createInvite,
  removeStudent,
  renameStudent,
  requestStudent,
  requestText,
  revokeInvite,
  studentInputSchema,
  StudentConflictError,
} from "@/lib/students/mutations";
import { inviteUrl } from "@/lib/students/queries";

const idSchema = z.string().uuid();
const nameSchema = studentInputSchema.shape.fullName;
const inviteSchema = z.object({
  days: z.coerce.number().int().min(1, "Kamida 1 kun").max(90, "Ko'pi bilan 90 kun"),
  maxUses: z.coerce.number().int().min(1, "Kamida 1 marta").max(500, "Ko'pi bilan 500 marta"),
  // Course invite (Phase 5.3.3): redeeming also enrolls in this course.
  courseId: z.string().uuid().optional(),
});

export type ActionResult = { error: string } | { success: true };

function friendly(e: unknown, fallback: string): string {
  if (e instanceof StudentConflictError) return e.message;
  console.error("[students]", e);
  return fallback;
}

export async function addStudentAction(raw: unknown): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = studentInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  }
  if ((await hitRateLimit("addStudent", ownerId)) !== null) {
    return { error: RATE_LIMIT_MESSAGE };
  }
  try {
    await requestStudent(ownerId, parsed.data);
  } catch (e) {
    return { error: friendly(e, "So'rov yuborib bo'lmadi") };
  }
  const { user } = await getOwnerScope();
  await notify(parsed.data.telegramId, requestText(user.fullName), appButton("Tasdiqlash", "/tg"));
  revalidatePath("/admin/students");
  return { success: true };
}

export async function cancelStudentRequestAction(requestId: string): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(requestId).success) return { error: "Noto'g'ri identifikator" };
  try {
    await cancelStudentRequest(ownerId, requestId);
  } catch (e) {
    return { error: friendly(e, "So'rovni bekor qilib bo'lmadi") };
  }
  revalidatePath("/admin/students");
  return { success: true };
}

export async function renameStudentAction(
  studentId: string,
  fullName: unknown
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(studentId).success) return { error: "Noto'g'ri identifikator" };
  const parsed = nameSchema.safeParse(fullName);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  }
  try {
    await renameStudent(ownerId, studentId, parsed.data);
  } catch (e) {
    return { error: friendly(e, "Saqlash muvaffaqiyatsiz tugadi") };
  }
  revalidatePath("/admin/students");
  return { success: true };
}

export async function removeStudentAction(studentId: string): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(studentId).success) return { error: "Noto'g'ri identifikator" };
  try {
    await removeStudent(ownerId, studentId);
  } catch (e) {
    return { error: friendly(e, "O'quvchini chiqarib bo'lmadi") };
  }
  revalidatePath("/admin/students");
  revalidatePath("/admin/courses", "layout");
  return { success: true };
}

export async function createInviteAction(raw: unknown): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = inviteSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  }
  if (!inviteUrl("x")) return { error: "TELEGRAM_BOT_USERNAME sozlanmagan" };
  try {
    await createInvite(ownerId, parsed.data);
  } catch (e) {
    return { error: friendly(e, "Havolani yaratib bo'lmadi") };
  }
  revalidatePath("/admin/students");
  revalidatePath("/admin/courses", "layout");
  return { success: true };
}

export async function revokeInviteAction(id: string): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  try {
    await revokeInvite(ownerId, id);
  } catch (e) {
    return { error: friendly(e, "Havolani bekor qilib bo'lmadi") };
  }
  revalidatePath("/admin/students");
  revalidatePath("/admin/courses", "layout");
  return { success: true };
}
