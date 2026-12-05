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
  const verified = await verifyTelegramInitData(request);
  if (!verified.ok) return verified;
  // Roadmap 9.1.1: every Mini App API call counts against the account.
  const limited = await rateLimited("api", `tg${verified.data.user.id}`);
  if (limited) return { ok: false, response: limited };
  return verified;
}

/** The initData check alone (no rate-limit hit). */
async function verifyTelegramInitData(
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
  const verified = await verifyTelegramInitData(request);
  if (!verified.ok) return verified;
  // One pipelined round trip: the rate-limit hit and the role lookup.
  const [limited, roles] = await Promise.all([
    rateLimited("api", `tg${verified.data.user.id}`),
    findTelegramRoles(verified.data.user.id),
  ]);
  if (limited) return { ok: false, response: limited };
  const auth = verified;
  const account = roles[role];
  if (!account) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ok: true, data: auth.data, account };
}
