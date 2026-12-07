"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import {
  consumePasswordToken,
  findValidPasswordToken,
  MIN_PASSWORD_LENGTH,
} from "@/lib/teachers/password-tokens";

const schema = z
  .object({
    token: z.string().min(1).max(200),
    password: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Parol kamida ${MIN_PASSWORD_LENGTH} belgidan iborat bo'lsin`)
      .max(200),
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, {
    message: "Parollar bir xil emas",
  });

export async function setPasswordAction(
  formData: FormData
): Promise<{ error: string } | void> {
  const parsed = schema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  }
  const ok = await consumePasswordToken(parsed.data.token, parsed.data.password);
  // Same message for unknown / used / expired — no token oracle.
  if (!ok) return { error: "Havola yaroqsiz yoki muddati o'tgan" };
  redirect("/login?password=set");
}

/**
 * Who the link is for (shown above the form), or null when it is unknown,
 * used or expired. The token arrives from the URL fragment, read on the
 * client, so it never shows up in a request line.
 */
export async function checkPasswordTokenAction(
  token: unknown
): Promise<{ fullName: string; email: string } | null> {
  if (typeof token !== "string" || !token || token.length > 200) return null;
  const valid = await findValidPasswordToken(token);
  return valid ? { fullName: valid.fullName, email: valid.email } : null;
}
