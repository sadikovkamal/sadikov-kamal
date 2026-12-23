import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";

/**
 * Per-user request limits for the Mini App API (roadmap 9.1.1). Workers
 * isolates don't share memory, so the counter lives in Postgres: one
 * upsert per request into a fixed window. Generous enough that a real
 * student never meets them; they stop scripts and stuck retry loops.
 */
export const LIMITS = {
  /** Any Mini App API call, per Telegram account. */
  api: { max: 120, windowSec: 60 },
  /** Test answers, per student. */
  answer: { max: 20, windowSec: 60 },
  /** Promo code tries, per student: codes must not be guessable. */
  promo: { max: 20, windowSec: 10 * 60 },
  /** Orders / invoice links, per student. */
  order: { max: 15, windowSec: 10 * 60 },
  /** Adding a student by Telegram ID from the web panel —
   *  each add makes the bot message that account. */
  addStudent: { max: 30, windowSec: 10 * 60 },
  /** Current-password checks on /admin/settings. */
  password: { max: 10, windowSec: 10 * 60 },
} as const;

export type LimitName = keyof typeof LIMITS;

/**
 * Count this request against `name` for `subject`. Returns the seconds to
 * wait when over the limit, otherwise null.
 */
export async function hitRateLimit(name: LimitName, subject: string): Promise<number | null> {
  const { max, windowSec } = LIMITS[name];
  const now = Date.now();
  const windowMs = windowSec * 1000;
  const start = new Date(Math.floor(now / windowMs) * windowMs);
  const [row] = await db
    .insert(rateLimits)
    .values({ key: `${name}:${subject}`, windowStart: start, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  if ((row?.count ?? 0) <= max) return null;
  return Math.max(1, Math.ceil((start.getTime() + windowMs - now) / 1000));
}

/** Cron: drop windows older than a day. */
export async function purgeOldRateLimits(): Promise<number> {
  // No RETURNING: postgres.js reports the affected row count on `.count`.
  const result = (await db.execute(
    sql`DELETE FROM ${rateLimits} WHERE ${rateLimits.windowStart} < now() - interval '24 hours'`
  )) as unknown as { count?: number };
  return Number(result.count ?? 0);
}

export const RATE_LIMIT_MESSAGE = "Juda ko'p so'rov. Birozdan keyin qayta urinib ko'ring.";
