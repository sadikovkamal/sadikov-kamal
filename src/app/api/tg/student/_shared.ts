import { NextResponse } from "next/server";
import { requireTelegramUser } from "@/lib/telegram/request";
import { StudentStepError } from "@/lib/courses/student";

export const noStore = { "Cache-Control": "no-store" };

/**
 * Run a student Mini App handler: initData + student role first, then
 * `fn`; a StudentStepError becomes its status with the message as `error`.
 */
export async function asStudent(
  request: Request,
  fn: (studentId: string) => Promise<unknown>
): Promise<NextResponse> {
  const auth = await requireTelegramUser(request, "student");
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json(await fn(auth.account.id), { headers: noStore });
  } catch (e) {
    if (e instanceof StudentStepError) {
      return NextResponse.json({ error: e.message }, { status: e.status, headers: noStore });
    }
    throw e;
  }
}
