import { NextResponse } from "next/server";
import {
  botAccessChange,
  checkWebhookSecret,
  paymentOf,
  replyForUpdate,
  type Update,
} from "@/lib/telegram/webhook";
import { ensureStudent, markBotBlocked, markBotStarted } from "@/lib/students/mutations";
import { checkPayment, paySupportText, recordPayment } from "@/lib/sales/orders";

/**
 * Telegram bot webhook (registered by scripts/telegram-setup.ts).
 *
 * Replies go back in the webhook response body (`{"method":"sendMessage",
 * ...}`), a documented Bot API feature: no outgoing request, no token use,
 * and Telegram gets its 200 immediately. Unknown updates get an empty 200
 * so Telegram doesn't retry them. The exception is a finished payment: if
 * it can't be recorded the answer is 500, and Telegram sends it again.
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

  const update = (await request.json().catch(() => ({}))) as Update;

  const paid = paymentOf(update);
  if (paid) {
    try {
      await recordPayment(paid.payerId, paid.payment);
      return new Response(null, { status: 200 });
    } catch (err) {
      console.error("[telegram webhook] payment:", err instanceof Error ? err.message : err);
      return new Response(null, { status: 500 });
    }
  }
  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const refusal = await checkPayment(q).catch((err) => {
      console.error("[telegram webhook] pre-checkout:", err instanceof Error ? err.message : err);
      return "Xatolik yuz berdi. Birozdan keyin qayta urinib ko'ring.";
    });
    return NextResponse.json({
      method: "answerPreCheckoutQuery",
      pre_checkout_query_id: q.id,
      ok: refusal === null,
      ...(refusal !== null && { error_message: refusal }),
    });
  }

  try {
    // Blocked / unblocked the bot: keep the teacher's "can't be reached" flag true.
    const access = botAccessChange(update);
    if (access) {
      await (access.blocked ? markBotBlocked : markBotStarted)(access.telegramId);
      return new Response(null, { status: 200 });
    }
    const asksPaySupport = update.message?.text?.startsWith("/paysupport");
    const reply = replyForUpdate(
      update,
      process.env.APP_URL,
      asksPaySupport ? await paySupportText() : ""
    );
    if (reply) {
      // Private /start or /help: the bot can message this user from now on
      // (private chat id = user id). Never let the DB block the reply.
      const from = update.message?.from;
      await (async () => {
        if (from?.id && from.first_name) await ensureStudent(from);
        await markBotStarted(Number(reply.chat_id));
      })().catch((err) =>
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
