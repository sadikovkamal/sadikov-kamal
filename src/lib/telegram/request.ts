import "server-only";

import { NextResponse } from "next/server";
import { verifyInitData, type InitDataResult } from "./init-data";

type Verified = Extract<InitDataResult, { ok: true }>;

export function telegramUnauthorized(): NextResponse {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/**
 * Verify `Authorization: tma <initData>` against TELEGRAM_BOT_TOKEN.
 * Fails closed: without the token the route answers 503, never "allow".
 * The failure reason is not echoed to the client (no validation oracle).
 *
 * Phase 4.1.4 builds `requireTelegramUser(role)` on top of this: look up
 * `users.telegram_id` / students by `data.user.id` and check `disabled_at`.
 */
export async function requireTelegramInitData(
  request: Pick<Request, "headers">
): Promise<{ ok: true; data: Verified } | { ok: false; response: NextResponse }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "TELEGRAM_BOT_TOKEN is not configured on the server" },
        { status: 503 }
      ),
    };
  }

  const auth = request.headers.get("authorization") ?? "";
  if (!auth.startsWith("tma ")) {
    return { ok: false, response: telegramUnauthorized() };
  }

  const result = await verifyInitData(auth.slice(4), token);
  if (!result.ok) return { ok: false, response: telegramUnauthorized() };
  return { ok: true, data: result };
}
