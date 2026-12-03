import { sendMessagePayload } from "./bot-api";
import { constantTimeEqual } from "./init-data";

/** X-Telegram-Bot-Api-Secret-Token check. False when either side is empty. */
export function checkWebhookSecret(
  provided: string | null,
  expected: string | undefined
): boolean {
  if (!expected || !provided) return false;
  return constantTimeEqual(provided, expected);
}

/** The slice of a Telegram Update this handler reads. */
interface Update {
  message?: {
    text?: string;
    chat?: { id?: number; type?: string };
    from?: { first_name?: string };
  };
}

const START_TEXT = (name: string) =>
  `Assalomu alaykum${name ? `, ${name}` : ""}! Bu Sadikov Kamal matematika ` +
  `platformasining boti. Darslar va topshiriqlarni ko'rish uchun ` +
  `"Ilovani ochish" tugmasini bosing.`;

/** Short student guide (roadmap 9.2.2). Plain text: no parse_mode. */
export const HELP_TEXT = [
  `Qisqa yo'riqnoma`,
  ``,
  `1. "Ilovani ochish" tugmasini (yoki pastdagi menyu tugmasini) bosing.`,
  `2. "Kurslarim" — o'qituvchingiz biriktirgan kurslar. Kursni tanlab, darslarni ketma-ket o'ting: ` +
    `pastdagi tugmalar yoki ekranni chapga/o'ngga surish bilan.`,
  `3. Test: javobni tanlang yoki yozing va yuboring — natija darhol chiqadi.`,
  `4. Masala: yechimni qog'ozga yozib, 1–5 ta rasmga oling (JPEG, PNG yoki GIF, har biri 2 MB gacha) va yuboring. ` +
    `O'qituvchi baholagach, sizga xabar keladi.`,
  `5. "Baholarim" — ballaringiz va o'qituvchi izohlari.`,
  ``,
  `Muddat tugashidan bir kun oldin eslatma keladi. Muddat tugagach yechim qabul qilinmaydi.`,
  `Taklif havolasi ishlamasa yoki kurs ko'rinmasa, o'qituvchingizga yozing.`,
].join("\n");

/**
 * Build the sendMessage reply for /start, /start <payload>, /help (also
 * the /cmd@BotName form). Null for everything else. Only private chats:
 * Telegram rejects web_app inline buttons in groups.
 *
 * shortcut: the /start payload is ignored; Phase 4.3 invites use
 * ?startapp=<token>, which reaches the Mini App as start_param instead.
 */
export function replyForUpdate(update: Update, appUrl: string | undefined) {
  const msg = update.message;
  const chatId = msg?.chat?.id;
  if (!msg?.text || typeof chatId !== "number" || msg.chat?.type !== "private") {
    return null;
  }
  const command = /^\/(start|help)(?:@\w+)?(?:\s|$)/.exec(msg.text)?.[1];
  if (!command) return null;

  const text = command === "start" ? START_TEXT(msg.from?.first_name ?? "") : HELP_TEXT;
  return sendMessagePayload(chatId, text, {
    webAppButton: appUrl
      ? { text: "Ilovani ochish", url: `${appUrl.replace(/\/$/, "")}/tg` }
      : undefined,
  });
}
