import { NextResponse } from "next/server";
import { sendDueReminders } from "@/lib/courses/notifications";
import { verifyCron } from "../_helpers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Hourly: "muddat tugashiga 1 kundan kam qoldi" to students who haven't handed in. */
export async function GET(request: Request) {
  const unauthorized = verifyCron(request);
  if (unauthorized) return unauthorized;
  try {
    const sent = await sendDueReminders();
    return NextResponse.json({ ok: true, job: "due-reminders", sent });
  } catch (e) {
    console.error("[cron] due-reminders failed:", e);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error" },
      { status: 500 }
    );
  }
}
