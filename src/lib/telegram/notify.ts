import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { students } from "@/db/schema";
import { sendMessage, type SendMessageOptions } from "./bot-api";

/**
 * Run `task` without holding the response: `ctx.waitUntil` on Workers;
 * elsewhere (next dev, scripts) it is awaited. The task must not reject.
 */
export async function background(task: Promise<unknown>): Promise<void> {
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

/**
 * A "open the Mini App at `path`" button for a bot message (e.g.
 * "/tg/s/<stepId>"). Undefined while APP_URL isn't configured.
 */
export function appButton(text: string, path: string): SendMessageOptions | undefined {
  const base = process.env.APP_URL?.replace(/\/$/, "");
  return base ? { webAppButton: { text, url: `${base}${path}` } } : undefined;
}

/**
 * "failed" = transient (network, 5xx, rate limit): worth another try later.
 * "rejected" = Telegram refused for good (chat not found, bad request, no
 * bot token): retrying would only repeat the refusal.
 */
export type DeliveryResult = "ok" | "blocked" | "failed" | "rejected";

/**
 * Send one bot message; never rejects. A 429 is retried once after
 * `retry_after` (bot-api, ≤ 5 s); a 403 "blocked by the user" stamps
 * `students.bot_blocked_at`; a delivered message clears it and marks
 * the bot as started.
 */
export function deliver(
  chatId: number,
  text: string,
  opts?: SendMessageOptions
): Promise<DeliveryResult> {
  return sendMessage(chatId, text, opts)
    .then(async (result) => {
      if (result.ok || result.blocked) {
        const now = new Date();
        // Bookkeeping only: the message outcome is already decided, so a DB
        // hiccup here must not turn a delivered message into "failed".
        await db
          .update(students)
          .set(
            result.ok
              ? {
                  // Delivered = they did start the bot (maybe before being added).
                  botStartedAt: sql`coalesce(${students.botStartedAt}, now())`,
                  botBlockedAt: null,
                  updatedAt: now,
                }
              : { botBlockedAt: now, updatedAt: now }
          )
          .where(eq(students.telegramId, chatId))
          .catch((e) => console.error("[telegram] delivery bookkeeping:", e));
        return result.ok ? ("ok" as const) : ("blocked" as const);
      }
      console.error(`[telegram] sendMessage failed: ${result.status} ${result.description}`);
      const transient =
        result.status === 429 ||
        result.status >= 500 ||
        // 0 = never reached Telegram: a network error, unless there is no token at all.
        (result.status === 0 && Boolean(process.env.TELEGRAM_BOT_TOKEN));
      return transient ? ("failed" as const) : ("rejected" as const);
    })
    .catch((err) => {
      console.error("[telegram] notify:", err instanceof Error ? err.message : err);
      return "failed" as const;
    });
}

/** Fire-and-forget bot message (see `deliver` and `background`). */
export async function notify(
  chatId: number,
  text: string,
  opts?: SendMessageOptions
): Promise<void> {
  await background(deliver(chatId, text, opts));
}
