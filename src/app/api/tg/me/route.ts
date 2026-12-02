import { NextResponse } from "next/server";
import { requireTelegramInitData } from "@/lib/telegram/request";

/** Who is this Mini App user? No DB yet: Phase 4.1.4 adds the role lookup. */
export async function GET(request: Request) {
  const auth = await requireTelegramInitData(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json(
    { telegramId: auth.data.user.id, firstName: auth.data.user.first_name },
    { headers: { "Cache-Control": "no-store" } }
  );
}
