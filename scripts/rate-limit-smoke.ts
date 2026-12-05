// Phase 10 rate-limiting smoke. Exercises the DB-backed limiter directly
// (we can't drive the server action from CLI cleanly; that's covered by
// browser testing). Also exercises the cleanup-cron purge logic.

import "../src/db/load-env";

import { eq, like, lt } from "drizzle-orm";
import { db } from "../src/db";
import { loginAttempts, rateLimits } from "../src/db/schema";
import { hitRateLimit, purgeOldRateLimits, LIMITS } from "../src/lib/rate-limit";
import {
  isLoginAllowed,
  recordLoginAttempt,
  deleteLoginAttempts,
  purgeOldLoginAttempts,
  MAX_LOGIN_ATTEMPTS,
  MAX_LOGIN_ATTEMPTS_PER_EMAIL,
  loginLimits,
} from "../src/lib/auth/rate-limit";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function main() {
  // Use a sentinel identifier so we don't interfere with real attempts.
  const ID = `smoke:${Date.now()}-${Math.random().toString(36).slice(2)}`;

  try {
    // Fresh identifier should be allowed.
    assert(await isLoginAllowed(ID), "fresh id should be allowed");
    console.log(`[1] fresh identifier allowed`);

    // The caller records BEFORE counting, so the count includes the current
    // attempt: the MAX-th attempt itself is still allowed.
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) {
      await recordLoginAttempt(ID);
    }
    assert(
      await isLoginAllowed(ID),
      `with ${MAX_LOGIN_ATTEMPTS} attempts (incl. current) should be allowed`
    );
    console.log(`[2] ${MAX_LOGIN_ATTEMPTS} attempts incl. current -> allowed`);

    // One more; now blocked.
    const overId = await recordLoginAttempt(ID);
    assert(
      !(await isLoginAllowed(ID)),
      `with ${MAX_LOGIN_ATTEMPTS + 1} attempts should be blocked`
    );
    console.log(`[3] ${MAX_LOGIN_ATTEMPTS + 1} attempts -> blocked`);

    // Refused / successful attempts are deleted so they don't count.
    await deleteLoginAttempts([overId]);
    assert(await isLoginAllowed(ID), "deleted attempt should not count");
    console.log(`[4] deleted attempt no longer counts`);

    await recordLoginAttempt(ID);
    assert(!(await isLoginAllowed(ID)), "blocked again");

    // Login buckets: failures from one IP must not lock the same email
    // out for another IP (the email-wide ceiling is far higher).
    const victim = `${ID}@example.com`;
    const attacker = loginLimits(victim.toUpperCase(), "203.0.113.1");
    const owner = loginLimits(victim, "198.51.100.7");
    const made: string[] = [];
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS + 1; i++) {
      for (const l of attacker) made.push(await recordLoginAttempt(l.identifier));
    }
    const allowedFor = async (limits: typeof owner) =>
      (await Promise.all(limits.map((l) => isLoginAllowed(l.identifier, l.max)))).every(Boolean);
    assert(!(await allowedFor(attacker)), "attacker IP should be blocked for that email");
    for (const l of owner) made.push(await recordLoginAttempt(l.identifier));
    assert(await allowedFor(owner), "same email from another IP must stay allowed");
    assert(
      attacker[2]!.identifier === owner[2]!.identifier &&
        owner[2]!.max === MAX_LOGIN_ATTEMPTS_PER_EMAIL,
      "email bucket is shared (case-insensitive) with the high ceiling"
    );
    assert(
      loginLimits(victim, null).length === 1 &&
        loginLimits(victim, null)[0]!.max === MAX_LOGIN_ATTEMPTS,
      "unknown IP falls back to the tight email limit"
    );
    await deleteLoginAttempts(made);
    console.log("[4b] login limit is per (email, IP); other IPs stay allowed");

    // Verify rows are visible in the table.
    const present = await db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, ID));
    assert(
      present.length === MAX_LOGIN_ATTEMPTS + 1,
      `rows=${present.length}, want ${MAX_LOGIN_ATTEMPTS + 1}`
    );
    console.log(`[5] ${present.length} rows recorded for sentinel`);

    // Manually backdate one row to >24h ago, then run the purge cron.
    const oldId = present[0]!.id;
    await db
      .update(loginAttempts)
      .set({ attemptedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(eq(loginAttempts.id, oldId));

    const before = (
      await db
        .select()
        .from(loginAttempts)
        .where(lt(loginAttempts.attemptedAt, new Date(Date.now() - 24 * 60 * 60 * 1000)))
    ).length;
    assert(before >= 1, "expected at least 1 stale row before purge");

    const deleted = await purgeOldLoginAttempts();
    assert(deleted >= 1, `purge deleted ${deleted}, expected >= 1`);
    console.log(`[6] cleanup-login-attempts purges stale rows (deleted ${deleted})`);

    // Stale rows gone
    const remainingStale = await db
      .select()
      .from(loginAttempts)
      .where(lt(loginAttempts.attemptedAt, new Date(Date.now() - 24 * 60 * 60 * 1000)));
    assert(remainingStale.length === 0, `stale rows still present: ${remainingStale.length}`);
    console.log(`[7] no rows older than 24h after purge`);

    // --- Mini App API limiter (roadmap 9.1.1) --------------------------------
    for (let i = 0; i < LIMITS.submit.max; i++) {
      assert((await hitRateLimit("submit", ID)) === null, `submit #${i + 1} allowed`);
    }
    const wait = await hitRateLimit("submit", ID);
    assert(wait !== null && wait > 0 && wait <= LIMITS.submit.windowSec, `over limit → wait ${wait}`);
    assert((await hitRateLimit("answer", ID)) === null, "limits are independent");
    console.log(`[8] fixed-window limiter: ${LIMITS.submit.max} allowed, then wait ${wait}s`);

    await db
      .update(rateLimits)
      .set({ windowStart: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(eq(rateLimits.key, `submit:${ID}`));
    assert((await purgeOldRateLimits()) >= 1, "stale window purged");
    assert((await hitRateLimit("submit", ID)) === null, "fresh window allowed again");
    console.log(`[9] stale windows purged`);
  } finally {
    await db.delete(rateLimits).where(like(rateLimits.key, `%:${ID}`));
    // Cleanup: remove all rows with our sentinel identifier
    await db.delete(loginAttempts).where(eq(loginAttempts.identifier, ID));
  }

  console.log(`\nRate-limit smoke: PASSED`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Rate-limit smoke FAILED:", e);
  process.exit(1);
});
