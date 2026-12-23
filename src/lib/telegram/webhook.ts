import { sendMessagePayload } from "./bot-api";
import { constantTimeEqual } from "./init-data";
import type { TelegramProfile } from "@/lib/students/mutations";

/** X-Telegram-Bot-Api-Secret-Token check. False when either side is empty. */
export function checkWebhookSecret(
  provided: string | null,
  expected: string | undefined
): boolean {
  if (!expected || !provided) return false;
  return constantTimeEqual(provided, expected);
}

/** The slice of a Telegram Update this handler reads. */
export interface Update {
  my_chat_member?: {
    chat?: { id?: number; type?: string };
    new_chat_member?: { status?: string };
  };
  message?: {
    text?: string;
    chat?: { id?: number; type?: string };
    from?: TelegramProfile;
    successful_payment?: SuccessfulPayment;
    /** "Allow the bot to message you" accepted in the Mini App. */
    write_access_allowed?: object;
  };
  pre_checkout_query?: PreCheckoutQuery;
}

export interface PreCheckoutQuery {
  id: string;
  invoice_payload?: string;
  currency?: string;
  total_amount?: number;
}

export interface SuccessfulPayment {
  invoice_payload?: string;
  telegram_payment_charge_id?: string;
  provider_payment_charge_id?: string;
}

/** A finished payment and who paid, or null. */
export function paymentOf(update: Update): { payerId: number; payment: SuccessfulPayment } | null {
  const m = update.message;
  const payerId = m?.from?.id ?? m?.chat?.id;
  return m?.successful_payment && typeof payerId === "number"
    ? { payerId, payment: m.successful_payment }
    : null;
}

const START_TEXT = (name: string) =>
  `Assalomu alaykum${name ? `, ${name}` : ""}! Bu Sadikov Kamal matematika ` +
  `platformasining boti. Kurslarni ko'rish va sotib olish uchun ` +
  `"Ilovani ochish" tugmasini bosing.`;

/** Short student guide (roadmap 9.2.2). Plain text: no parse_mode. */
export const HELP_TEXT = [
  `Qisqa yo'riqnoma`,
  ``,
  `1. "Ilovani ochish" tugmasini (yoki pastdagi menyu tugmasini) bosing.`,
  `2. Kursni sotib oling yoki promokodni kiriting — kurs darhol ochiladi.`,
  `3. Kurs sahifasida "Ustozni belgilash" tugmasini bosib, havolani ustozingizga yuboring.`,
  `4. Test: javobni tanlang yoki yozing — natija darhol chiqadi.`,
  `5. Masala: daftaringizda yeching va "Yechdim" tugmasini bosing. Hech narsa yuborish shart emas: ` +
    `daftaringizni ustozingiz ko'rib, ball qo'yadi.`,
  `6. "Baholarim" — ballaringiz va ustozingiz izohlari.`,
  ``,
  `Ustozlarga: o'quvchi yuborgan havolani oching. Masalalarning javob va yechimlari faqat sizga ko'rinadi.`,
  ``,
  `To'lov bo'yicha savollar: /paysupport`,
].join("\n");

/**
 * `my_chat_member` in a private chat: the user blocked ("kicked") or
 * unblocked ("member") the bot, or let it write from the Mini App. Null
 * for anything else.
 */
export function botAccessChange(
  update: Update
): { telegramId: number; blocked: boolean } | null {
  const allowed = update.message;
  if (allowed?.write_access_allowed && allowed.chat?.type === "private" && typeof allowed.chat.id === "number") {
    return { telegramId: allowed.chat.id, blocked: false };
  }
  const m = update.my_chat_member;
  const id = m?.chat?.id;
  const status = m?.new_chat_member?.status;
  if (typeof id !== "number" || m?.chat?.type !== "private") return null;
  if (status === "kicked") return { telegramId: id, blocked: true };
  if (status === "member") return { telegramId: id, blocked: false };
  return null;
}

/**
 * Build the sendMessage reply for /start, /start <payload>, /help and
 * /paysupport (also the /cmd@BotName form). Null for everything else. Only private chats:
 * Telegram rejects web_app inline buttons in groups.
 *
 * shortcut: the /start payload is ignored; Phase 4.3 invites use
 * ?startapp=<token>, which reaches the Mini App as start_param instead.
 */
export function replyForUpdate(
  update: Update,
  appUrl: string | undefined,
  paySupport: string
) {
  const msg = update.message;
  const chatId = msg?.chat?.id;
  if (!msg?.text || typeof chatId !== "number" || msg.chat?.type !== "private") {
    return null;
  }
  const command = /^\/(start|help|paysupport)(?:@\w+)?(?:\s|$)/.exec(msg.text)?.[1];
  if (!command) return null;

  const text =
    command === "start"
      ? START_TEXT(msg.from?.first_name ?? "")
      : command === "help"
        ? HELP_TEXT
        : paySupport;
  return sendMessagePayload(chatId, text, {
    webAppButton: appUrl
      ? { text: "Ilovani ochish", url: `${appUrl.replace(/\/$/, "")}/tg` }
      : undefined,
  });
}
