import "server-only";

/**
 * Production environment validation.
 *
 * In production, missing critical env vars should fail loudly at boot
 * rather than surface as cryptic runtime errors deep inside a request
 * handler. This module collects required vars by use case so the error
 * message points at the right Worker secret to add.
 *
 * Dev mode is lenient: only DATABASE_URL is required, the rest gate
 * the features that need them (R2 uploads, cron, etc.).
 */

const isProd = process.env.NODE_ENV === "production";

interface EnvCheck {
  name: string;
  required: boolean;
  reason: string;
}

const CHECKS: EnvCheck[] = [
  {
    name: "DATABASE_URL",
    required: true,
    reason: "Postgres connection — required for every request",
  },
  {
    name: "R2_ACCOUNT_ID",
    required: isProd,
    reason: "Cloudflare R2 — image uploads + backups",
  },
  {
    name: "R2_ACCESS_KEY_ID",
    required: isProd,
    reason: "Cloudflare R2 — image uploads + backups",
  },
  {
    name: "R2_SECRET_ACCESS_KEY",
    required: isProd,
    reason: "Cloudflare R2 — image uploads + backups",
  },
  {
    name: "R2_BUCKET_NAME",
    required: isProd,
    reason: "Cloudflare R2 — image uploads + backups",
  },
  {
    name: "R2_PUBLIC_URL",
    required: isProd,
    reason: "Cloudflare R2 — public asset URLs",
  },
  {
    name: "CRON_SECRET",
    required: isProd,
    reason: "Cron auth — Cron Triggers call /api/cron/* with it (worker.ts)",
  },
  {
    name: "SESSION_SECRET",
    required: isProd,
    reason:
      "HMAC key for session cookie signing — generate with `openssl rand -hex 32`",
  },
  // Telegram (Phase 4): optional until the bot exists. Without them the
  // webhook and /api/tg/* fail closed (503) instead of accepting requests.
  {
    name: "TELEGRAM_BOT_TOKEN",
    required: false,
    reason: "Telegram bot token from BotFather — Mini App auth + Bot API",
  },
  {
    name: "TELEGRAM_WEBHOOK_SECRET",
    required: false,
    reason: "Telegram webhook secret_token — authenticates /api/telegram/webhook",
  },
  {
    name: "TELEGRAM_BOT_USERNAME",
    required: false,
    reason: "Bot username (without @) for invite links https://t.me/<bot>?startapp=<token>",
  },
  {
    name: "TELEGRAM_PAYMENT_PROVIDER_TOKEN",
    required: false,
    reason: "Payment provider (Click, Payme, …) token from BotFather — course sales in so'm",
  },
  {
    name: "APP_URL",
    required: false,
    reason: "Public origin for the bot's Mini App button (e.g. https://sadikov-kamal.uz)",
  },
];

let validated = false;

/**
 * Validate env vars. Call once at server boot. Throws AggregateError-like
 * if anything required is missing so the Worker logs name the missing
 * setting instead of a confusing stack deep inside a request.
 */
export function validateEnv(): void {
  if (validated) return;
  validated = true;

  const missing = CHECKS.filter(
    (c) => c.required && !process.env[c.name]
  );

  if (missing.length === 0) return;

  const lines = [
    "Environment variables missing:",
    ...missing.map((c) => `  • ${c.name} — ${c.reason}`),
    "",
    "Set them with `npx wrangler secret put <NAME>` (or Workers → Settings →",
    "Variables and Secrets), then redeploy. Local dev: copy .env.example to .env.local.",
  ];
  throw new Error(lines.join("\n"));
}
