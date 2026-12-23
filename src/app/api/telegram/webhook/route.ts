import { NextResponse } from "next/server";
import {
  botAccessChange,
  checkWebhookSecret,
  commandOf,
  paymentOf,
  replyForUpdate,
  type ReplyData,
  type Update,
} from "@/lib/telegram/webhook";
import { ensureStudent, markBotBlocked, markBotStarted } from "@/lib/students/mutations";
import { formatDue } from "@/lib/courses/due";
import { listExams } from "@/lib/exams/student";
import { formatDuration } from "@/lib/exams/rules";
import { practiceStats, problemOfDay } from "@/lib/practice/bank";
import { checkPayment, paySupportText, recordPayment } from "@/lib/sales/orders";

/** Register who writes, and load what the asked-for reply shows. */
async function replyData(update: Update): Promise<ReplyData> {
  const command = commandOf(update);
  const from = update.message?.from;
  const studentId = from?.id && from.first_name ? await ensureStudent(from) : null;
  await markBotStarted(Number(update.message!.chat!.id));
  switch (command) {
    case "paysupport":
      return { paySupport: await paySupportText() };
    case "start":
    case "olimpiadalar": {
      if (!studentId) return {};
      const live = (await listExams(studentId)).filter((e) => e.phase !== "ended");
      const exams = command === "start" ? live.filter((e) => e.kind === "olympiad").slice(0, 1) : live.slice(0, 5);
      return {
        exams: exams.map((e) => ({
          id: e.id,
          title: e.title,
          when: [
            e.phase === "soon" ? `🗓 ${formatDue(e.startsAt!)}` : e.endsAt ? `🟢 Hozir · ${formatDue(e.endsAt)} gacha` : "🟢 Doim ochiq",
            e.durationMin && `⏱ ${formatDuration(e.durationMin)}`,
            `${e.questions} savol`,
          ]
            .filter(Boolean)
            .join(" · "),
        })),
      };
    }
    case "masala":
      return { today: await problemOfDay() };
    case "natijalar":
      return studentId ? { stats: await practiceStats(studentId) } : {};
    default:
      return {};
  }
}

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
    if (commandOf(update)) {
      // A private message: the bot can write to this user from now on
      // (private chat id = user id). Never let the DB block the reply.
      const data = await replyData(update).catch((err) => {
        console.error("[telegram webhook] reply data:", err instanceof Error ? err.message : err);
        return {};
      });
      return NextResponse.json({ method: "sendMessage", ...replyForUpdate(update, process.env.APP_URL, data) });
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
