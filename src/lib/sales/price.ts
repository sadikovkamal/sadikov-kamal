/** Shared by the server and the browser. */

/** "150 000 so'm" / "300 ⭐". */
export function formatPrice(amount: number, currency: "UZS" | "XTR"): string {
  const n = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return currency === "UZS" ? `${n} so'm` : `${n} ⭐`;
}

export const METHOD_LABEL = {
  provider: "Click / Payme",
  stars: "Telegram Stars",
  manual: "Karta orqali",
  free: "Bepul",
} as const;
