import "server-only";

import { randomBytes } from "crypto";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts } from "@/db/schema";

export const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 min
/** Failures per IP across all emails (shared school/office NATs). */
export const MAX_LOGIN_ATTEMPTS_PER_IP = 20;
/**
 * Failures per email across ALL IPs. Deliberately high: a low global
 * per-email limit lets anyone lock a teacher out by typing wrong
 * passwords for their address. This only backstops a distributed guess
 * run; the tight limit is per (email, IP).
 */
export const MAX_LOGIN_ATTEMPTS_PER_EMAIL = 50;

export interface LoginLimit {
  identifier: string;
  max: number;
}

/**
 * The buckets one login attempt counts against:
 *  - (email, IP): MAX_LOGIN_ATTEMPTS — the limit a real user can hit;
 *  - IP: MAX_LOGIN_ATTEMPTS_PER_IP;
 *  - email: MAX_LOGIN_ATTEMPTS_PER_EMAIL.
 * With no known IP the email bucket falls back to the tight limit.
 */
export function loginLimits(email: string, ip: string | null): LoginLimit[] {
  const e = email.toLowerCase();
  if (!ip) return [{ identifier: `email:${e}`, max: MAX_LOGIN_ATTEMPTS }];
  return [
    { identifier: `pair:${e}|${ip}`, max: MAX_LOGIN_ATTEMPTS },
    { identifier: `ip:${ip}`, max: MAX_LOGIN_ATTEMPTS_PER_IP },
    { identifier: `email:${e}`, max: MAX_LOGIN_ATTEMPTS_PER_EMAIL },
  ];
}

/**
 * Returns true if the identifier is within the limit, i.e. has at most
 * `max` (default MAX_LOGIN_ATTEMPTS) rows in the last LOGIN_WINDOW_MS. Call it AFTER
 * recordLoginAttempt(): the count includes the current attempt, so
 * parallel requests can't all slip under the limit.
 *
 * The identifier should be namespaced — pass `ip:1.2.3.4` or
 * `email:foo@bar.com`, not the raw value, so the same string can be used
 * for either dimension without collisions.
 */
export async function isLoginAllowed(
  identifier: string,
  max: number = MAX_LOGIN_ATTEMPTS
): Promise<boolean> {
  const cutoff = new Date(Date.now() - LOGIN_WINDOW_MS);
  const [row] = await db
    .select({ count: sql<number>`cast(count(*) as integer)` })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.identifier, identifier),
        gte(loginAttempts.attemptedAt, cutoff)
      )
    );
  return (row?.count ?? 0) <= max;
}

/** Records an attempt; returns its row id so the caller can drop it later. */
export async function recordLoginAttempt(identifier: string): Promise<string> {
  const id = randomBytes(8).toString("hex");
  await db.insert(loginAttempts).values({ id, identifier });
  return id;
}

/** Drops attempts that shouldn't count (successful or refused logins). */
export async function deleteLoginAttempts(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(loginAttempts).where(inArray(loginAttempts.id, ids));
}

/** Cron-friendly: drop rows older than 24h. */
export async function purgeOldLoginAttempts(): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const deleted = await db
    .delete(loginAttempts)
    .where(lt(loginAttempts.attemptedAt, cutoff))
    .returning({ id: loginAttempts.id });
  return deleted.length;
}
