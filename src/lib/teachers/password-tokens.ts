import "server-only";

import bcrypt from "bcryptjs";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { passwordTokens, sessions, users } from "@/db/schema";
import { generateSessionToken, hashSessionToken } from "@/lib/auth/tokens";

export const PASSWORD_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 12;
/** Same cost factor as login / seeds. */
const BCRYPT_COST = 12;

/**
 * Issue a one-time 48h link token for `userId`. Earlier unused tokens of
 * the user are revoked so only the newest link works. Returns the raw
 * token — it is shown once and never stored.
 */
export async function createPasswordToken(
  userId: string,
  purpose: "set" | "reset"
): Promise<string> {
  const { token, hashedToken } = generateSessionToken();
  await db.transaction(async (tx) => {
    await tx
      .update(passwordTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordTokens.userId, userId), isNull(passwordTokens.usedAt)));
    await tx.insert(passwordTokens).values({
      tokenHash: hashedToken,
      userId,
      purpose,
      expiresAt: new Date(Date.now() + PASSWORD_TOKEN_TTL_MS),
    });
  });
  return token;
}

/** The token's user if it is unused, unexpired and the account isn't blocked. */
export async function findValidPasswordToken(token: string) {
  const [row] = await db
    .select({ userId: users.id, fullName: users.fullName, email: users.email })
    .from(passwordTokens)
    .innerJoin(users, eq(users.id, passwordTokens.userId))
    .where(
      and(
        // Hash lookup: the raw token is never compared directly.
        eq(passwordTokens.tokenHash, hashSessionToken(token)),
        isNull(passwordTokens.usedAt),
        gt(passwordTokens.expiresAt, new Date()),
        isNull(users.disabledAt)
      )
    )
    .limit(1);
  return row ?? null;
}

class BlockedAccount extends Error {}

/**
 * Set the password through a token. Atomic: the token is claimed with a
 * conditional UPDATE so two parallel submits can't both use it. All other
 * tokens and every session of the user are invalidated. Returns false
 * for an unknown / used / expired token.
 */
export async function consumePasswordToken(
  token: string,
  password: string
): Promise<boolean> {
  // Cheap lookup first: don't burn a bcrypt hash on a bogus/used token.
  // The conditional UPDATE below still makes the claim atomic.
  if (!(await findValidPasswordToken(token))) return false;
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(passwordTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordTokens.tokenHash, hashSessionToken(token)),
          isNull(passwordTokens.usedAt),
          gt(passwordTokens.expiresAt, new Date())
        )
      )
      .returning({ userId: passwordTokens.userId });
    if (!claimed) return false;
    const [user] = await tx
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(and(eq(users.id, claimed.userId), isNull(users.disabledAt)))
      .returning({ id: users.id });
    // Blocked account: abort so the token stays unused.
    if (!user) throw new BlockedAccount();
    await tx
      .update(passwordTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordTokens.userId, claimed.userId), isNull(passwordTokens.usedAt)));
    await tx.delete(sessions).where(eq(sessions.userId, claimed.userId));
    return true;
  }).catch((e) => {
    if (e instanceof BlockedAccount) return false;
    throw e;
  });
}

/**
 * Hash for accounts that have no password yet: a bcrypt of 32 random
 * bytes nobody knows, so login runs the normal bcrypt path and fails.
 */
export async function unusablePasswordHash(): Promise<string> {
  return bcrypt.hash(generateSessionToken().token, BCRYPT_COST);
}
