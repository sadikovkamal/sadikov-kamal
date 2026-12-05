import { NextResponse } from "next/server";
import { botAccessChange, checkWebhookSecret, replyForUpdate } from "@/lib/telegram/webhook";
import { markBotBlocked, markBotStarted } from "@/lib/students/mutations";

/**
 * Telegram bot webhook (registered by scripts/telegram-setup.ts).
 *
 * Replies go back in the webhook response body (`{"method":"sendMessage",
 * ...}`), a documented Bot API feature: no outgoing request, no token use,
 * and Telegram gets its 200 immediately. Unknown updates get an empty 200
 * so Telegram doesn't retry them.
 */
export async function POST(request: Request) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "TELEGRAM_WEBHOOK_SECRET is not configured on the server" },
      { status: 503 }
    );
  }
  const provided = request.headers.get("x-telegram-bot-api-secret-token");
  if (!checkWebhookSecret(provided, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const update = await request.json();
    // Blocked / unblocked the bot: keep the teacher's "can't be reached" flag true.
    const access = botAccessChange(update);
    if (access) {
      await (access.blocked ? markBotBlocked : markBotStarted)(access.telegramId);
      return new Response(null, { status: 200 });
    }
    const reply = replyForUpdate(update, process.env.APP_URL);
    if (reply) {
      // Private /start or /help: the bot can message this user from now on
      // (private chat id = user id). Never let the DB block the reply.
      await markBotStarted(Number(reply.chat_id)).catch((err) =>
        console.error("[telegram webhook] markBotStarted:", err instanceof Error ? err.message : err)
      );
      return NextResponse.json({ method: "sendMessage", ...reply });
    }
  } catch (err) {
    // Message only: never log headers or the raw update (user data).
    console.error(
      "[telegram webhook]",
      err instanceof Error ? err.message : "unknown error"
    );
  }
  return new Response(null, { status: 200 });
}
