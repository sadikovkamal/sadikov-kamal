import { NextResponse } from "next/server";
import { rateLimited, requireTelegramUser } from "@/lib/telegram/request";
import type { LimitName } from "@/lib/rate-limit";
import { StudentStepError } from "@/lib/courses/student";
import { MentorError } from "@/lib/courses/mentor";
import { SaleError } from "@/lib/sales/shop";

const noStore = { "Cache-Control": "no-store" };

/**
 * Run a Mini App handler for the signed-in Telegram account (`students`
 * id). A refusal from the libs becomes its status with the message as
 * `error`.
 */
export async function asStudent(
  request: Request,
  fn: (studentId: string) => Promise<unknown>,
  /** Extra per-account limit (answers, promo codes, orders). */
  limit?: LimitName
): Promise<NextResponse> {
  const auth = await requireTelegramUser(request);
  if (!auth.ok) return auth.response;
  if (limit) {
    const limited = await rateLimited(limit, auth.studentId);
    if (limited) return limited;
  }
  try {
    return NextResponse.json(await fn(auth.studentId), { headers: noStore });
  } catch (e) {
    if (e instanceof StudentStepError || e instanceof MentorError || e instanceof SaleError) {
      return NextResponse.json({ error: e.message }, { status: e.status, headers: noStore });
    }
    throw e;
  }
}

/** The JSON body as an object; {} when it isn't one. */
export async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}
