"use server";

import { z } from "zod";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  createSession,
  setSessionCookie,
  isLoginAllowed,
  loginLimits,
  recordLoginAttempt,
  deleteLoginAttempts,
} from "@/lib/auth";
import { turnstileSiteKey, verifyTurnstile } from "@/lib/auth/turnstile";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  next: z.string().optional(),
});

/**
 * Lazily-built valid bcrypt hash used when the supplied email doesn't
 * exist. Comparing against a malformed string (the previous behaviour)
 * returned `false` instantly and leaked email existence via timing.
 * Hashed at the same cost factor as real user passwords (12).
 */
let dummyHashCache: string | null = null;
function getDummyHash(): string {
  if (!dummyHashCache) {
    const filler =
      "never-matches-any-password-" + crypto.randomBytes(16).toString("hex");
    dummyHashCache = bcrypt.hashSync(filler, 12);
  }
  return dummyHashCache;
}

/**
 * Sanitize the `next` redirect param to a same-origin path. Parsed with
 * the URL parser so browser normalisation tricks ("//evil.com",
 * "/\evil.com", "/%09/evil.com" once decoded) resolve to a foreign
 * origin and are rejected; control chars and backslashes are refused.
 */
function safeNext(next: string | undefined): string {
  if (!next || /[\p{Cc}\\]/u.test(next)) return "/admin";
  try {
    const u = new URL(next, "http://x");
    return u.origin === "http://x" ? u.pathname + u.search + u.hash : "/admin";
  } catch {
    return "/admin";
  }
}

/**
 * Client IP for rate limiting. `cf-connecting-ip` is set by Cloudflare's
 * edge and can't be forged through it; `x-forwarded-for` is
 * client-controlled, so it's only trusted in local dev. Null when unknown
 * — the caller then applies only the email-scoped limit rather than
 * lumping every unknown client into one shared bucket.
 */
function clientIp(hdrs: Headers): string | null {
  const ip =
    hdrs.get("cf-connecting-ip") ??
    hdrs.get("x-real-ip") ??
    (process.env.NODE_ENV !== "production"
      ? hdrs.get("x-forwarded-for")?.split(",")[0]
      : null);
  return ip?.trim() || null;
}

export type LoginResult = {
  error: string;
  /** Set when the next try must pass Turnstile (render it with this key). */
  captchaSiteKey?: string;
};

export async function loginAction(formData: FormData): Promise<LoginResult | void> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });

  if (!parsed.success) {
    return { error: "Email yoki parol formati noto'g'ri" };
  }

  const { email, password, next } = parsed.data;

  // --- Rate limit ----------------------------------------------------------
  // Tight limit per (email, IP); looser ones per IP and per email, so
  // nobody can lock the admin out from elsewhere by guessing against
  // their address, yet a distributed guess run still hits a ceiling.
  // The attempt is recorded BEFORE counting (the count includes it), so a
  // parallel burst can't all pass the check; and before bcrypt, so a
  // timed-out request still counts. Only failures stay recorded.
  const ip = clientIp(await headers());
  const limits = loginLimits(email, ip);

  const attemptIds = await Promise.all(
    limits.map((l) => recordLoginAttempt(l.identifier))
  );
  const allowed = await Promise.all(
    limits.map((l) => isLoginAllowed(l.identifier, l.max))
  );
  // Only the address-wide bucket is over (guessing from many places, not
  // from this client): with Turnstile set up, a solved challenge lets the
  // real owner in instead of being locked out by strangers.
  const siteKey = turnstileSiteKey();
  const onlyEmailBucket =
    allowed.includes(false) &&
    limits.every((l, i) => allowed[i] || l.identifier.startsWith("email:")) &&
    limits.length > 1;
  if (allowed.includes(false) && siteKey && onlyEmailBucket) {
    const token = formData.get("cf-turnstile-response");
    if (typeof token !== "string" || !token) {
      await deleteLoginAttempts(attemptIds);
      return { error: "Davom etish uchun xavfsizlik tekshiruvidan o'ting.", captchaSiteKey: siteKey };
    }
    if (!(await verifyTurnstile(token, ip))) {
      await deleteLoginAttempts(attemptIds);
      return { error: "Tekshiruv o'tmadi. Qayta urinib ko'ring.", captchaSiteKey: siteKey };
    }
  } else if (allowed.includes(false)) {
    // A refused attempt never ran, so it mustn't extend the lockout.
    await deleteLoginAttempts(attemptIds);
    return {
      error:
        "Juda ko'p urinish. 15 daqiqadan keyin yana urinib ko'ring.",
    };
  }

  // --- Auth ----------------------------------------------------------------
  const user = await db.query.users.findFirst({
    where: eq(users.email, email.toLowerCase()),
  });

  // Constant-time-ish: always run bcrypt even if user is missing, to avoid
  // revealing valid emails by response time. Both branches hash at cost 12.
  const passwordOk = user
    ? await bcrypt.compare(password, user.passwordHash)
    : await bcrypt.compare(password, getDummyHash());

  // A blocked account gets the same generic message as a wrong password.
  // So does a former teacher account: the panel has one admin.
  if (!user || !passwordOk || user.disabledAt || !user.isAdmin) {
    // Under attack each try needs a fresh challenge (tokens are single-use).
    return {
      error: "Email yoki parol noto'g'ri",
      ...(siteKey && onlyEmailBucket ? { captchaSiteKey: siteKey } : {}),
    };
  }

  // Successful logins don't count toward the limit.
  await deleteLoginAttempts(attemptIds);

  const { token, expiresAt } = await createSession(user.id);
  await setSessionCookie(token, expiresAt);

  // redirect() throws an internal Next.js signal — must run outside try/catch.
  redirect(safeNext(next));
}
