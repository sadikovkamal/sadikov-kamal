/** Exam rules shared by the server and the screens (no I/O). */

export type ExamPhase = "soon" | "open" | "ended";

export function examPhase(
  e: { startsAt: Date | string | null; endsAt: Date | string | null },
  now: number = Date.now()
): ExamPhase {
  if (e.startsAt && new Date(e.startsAt).getTime() > now) return "soon";
  if (e.endsAt && new Date(e.endsAt).getTime() <= now) return "ended";
  return "open";
}

/** When an attempt started at `now` must be handed in; null = no limit. */
export function deadlineOf(
  e: { durationMin: number | null; endsAt: Date | null },
  now: Date
): Date | null {
  const byDuration = e.durationMin ? now.getTime() + e.durationMin * 60_000 : Infinity;
  const at = Math.min(byDuration, e.endsAt?.getTime() ?? Infinity);
  return Number.isFinite(at) ? new Date(at) : null;
}

/** May this student see the right answers of a finished attempt now? */
export function canReview(
  e: { review: "submit" | "end" | "never"; endsAt: Date | string | null },
  now: number = Date.now()
): boolean {
  if (e.review === "never") return false;
  // An exam without an end never "ends": the answers come with the result.
  return e.review === "submit" || !e.endsAt || new Date(e.endsAt).getTime() <= now;
}

/** FNV-1a: the same attempt always gets the same order, nothing is stored. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  // Final mix: ids that differ only in the last characters must still scatter.
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

export function shuffled<T extends { id: string }>(items: readonly T[], seed: string): T[] {
  return items
    .map((item) => ({ item, key: hash(`${seed}:${item.id}`) }))
    .sort((a, b) => a.key - b.key || (a.item.id < b.item.id ? -1 : 1))
    .map((x) => x.item);
}

export const percentOf = (score: number, max: number) => (max > 0 ? Math.round((100 * score) / max) : 0);

/** 7.5 → "7.5", 7 → "7": scores never show float noise. */
export const formatPoints = (n: number) => String(Math.round(n * 100) / 100);

/** 5400 → "1 soat 30 daqiqa". */
export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} soat` : "", m ? `${m} daqiqa` : ""].filter(Boolean).join(" ") || "0 daqiqa";
}

/** Seconds → "1:05:09" / "05:09". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ""}${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
