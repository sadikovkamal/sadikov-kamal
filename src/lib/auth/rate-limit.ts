import "server-only";

import { randomBytes } from "crypto";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts } from "@/db/schema";

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 min

/**
 * Returns true if the identifier is within the limit, i.e. has at most
 * MAX_LOGIN_ATTEMPTS rows in the last LOGIN_WINDOW_MS. Call it AFTER
 * recordLoginAttempt(): the count includes the current attempt, so
 * parallel requests can't all slip under the limit.
 *
 * The identifier should be namespaced — pass `ip:1.2.3.4` or
 * `email:foo@bar.com`, not the raw value, so the same string can be used
 * for either dimension without collisions.
 */
export async function isLoginAllowed(identifier: string): Promise<boolean> {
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
  return (row?.count ?? 0) <= MAX_LOGIN_ATTEMPTS;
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
