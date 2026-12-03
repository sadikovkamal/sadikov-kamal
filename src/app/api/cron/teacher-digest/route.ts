import { NextResponse } from "next/server";
import { sendTeacherDigests } from "@/lib/courses/notifications";
import { verifyCron } from "../_helpers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Daily: one "yangi yechimlar" digest per teacher who opted in. */
export async function GET(request: Request) {
  const unauthorized = verifyCron(request);
  if (unauthorized) return unauthorized;
  try {
    const sent = await sendTeacherDigests();
    return NextResponse.json({ ok: true, job: "teacher-digest", sent });
  } catch (e) {
    console.error("[cron] teacher-digest failed:", e);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error" },
      { status: 500 }
    );
  }
}
