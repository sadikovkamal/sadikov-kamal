/**
 * Minimal Telegram Bot API client over fetch. Not `server-only` so the ops
 * script (scripts/telegram-setup.ts) can import it; the token is read from
 * a non-public env var, so it never reaches a client bundle anyway.
 *
 * TELEGRAM_API_BASE overrides https://api.telegram.org (local mocks).
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";

export type BotResult<T> =
  | { ok: true; result: T }
  | {
      ok: false;
      /** HTTP status; 0 = not sent (no token / network error). */
      status: number;
      description: string;
      /** 403 "bot was blocked by the user" — Phase 4.3 sets bot_blocked_at. */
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

export interface SendMessageOptions {
  /** Inline keyboard with one button that opens the Mini App. */
  webAppButton?: { text: string; url: string };
}

export function sendMessagePayload(
  chatId: number | string,
  text: string,
  opts: SendMessageOptions = {}
) {
  return {
    chat_id: chatId,
    text,
    ...(opts.webAppButton && {
      reply_markup: {
        inline_keyboard: [
          [{ text: opts.webAppButton.text, web_app: { url: opts.webAppButton.url } }],
        ],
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

/**
 * Fire-and-forget delivery. On Workers the send runs in `ctx.waitUntil`
 * so the response isn't held; elsewhere (next dev, scripts) it is awaited.
 * `onResult` is the Phase 4.3 hook for persisting `blocked` (bot_blocked_at).
 */
export async function notify(
  chatId: number | string,
  text: string,
  opts?: SendMessageOptions & {
    onResult?: (result: BotResult<unknown>) => unknown;
  }
): Promise<void> {
  const task = sendMessage(chatId, text, opts).then(async (result) => {
    if (!result.ok && !result.blocked) {
      console.error(`[telegram] sendMessage failed: ${result.status} ${result.description}`);
    }
    await opts?.onResult?.(result);
  });

  let waitUntil: ((p: Promise<unknown>) => void) | undefined;
  try {
    const { ctx } = getCloudflareContext();
    waitUntil = ctx.waitUntil.bind(ctx);
  } catch {
    // Not running inside a Worker request.
  }
  if (waitUntil) waitUntil(task);
  else await task;
}

export function setWebhook(params: {
  url: string;
  secret_token: string;
  allowed_updates: string[];
}) {
  return callApi<boolean>("setWebhook", params);
}

export function setChatMenuButton(text: string, url: string) {
  return callApi<boolean>("setChatMenuButton", {
    menu_button: { type: "web_app", text, web_app: { url } },
  });
}
