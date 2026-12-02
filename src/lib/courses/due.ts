// Deadlines are entered and shown in Tashkent time (UTC+5, no DST), the
// same on server and client, so SSR and hydration agree.
// shortcut: one fixed zone for every teacher; add a per-user zone if the
// platform ever serves other regions.
const OFFSET_MS = 5 * 60 * 60 * 1000;

/** Date → `YYYY-MM-DDTHH:mm` for <input type="datetime-local">. */
export function toDueInput(d: Date | string | null): string {
  if (!d) return "";
  return new Date(new Date(d).getTime() + OFFSET_MS).toISOString().slice(0, 16);
}

/** `YYYY-MM-DDTHH:mm` (Tashkent) → Date; "" → null; garbage → undefined. */
export function fromDueInput(s: string): Date | null | undefined {
  if (s === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}:00+05:00`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** `dd.mm.yyyy HH:mm` in Tashkent time. */
export function formatDue(d: Date | string): string {
  const [date, time] = toDueInput(d).split("T");
  const [y, m, day] = date!.split("-");
  return `${day}.${m}.${y} ${time}`;
}
