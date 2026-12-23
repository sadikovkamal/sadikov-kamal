"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearSessionCookie, requireAdmin } from "@/lib/auth";
import { AccountError, changePassword, updateProfile } from "@/lib/auth/account";
import { hitRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { setupBot } from "@/lib/telegram/bot-api";
import { saveSettings } from "@/lib/settings";

type Result = { error: string } | { success: true };

const settings = z.object({
  payment_instructions: z.string().max(1000, "To'lov yo'riqnomasi 1000 belgidan oshmasin"),
  support_contact: z.string().max(200, "Aloqa manzili 200 belgidan oshmasin"),
});

export async function saveSettingsAction(raw: unknown): Promise<Result> {
  await requireAdmin();
  const p = settings.safeParse(raw);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  await saveSettings(p.data);
  revalidatePath("/admin/settings");
  return { success: true };
}

/** Register the webhook, "/" commands, menu button and descriptions with Telegram. */
export async function setupBotAction(): Promise<Result> {
  await requireAdmin();
  const { APP_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET } = process.env;
  if (!APP_URL || !TELEGRAM_BOT_TOKEN || !TELEGRAM_WEBHOOK_SECRET) {
    return { error: "Serverda APP_URL, TELEGRAM_BOT_TOKEN yoki TELEGRAM_WEBHOOK_SECRET sozlanmagan" };
  }
  try {
    await setupBot(APP_URL, TELEGRAM_WEBHOOK_SECRET);
  } catch (e) {
    return { error: `Telegram qabul qilmadi — ${e instanceof Error ? e.message : "noma'lum xato"}` };
  }
  return { success: true };
}

const profile = z.object({
  fullName: z.string().trim().min(1, "Ismni kiriting").max(100),
  email: z.string().trim().email("Email noto'g'ri").max(200),
  telegramId: z.union([
    z.literal("").transform(() => null),
    z
      .string()
      .trim()
      .regex(/^[1-9]\d{0,14}$/, "Telegram ID faqat raqamlardan iborat")
      .transform(Number),
  ]),
});

export async function updateProfileAction(raw: unknown): Promise<Result> {
  const user = await requireAdmin();
  const p = profile.safeParse(raw);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  try {
    await updateProfile(user.id, p.data);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin", "layout");
  return { success: true };
}

export async function changePasswordAction(raw: unknown): Promise<Result> {
  const user = await requireAdmin();
  const p = z.object({ current: z.string().max(200), next: z.string().max(200) }).safeParse(raw);
  if (!p.success) return { error: "Noto'g'ri ma'lumot" };
  // A stolen session must not be able to guess the current password.
  if ((await hitRateLimit("password", user.id)) !== null) return { error: RATE_LIMIT_MESSAGE };
  try {
    await changePassword(user.id, p.data.current, p.data.next);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    throw e;
  }
  await clearSessionCookie();
  redirect("/login?password=changed");
}
