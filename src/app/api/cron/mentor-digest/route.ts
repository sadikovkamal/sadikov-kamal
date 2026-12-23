import { NextResponse } from "next/server";
import { sendMentorDigests } from "@/lib/courses/notifications";
import { verifyCron } from "../_helpers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Daily: tells each mentor what their students solved in the last day. */
export async function GET(request: Request) {
  const unauthorized = verifyCron(request);
  if (unauthorized) return unauthorized;
  try {
    const sent = await sendMentorDigests();
    return NextResponse.json({ ok: true, job: "mentor-digest", sent });
  } catch (e) {
    console.error("[cron] mentor-digest failed:", e);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Unknown error" },
      { status: 500 }
    );
  }
}
