// Smoke test for the auth pipeline + Phase 1 role flags.
// Creates a throwaway teacher, verifies bcrypt, createSession,
// validateSessionToken, invalidateSession, and that a blocked
// (`disabled_at`) account's session no longer validates. Cleans up in
// `finally`, so it doesn't depend on a seeded admin.
//
// Run: npx tsx scripts/auth-smoke.ts

import "../src/db/load-env";

import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "../src/db";
import { users, sessions } from "../src/db/schema";
import {
  createSession,
  validateSessionToken,
  invalidateSession,
} from "../src/lib/auth/sessions";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  const email = `auth-smoke-${Date.now()}@example.test`;
  const password = "auth-smoke-password-123";
  const [user] = await db
    .insert(users)
    .values({
      email,
      passwordHash: await bcrypt.hash(password, 12),
      fullName: "Auth Smoke",
      isTeacher: true,
    })
    .returning();
  assert(user, "insert returned no row");

  try {
    // 1. New accounts default to no admin flag.
    assert(user.isTeacher && !user.isAdmin, "role flags not as inserted");
    assert(user.disabledAt === null, "new user must not be disabled");
    console.log(`[1] user row: ${user.id} (teacher=${user.isTeacher}, admin=${user.isAdmin})`);

    // 2/3. bcrypt
    assert(await bcrypt.compare(password, user.passwordHash), "bcrypt.compare failed");
    assert(!(await bcrypt.compare("wrong-password", user.passwordHash)), "bcrypt accepted wrong password");
    console.log(`[2] bcrypt ok, wrong password rejected`);

    // 4/5. createSession + validate
    const { token } = await createSession(user.id);
    const valid = await validateSessionToken(token);
    assert(valid?.user.id === user.id, "validateSessionToken failed for fresh token");
    console.log(`[3] session validate ok`);

    // 6. Blocked account: session stops validating.
    await db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, user.id));
    assert((await validateSessionToken(token)) === null, "disabled user's session still valid");
    await db.update(users).set({ disabledAt: null }).where(eq(users.id, user.id));
    assert((await validateSessionToken(token)) !== null, "re-enabled user's session should validate");
    console.log(`[4] disabled_at blocks session, re-enable restores it`);

    // 7. invalidate
    await invalidateSession(token);
    assert((await validateSessionToken(token)) === null, "session still valid after invalidate");
    console.log(`[5] invalidate ok`);

    // 8. garbage
    assert((await validateSessionToken("definitely-not-a-real-token-aaaa")) === null, "bogus token validated");
    console.log(`[6] bogus token rejected`);

    // 9. telegram_id unique
    const tg = 900_000_000_000 + Math.floor(Math.random() * 1000);
    await db.update(users).set({ telegramId: tg }).where(eq(users.id, user.id));
    const reread = await db.query.users.findFirst({ where: eq(users.id, user.id) });
    assert(reread?.telegramId === tg, `telegram_id roundtrip failed (${reread?.telegramId})`);
    console.log(`[7] telegram_id bigint roundtrip ok`);
  } finally {
    await db.delete(sessions).where(eq(sessions.userId, user.id));
    await db.delete(users).where(eq(users.id, user.id));
  }

  console.log(`\nAuth smoke test: PASSED`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Auth smoke test FAILED:", e);
  process.exit(1);
});
