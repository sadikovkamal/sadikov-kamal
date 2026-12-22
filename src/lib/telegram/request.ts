import "server-only";

import { NextResponse } from "next/server";
import { ensureStudent } from "@/lib/students/mutations";
import { hitRateLimit, RATE_LIMIT_MESSAGE, type LimitName } from "@/lib/rate-limit";
import { verifyInitData, type InitDataResult } from "./init-data";

type Verified = Extract<InitDataResult, { ok: true }>;

function telegramUnauthorized(): NextResponse {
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

/**
 * Mini App auth for /api/tg/* routes: valid initData, and the account's
 * `students` row (made on first use — anyone may open the shop). What the
 * account may see is decided per course by the libs. 401 = bad initData.
 */
export async function requireTelegramUser(
  request: Pick<Request, "headers">
): Promise<{ ok: true; data: Verified; studentId: string } | { ok: false; response: NextResponse }> {
  const verified = await verifyTelegramInitData(request);
  if (!verified.ok) return verified;
  const { user } = verified.data;
  // One pipelined round trip: the rate-limit hit and the account lookup.
  const [limited, studentId] = await Promise.all([
    rateLimited("api", `tg${user.id}`),
    ensureStudent(user),
  ]);
  if (limited) return { ok: false, response: limited };
  return { ok: true, data: verified.data, studentId };
}
