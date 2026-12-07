import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Deterministic formatters — `toLocaleString("uz-UZ")` depends on the
// host's ICU data (Node without full ICU returns invariant output while
// the browser localizes), which causes hydration mismatches. We
// hand-format instead, always in Tashkent time: Uzbekistan is a fixed
// UTC+5 with no daylight saving, so shifting the instant and reading the
// UTC accessors is exact and identical on server and client.

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** The instant shifted so its UTC accessors read Tashkent wall time. */
function tashkentParts(d: Date | string): Date {
  const date = typeof d === "string" ? new Date(d) : d
  return new Date(date.getTime() + TASHKENT_OFFSET_MS)
}

/** `dd.mm.yyyy` in Tashkent time. */
export function formatDate(d: Date | string): string {
  const t = tashkentParts(d)
  return `${pad2(t.getUTCDate())}.${pad2(t.getUTCMonth() + 1)}.${t.getUTCFullYear()}`
}

/** `dd.mm.yyyy HH:mm` in Tashkent time. */
export function formatDateTime(d: Date | string): string {
  const t = tashkentParts(d)
  return `${formatDate(d)} ${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`
}

/** `yyyy-mm-dd` calendar day in Tashkent — the key for per-day buckets. */
export function tashkentDayKey(d: Date | string): string {
  const t = tashkentParts(d)
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`
}

/** Group digits with a non-breaking space (uz-UZ convention: 1 234). */
export function formatCount(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ")
}
