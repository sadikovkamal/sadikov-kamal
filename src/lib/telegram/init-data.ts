/**
 * Telegram Mini App initData validation (hash only, no third-party
 * Ed25519 `signature` check). Web Crypto only, so it runs unchanged on
 * Workers, Node 20+ and the browser-free smoke scripts.
 *
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  /** User let the bot message them (e.g. Mini App opened from a link). */
  allows_write_to_pm?: boolean;
}

export type InitDataFailure =
  | "missing_token"
  | "duplicate_key"
  | "missing_hash"
  | "bad_hash"
  | "invalid_auth_date"
  | "expired"
  | "future"
  | "invalid_user";

export type InitDataResult =
  | { ok: true; user: TelegramUser; authDate: number; startParam?: string }
  | { ok: false; reason: InitDataFailure };

const DAY_SECONDS = 24 * 60 * 60;
const MAX_CLOCK_SKEW_SECONDS = 60;

const encoder = new TextEncoder();

async function hmacSha256(key: Uint8Array | ArrayBuffer, msg: string) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(msg));
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

/**
 * Constant-time string compare. Run time depends only on `expected`'s
 * length, so callers can't probe the secret byte by byte.
 */
export function constantTimeEqual(provided: string, expected: string): boolean {
  const a = encoder.encode(provided);
  const b = encoder.encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i]!;
  return diff === 0;
}

export async function verifyInitData(
  raw: string,
  botToken: string,
  opts: { maxAgeSeconds?: number; now?: number } = {}
): Promise<InitDataResult> {
  if (!botToken) return { ok: false, reason: "missing_token" };

  const params = new URLSearchParams(raw);
  const keys = [...params.keys()];
  // A repeated key makes "which value was signed" ambiguous — reject.
  if (new Set(keys).size !== keys.length) {
    return { ok: false, reason: "duplicate_key" };
  }

  const hash = params.get("hash");
  if (!hash) return { ok: false, reason: "missing_hash" };
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = await hmacSha256(encoder.encode("WebAppData"), botToken);
  const check = toHex(await hmacSha256(secretKey, dataCheckString));
  if (!constantTimeEqual(hash.toLowerCase(), check)) {
    return { ok: false, reason: "bad_hash" };
  }

  const authDate = Number(params.get("auth_date"));
  if (!Number.isSafeInteger(authDate) || authDate <= 0) {
    return { ok: false, reason: "invalid_auth_date" };
  }
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (now - authDate > (opts.maxAgeSeconds ?? DAY_SECONDS)) {
    return { ok: false, reason: "expired" };
  }
  if (authDate - now > MAX_CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: "future" };
  }

  let user: TelegramUser;
  try {
    user = JSON.parse(params.get("user") ?? "");
  } catch {
    return { ok: false, reason: "invalid_user" };
  }
  if (
    typeof user !== "object" ||
    user === null ||
    !Number.isSafeInteger(user.id) ||
    typeof user.first_name !== "string"
  ) {
    return { ok: false, reason: "invalid_user" };
  }

  return {
    ok: true,
    user: {
      id: user.id,
      first_name: user.first_name,
      last_name: user.last_name,
      username: user.username,
      language_code: user.language_code,
      allows_write_to_pm: user.allows_write_to_pm === true,
    },
    authDate,
    startParam: params.get("start_param") ?? undefined,
  };
}
