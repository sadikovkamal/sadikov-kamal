import "server-only";

/**
 * Mini App deep links: `https://t.me/<bot>?startapp=<param>`. Telegram
 * allows [A-Za-z0-9_-]{1,64} in the parameter:
 *   c_<course id, no dashes>[_<PROMO>]  course offer, promo pre-filled
 *   m_<22-char token>                   "become my teacher" (mentor) link
 *   e_<exam id, no dashes>              olympiad / test
 *   p_<code>                            public problem or test question
 *   <22-char token>                     invite made on the web panel
 */
export type StartParam =
  | { kind: "course"; courseId: string; promo: string | null }
  | { kind: "exam"; examId: string }
  | { kind: "item"; code: string }
  | { kind: "mentor"; token: string }
  | { kind: "invite"; token: string };

export const TOKEN = /^[A-Za-z0-9_-]{22}$/;
export const PROMO_CODE = /^[A-Z0-9]{4,24}$/;

const dashed = (h: string) =>
  `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;

export function parseStartParam(raw: string | null | undefined): StartParam | null {
  if (!raw) return null;
  const course = /^c_([0-9a-f]{32})(?:_([A-Za-z0-9]{4,24}))?$/.exec(raw);
  if (course) {
    return {
      kind: "course",
      courseId: dashed(course[1]!),
      promo: course[2]?.toUpperCase() ?? null,
    };
  }
  const exam = /^e_([0-9a-f]{32})$/.exec(raw);
  if (exam) return { kind: "exam", examId: dashed(exam[1]!) };
  const item = /^p_([PT]\d{7,12})$/.exec(raw);
  if (item) return { kind: "item", code: item[1]! };
  if (raw.startsWith("m_") && TOKEN.test(raw.slice(2))) return { kind: "mentor", token: raw.slice(2) };
  return TOKEN.test(raw) ? { kind: "invite", token: raw } : null;
}

/** Null without TELEGRAM_BOT_USERNAME. */
export function startAppUrl(param: string): string | null {
  const bot = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
  return bot ? `https://t.me/${bot}?startapp=${param}` : null;
}

export const courseLink = (courseId: string, promo?: string) =>
  startAppUrl(`c_${courseId.replaceAll("-", "")}${promo ? `_${promo}` : ""}`);

export const examLink = (examId: string) => startAppUrl(`e_${examId.replaceAll("-", "")}`);
export const itemLink = (code: string) => startAppUrl(`p_${code}`);

export const mentorLink = (token: string) => startAppUrl(`m_${token}`);
