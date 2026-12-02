import { NextResponse } from "next/server";
import { requireTelegramUser } from "@/lib/telegram/request";
import { notify } from "@/lib/telegram/notify";
import {
  addStudent,
  studentInputSchema,
  StudentConflictError,
  welcomeText,
} from "@/lib/students/mutations";
import { listStudents } from "@/lib/students/queries";

const noStore = { "Cache-Control": "no-store" };

/** Teacher's group in the Mini App. */
export async function GET(request: Request) {
  const auth = await requireTelegramUser(request, "teacher");
  if (!auth.ok) return auth.response;
  const students = await listStudents(auth.account.id);
  return NextResponse.json({ students }, { headers: noStore });
}

/** Add a student by Telegram ID + name. */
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
  try {
    await addStudent(auth.account.id, parsed.data);
  } catch (e) {
    if (e instanceof StudentConflictError) {
      return NextResponse.json({ error: e.message }, { status: 409 });
    }
    throw e;
  }
  await notify(parsed.data.telegramId, welcomeText(auth.account.fullName));
  return NextResponse.json({ ok: true }, { headers: noStore });
}
