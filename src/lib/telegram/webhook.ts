import { escapeHtml, sendMessagePayload, type AppButton } from "./bot-api";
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

/** Short student guide (roadmap 9.2.2), HTML. */
export const HELP_TEXT = [
  `<b>Qisqa yo'riqnoma</b>`,
  ``,
  `🏆 <b>Olimpiadalar.</b> Vaqti kelganda «Boshlash»ni bosing. Javoblar o'zi saqlanadi, vaqt tugasa ish o'zi topshiriladi.`,
  ``,
  `📐 <b>Masalalar va testlar.</b> Mavzu va darajani tanlab mashq qiling. Javobi to'g'ri chiqqan har bir masala reytingda ball beradi.`,
  ``,
  `🎓 <b>Kurslar.</b> Sotib oling yoki promokodni kiriting — kurs darhol ochiladi. Kurs sahifasidagi «Ustozni belgilash» havolasini ustozingizga yuboring.`,
  ``,
  `✍️ <b>Kursdagi masala.</b> Daftaringizda yeching va «Yechdim»ni bosing: ustozingiz daftarni ko'rib, ball qo'yadi. Ballar «Baholarim»da.`,
  ``,
  `👩‍🏫 <b>Ustozlarga.</b> O'quvchi yuborgan havolani oching. Kurs masalalarining yechimi faqat sizga ko'rinadi.`,
  ``,
  `To'lov bo'yicha savollar: /paysupport`,
].join("\n");

export type BotCommand = "start" | "help" | "paysupport" | "olimpiadalar" | "masala" | "natijalar" | "kurslar";

/** The command of a private message; other words get the menu ("other"). */
export function commandOf(update: Update): BotCommand | "other" | null {
  const msg = update.message;
  if (!msg?.text || typeof msg.chat?.id !== "number" || msg.chat.type !== "private") return null;
  const m = /^\/(start|help|paysupport|olimpiadalar|masala|natijalar|kurslar)(?:@\w+)?(?:\s|$)/.exec(msg.text);
  return (m?.[1] as BotCommand | undefined) ?? "other";
}

/** What some replies show; the webhook route loads only what is needed. */
export interface ReplyData {
  paySupport?: string;
  /** Exams on now or coming, soonest first. */
  exams?: { id: string; title: string; when: string }[];
  /** Today's problem; `text` is null when it holds formulas a chat can't show. */
  today?: { code: string; text: string | null } | null;
  stats?: { points: number; place: number | null; problems: number; tests: number; exams: number };
}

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
 * The sendMessage reply to a private message, or null (groups, other
 * updates: Telegram rejects web_app buttons in groups).
 *
 * shortcut: the /start payload is ignored; links use ?startapp=<param>,
 * which reaches the Mini App as start_param instead.
 */
export function replyForUpdate(update: Update, appUrl: string | undefined, data: ReplyData = {}) {
  const command = commandOf(update);
  if (!command) return null;
  const msg = update.message!;
  const base = appUrl?.replace(/\/$/, "");
  const to = (text: string, path = ""): AppButton => ({ text, url: `${base}/tg${path}` });
  const menu = [
    [to("🚀 Ilovani ochish")],
    [to("🏆 Olimpiadalar", "/o"), to("📐 Masalalar", "/p")],
    [to("📝 Testlar", "/p?kind=test"), to("🎓 Kurslar", "/courses")],
    [to("📊 Natijalarim", "/profile"), to("🥇 Reyting", "/ranking")],
  ];
  const reply = (text: string, buttons: AppButton[][]) =>
    sendMessagePayload(msg.chat!.id!, text, { html: true, ...(base && { buttons }) });
  const exams = data.exams ?? [];

  switch (command) {
    case "start": {
      const name = msg.from?.first_name;
      const next = exams[0];
      return reply(
        [
          `<b>Assalomu alaykum${name ? `, ${escapeHtml(name)}` : ""}!</b> 👋`,
          ``,
          `Bu — <b>Sadikov Kamal</b> matematika platformasi:`,
          `🏆 olimpiada va vaqtli testlar`,
          `📐 mavzu va daraja bo'yicha masalalar`,
          `🥇 reyting va natijalar`,
          `🎓 bosqichma-bosqich kurslar`,
          ...(next ? [``, `<b>Yaqin olimpiada:</b> ${escapeHtml(next.title)}`, next.when] : []),
          ``,
          `Bo'limni tanlang 👇`,
        ].join("\n"),
        menu
      );
    }
    case "olimpiadalar":
      return exams.length
        ? reply(
            [`🏆 <b>Olimpiadalar va testlar</b>`, ...exams.flatMap((e) => [``, `<b>${escapeHtml(e.title)}</b>`, e.when])].join("\n"),
            [
              ...exams.map((e) => [to(e.title.length > 40 ? `${e.title.slice(0, 39)}…` : e.title, `/o/${e.id}`)]),
              [to("Barchasi", "/o")],
            ]
          )
        : reply(
            `🏆 Hozircha rejalashtirilgan olimpiada yo'q.\n\nShu orada masalalar yechib, reytingda ko'tariling.`,
            [[to("📐 Masalalar", "/p"), to("📝 Testlar", "/p?kind=test")]]
          );
    case "masala":
      return data.today
        ? reply(
            `📐 <b>Kun masalasi</b>\n\n${data.today.text ? escapeHtml(data.today.text) : "Bugungi masala tayyor — ilovada oching va javobingizni tekshiring."}`,
            [[to("Yechish", `/p/${data.today.code}`)], [to("Boshqa masalalar", "/p")]]
          )
        : reply(`📐 Masalalar tez orada qo'shiladi.`, menu);
    case "natijalar": {
      const s = data.stats;
      return reply(
        s && (s.points > 0 || s.exams > 0 || s.problems > 0 || s.tests > 0)
          ? [
              `📊 <b>Natijalaringiz</b>`,
              ``,
              `Reyting balli: <b>${s.points}</b>${s.place ? ` · ${s.place}-o'rin` : ""}`,
              `Yechilgan masalalar: <b>${s.problems}</b>`,
              `To'g'ri testlar: <b>${s.tests}</b>`,
              `Olimpiada va testlar: <b>${s.exams}</b>`,
            ].join("\n")
          : `📊 Hali natija yo'q. Birinchi masalani yeching — reytingda paydo bo'lasiz.`,
        [[to("📊 Batafsil", "/profile"), to("🥇 Reyting", "/ranking")]]
      );
    }
    case "kurslar":
      return reply(
        `🎓 <b>Kurslar</b>\n\nBosqichma-bosqich darslar, masalalar va testlar. Promokodingiz bo'lsa, o'sha yerda kiriting.`,
        [[to("🎓 Kurslarni ochish", "/courses")]]
      );
    case "help":
      return reply(HELP_TEXT, menu);
    case "paysupport":
      return reply(escapeHtml(data.paySupport ?? ""), [[to("🚀 Ilovani ochish")]]);
    case "other":
      return reply(`Men tugmalar orqali ishlayman. Kerakli bo'limni tanlang 👇`, menu);
  }
}
