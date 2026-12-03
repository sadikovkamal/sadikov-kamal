import "server-only";

import { NextResponse } from "next/server";
import { findTelegramRoles, type TelegramRoles } from "@/lib/students/queries";
import { hitRateLimit, RATE_LIMIT_MESSAGE, type LimitName } from "@/lib/rate-limit";
import { verifyInitData, type InitDataResult } from "./init-data";

type Verified = Extract<InitDataResult, { ok: true }>;

export function telegramUnauthorized(): NextResponse {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/** 429 with Retry-After when `subject` is over `name`'s limit, else null. */
export async function rateLimited(name: LimitName, subject: string): Promise<NextResponse | null> {
  const wait = await hitRateLimit(name, subject);
  return wait === null
    ? null
    : NextResponse.json(
        { error: RATE_LIMIT_MESSAGE },
        { status: 429, headers: { "Retry-After": String(wait), "Cache-Control": "no-store" } }
      );
}

/**
 * Verify `Authorization: tma <initData>` against TELEGRAM_BOT_TOKEN.
 * Fails closed: without the token the route answers 503, never "allow".
 * The failure reason is not echoed to the client (no validation oracle).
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
  // Roadmap 9.1.1: every Mini App API call counts against the account.
  const limited = await rateLimited("api", `tg${result.user.id}`);
  if (limited) return { ok: false, response: limited };
  return { ok: true, data: result };
}

export type TelegramRole = "teacher" | "student";

/**
 * Mini App auth for a role-specific /api/tg/* route: valid initData AND
 * the Telegram account currently holds `role` (teacher: is_teacher, not
 * blocked; student: has a students row). Re-checked on every request, so
 * the role picked in the Mini App is never trusted on its own.
 * 401 = bad initData, 403 = no such role. `account.id` is the users /
 * students id.
 */
export async function requireTelegramUser<R extends TelegramRole>(
  request: Pick<Request, "headers">,
  role: R
): Promise<
  | { ok: true; data: Verified; account: NonNullable<TelegramRoles[R]> }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireTelegramInitData(request);
  if (!auth.ok) return auth;
  const account = (await findTelegramRoles(auth.data.user.id))[role];
  if (!account) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ok: true, data: auth.data, account };
}
