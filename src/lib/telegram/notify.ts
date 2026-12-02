import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { students } from "@/db/schema";
import { sendMessage, type SendMessageOptions } from "./bot-api";

/**
 * Fire-and-forget bot message. On Workers the send runs in
 * `ctx.waitUntil` so the response isn't held; elsewhere (next dev,
 * scripts) it is awaited. A 429 is retried once after `retry_after`
 * (bot-api, ≤ 5 s); a 403 "blocked by the user" stamps
 * `students.bot_blocked_at`; a delivered message clears it and marks
 * the bot as started.
 */
export async function notify(
  chatId: number,
  text: string,
  opts?: SendMessageOptions
): Promise<void> {
  const task = sendMessage(chatId, text, opts)
    .then(async (result) => {
      if (result.ok || result.blocked) {
        const now = new Date();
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
          .where(eq(students.telegramId, chatId));
      } else {
        console.error(`[telegram] sendMessage failed: ${result.status} ${result.description}`);
      }
    })
    .catch((err) =>
      console.error("[telegram] notify:", err instanceof Error ? err.message : err)
    );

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
