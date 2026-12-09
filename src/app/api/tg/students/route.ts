import { NextResponse } from "next/server";
import { rateLimited, requireTelegramUser } from "@/lib/telegram/request";
import { appButton, notify } from "@/lib/telegram/notify";
import {
  requestStudent,
  requestText,
  studentInputSchema,
  StudentConflictError,
} from "@/lib/students/mutations";
import { listStudentRequests, listStudents } from "@/lib/students/queries";

const noStore = { "Cache-Control": "no-store" };

/** Teacher's group in the Mini App. */
export async function GET(request: Request) {
  const auth = await requireTelegramUser(request, "teacher");
  if (!auth.ok) return auth.response;
  const [students, requests] = await Promise.all([
    listStudents(auth.account.id),
    listStudentRequests(auth.account.id),
  ]);
  return NextResponse.json({ students, requests }, { headers: noStore });
}

/** Ask a Telegram ID to join the group (the student confirms in the app). */
export async function POST(request: Request) {
  const auth = await requireTelegramUser(request, "teacher");
  if (!auth.ok) return auth.response;
  const parsed = studentInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" },
      { status: 400 }
    );
  }
  // Same budget as the web panel: every request makes the bot message
  // that Telegram account.
  const limited = await rateLimited("addStudent", auth.account.id);
  if (limited) return limited;
  try {
    await requestStudent(auth.account.id, parsed.data);
  } catch (e) {
    if (e instanceof StudentConflictError) {
      return NextResponse.json({ error: e.message }, { status: 409 });
    }
    throw e;
  }
  await notify(
    parsed.data.telegramId,
    requestText(auth.account.fullName),
    appButton("Tasdiqlash", "/tg")
  );
  return NextResponse.json({ ok: true }, { headers: noStore });
}
