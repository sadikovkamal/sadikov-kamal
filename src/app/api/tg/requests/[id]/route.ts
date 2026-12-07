import { NextResponse } from "next/server";
import { requireTelegramInitData } from "@/lib/telegram/request";
import { notify } from "@/lib/telegram/notify";
import { answerStudentRequest, welcomeText } from "@/lib/students/mutations";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Student answers a teacher's add request: `{ accept: boolean }`. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireTelegramInitData(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { accept?: unknown } | null;
  if (!UUID.test(id) || typeof body?.accept !== "boolean") {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }
  const { user } = auth.data;
  const answered = await answerStudentRequest(id, user, body.accept);
  if (!answered) {
    return NextResponse.json({ error: "So'rov topilmadi yoki bekor qilingan" }, { status: 404 });
  }
  if (body.accept) await notify(user.id, welcomeText(answered.teacherName));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
