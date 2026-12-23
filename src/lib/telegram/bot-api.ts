/**
 * Minimal Telegram Bot API client over fetch. Not `server-only` so the ops
 * script (scripts/telegram-setup.ts) can import it; the token is read from
 * a non-public env var, so it never reaches a client bundle anyway.
 *
 * TELEGRAM_API_BASE overrides https://api.telegram.org (local mocks).
 */

export type BotResult<T> =
  | { ok: true; result: T }
  | {
      ok: false;
      /** HTTP status; 0 = not sent (no token / network error). */
      status: number;
      description: string;
      /** 403 "bot was blocked by the user" — notify() sets bot_blocked_at. */
      blocked: boolean;
      retryAfter?: number;
    };

const MAX_RETRY_WAIT_SECONDS = 5;

interface ApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  parameters?: { retry_after?: number };
}

async function callApi<T>(
  method: string,
  payload: object,
  token = process.env.TELEGRAM_BOT_TOKEN
): Promise<BotResult<T>> {
  if (!token) {
    return {
      ok: false,
      status: 0,
      description: "TELEGRAM_BOT_TOKEN is not set",
      blocked: false,
    };
  }
  const base = process.env.TELEGRAM_API_BASE || "https://api.telegram.org";
  // Errors can embed the request URL, which contains the token.
  const scrub = (s: string) => s.split(token).join("<token>");

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    let body: ApiResponse<T>;
    try {
      res = await fetch(`${base}/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      body = (await res.json()) as ApiResponse<T>;
    } catch (err) {
      return {
        ok: false,
        status: 0,
        description: scrub(err instanceof Error ? err.message : String(err)),
        blocked: false,
      };
    }

    if (body.ok) return { ok: true, result: body.result as T };

    const retryAfter = body.parameters?.retry_after;
    if (
      res.status === 429 &&
      attempt === 0 &&
      retryAfter !== undefined &&
      retryAfter <= MAX_RETRY_WAIT_SECONDS
    ) {
      await new Promise((r) => setTimeout(r, retryAfter * 1000));
      continue;
    }

    const description = scrub(body.description ?? `HTTP ${res.status}`);
    return {
      ok: false,
      status: res.status,
      description,
      blocked: res.status === 403 && /bot was blocked by the user/i.test(description),
      retryAfter,
    };
  }
}

/** An inline button that opens a page of the Mini App. */
export interface AppButton {
  text: string;
  url: string;
}

export interface SendMessageOptions {
  /** Inline keyboard with one button that opens the Mini App. */
  webAppButton?: AppButton;
  /** …or several rows of them. */
  buttons?: AppButton[][];
  /** `text` is HTML: everything typed by people must go through `escapeHtml`. */
  html?: boolean;
}

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function sendMessagePayload(
  chatId: number | string,
  text: string,
  opts: SendMessageOptions = {}
) {
  const rows = opts.buttons ?? (opts.webAppButton ? [[opts.webAppButton]] : []);
  return {
    chat_id: chatId,
    text,
    ...(opts.html && { parse_mode: "HTML" as const }),
    ...(rows.length > 0 && {
      reply_markup: {
        inline_keyboard: rows.map((row) => row.map((b) => ({ text: b.text, web_app: { url: b.url } }))),
      },
    }),
  };
}

export function sendMessage(
  chatId: number | string,
  text: string,
  opts?: SendMessageOptions
) {
  return callApi<unknown>("sendMessage", sendMessagePayload(chatId, text, opts));
}

/** Whole so'm / Stars → the smallest units Telegram counts in (so'm has 2 decimals there). */
export const telegramAmount = (currency: "UZS" | "XTR", amount: number) =>
  currency === "UZS" ? amount * 100 : amount;

/** A link `WebApp.openInvoice` opens. Stars (XTR) use no provider token. */
export function createInvoiceLink(params: {
  title: string;
  description: string;
  payload: string;
  currency: "UZS" | "XTR";
  amount: number;
}) {
  const { amount, ...rest } = params;
  return callApi<string>("createInvoiceLink", {
    ...rest,
    provider_token: params.currency === "XTR" ? "" : process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN,
    prices: [{ label: params.title, amount: telegramAmount(params.currency, amount) }],
  });
}

/** Give a Stars payment back (the bot's balance pays it). */
export function refundStarPayment(userId: number, telegramChargeId: string) {
  return callApi<boolean>("refundStarPayment", {
    user_id: userId,
    telegram_payment_charge_id: telegramChargeId,
  });
}

function setWebhook(params: {
  url: string;
  secret_token: string;
  allowed_updates: string[];
}) {
  return callApi<boolean>("setWebhook", params);
}

function setChatMenuButton(text: string, url: string) {
  return callApi<boolean>("setChatMenuButton", {
    menu_button: { type: "web_app", text, web_app: { url } },
  });
}

/** What the "/" menu of the chat lists. */
export const BOT_COMMANDS = [
  { command: "start", description: "Bosh menyu" },
  { command: "olimpiadalar", description: "Olimpiadalar va testlar" },
  { command: "masala", description: "Kun masalasi" },
  { command: "natijalar", description: "Natijalarim va reyting" },
  { command: "kurslar", description: "Kurslar" },
  { command: "help", description: "Yordam" },
  { command: "paysupport", description: "To'lov bo'yicha savollar" },
];

const DESCRIPTION =
  "Matematika platformasi: olimpiadalar va vaqtli testlar, masalalar to'plami, reyting va kurslar.\n\n" +
  "Boshlash uchun «Start» tugmasini bosing.";
const SHORT_DESCRIPTION = "Matematika: olimpiadalar, masalalar, testlar va kurslar.";

/**
 * Register everything Telegram keeps about the bot: webhook, menu button,
 * commands, descriptions. Safe to repeat. Returns what was done; throws
 * with Telegram's words on the first refusal.
 */
export async function setupBot(appUrl: string, webhookSecret: string): Promise<string[]> {
  // Bot API rule for secret_token.
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(webhookSecret)) {
    throw new Error("TELEGRAM_WEBHOOK_SECRET must be 1-256 chars of A-Z a-z 0-9 _ -");
  }
  const origin = new URL(appUrl).origin;
  if (!origin.startsWith("https://")) throw new Error("APP_URL must be https");
  const steps: [string, () => Promise<BotResult<boolean>>][] = [
    [
      "webhook",
      () =>
        setWebhook({
          url: `${origin}/api/telegram/webhook`,
          secret_token: webhookSecret,
          // my_chat_member: the user blocked / unblocked the bot;
          // pre_checkout_query: a course payment is about to go through.
          allowed_updates: ["message", "my_chat_member", "pre_checkout_query"],
        }),
    ],
    ["menyu tugmasi", () => setChatMenuButton("Ilovani ochish", `${origin}/tg`)],
    ["buyruqlar", () => callApi<boolean>("setMyCommands", { commands: BOT_COMMANDS })],
    ["tavsif", () => callApi<boolean>("setMyDescription", { description: DESCRIPTION })],
    ["qisqa tavsif", () => callApi<boolean>("setMyShortDescription", { short_description: SHORT_DESCRIPTION })],
  ];
  for (const [name, run] of steps) {
    const res = await run();
    if (!res.ok) throw new Error(`${name}: ${res.description}`);
  }
  return steps.map(([name]) => name);
}
