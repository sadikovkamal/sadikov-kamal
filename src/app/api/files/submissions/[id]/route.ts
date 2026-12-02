import { NextResponse } from "next/server";
import { getSessionCookie } from "@/lib/auth/cookies";
import { validateSessionToken } from "@/lib/auth/sessions";
import { submissionImageFor } from "@/lib/courses/student";
import { findTelegramRoles } from "@/lib/students/queries";
import { submissionsBucket } from "@/lib/storage/submissions-bucket";
import { requireTelegramInitData } from "@/lib/telegram/request";

/**
 * A student's solution photo from the PRIVATE bucket. Mini App callers
 * send `Authorization: tma <initData>` (the student who sent it, or the
 * course's teacher); the web panel uses its session cookie (the course's
 * teacher or an admin). Anyone else gets 404, so ids reveal nothing.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let viewer: Parameters<typeof submissionImageFor>[1];
  if (request.headers.get("authorization")?.startsWith("tma ")) {
    const auth = await requireTelegramInitData(request);
    if (!auth.ok) return auth.response;
    const roles = await findTelegramRoles(auth.data.user.id);
    viewer = { studentId: roles.student?.id, teacherId: roles.teacher?.id };
  } else {
    // getCurrentUser() minus its next/navigation import (keeps the smoke runnable).
    const token = await getSessionCookie();
    const user = token ? (await validateSessionToken(token))?.user : null;
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    viewer = { teacherId: user.isTeacher ? user.id : null, admin: user.isAdmin };
  }

  const image = await submissionImageFor(id, viewer);
  const object = image && (await submissionsBucket().get(image.storageKey));
  if (!image || !object) return NextResponse.json({ error: "Topilmadi" }, { status: 404 });
  return new Response(object.body, {
    headers: {
      "Content-Type": image.contentType,
      "Cache-Control": "private, max-age=600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
