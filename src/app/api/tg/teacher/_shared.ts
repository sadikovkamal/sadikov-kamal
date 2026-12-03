import { NextResponse } from "next/server";
import { requireTelegramUser } from "@/lib/telegram/request";
import { GradingError } from "@/lib/courses/grading";

export const noStore = { "Cache-Control": "no-store" };

/**
 * Run a teacher Mini App handler: initData + active teacher first, then
 * `fn` with their users id (always their own data, no view mode); a
 * GradingError becomes its status with the message as `error`.
 */
export async function asTeacher(
  request: Request,
  fn: (teacherId: string) => Promise<unknown>
): Promise<NextResponse> {
  const auth = await requireTelegramUser(request, "teacher");
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json(await fn(auth.account.id), { headers: noStore });
  } catch (e) {
    if (e instanceof GradingError) {
      return NextResponse.json({ error: e.message }, { status: e.status, headers: noStore });
    }
    throw e;
  }
}
