import { NextResponse } from "next/server";
import { rateLimited, requireTelegramUser } from "@/lib/telegram/request";
import type { LimitName } from "@/lib/rate-limit";
import { StudentStepError } from "@/lib/courses/student";

export const noStore = { "Cache-Control": "no-store" };

/**
 * Run a student Mini App handler: initData + student role first, then
 * `fn`; a StudentStepError becomes its status with the message as `error`.
 */
export async function asStudent(
  request: Request,
  fn: (studentId: string) => Promise<unknown>,
  /** Extra per-student limit for costly writes (answers, uploads). */
  limit?: LimitName
): Promise<NextResponse> {
  const auth = await requireTelegramUser(request, "student");
  if (!auth.ok) return auth.response;
  if (limit) {
    const limited = await rateLimited(limit, auth.account.id);
    if (limited) return limited;
  }
  try {
    return NextResponse.json(await fn(auth.account.id), { headers: noStore });
  } catch (e) {
    if (e instanceof StudentStepError) {
      return NextResponse.json({ error: e.message }, { status: e.status, headers: noStore });
    }
    throw e;
  }
}
