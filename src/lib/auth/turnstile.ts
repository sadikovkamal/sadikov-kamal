import "server-only";

/**
 * Cloudflare Turnstile, asked only after the per-email login limit trips
 * (someone is guessing at that address from many places). Both keys must
 * be set — TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY — otherwise the
 * limit simply refuses, as before.
 */
export function turnstileSiteKey(): string | null {
  const site = process.env.TURNSTILE_SITE_KEY;
  return site && process.env.TURNSTILE_SECRET_KEY ? site : null;
}

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Server-side Siteverify; false on any failure (fails closed). */
export async function verifyTurnstile(token: string, ip: string | null): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !token || token.length > 2048) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (e) {
    console.error("[turnstile] verify", e);
    return false;
  }
}
