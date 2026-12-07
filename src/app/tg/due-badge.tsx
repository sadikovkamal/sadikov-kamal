"use client";

import { useEffect, useState } from "react";
import { formatDue } from "@/lib/courses/due";

/** Current time, refreshed every minute (render stays pure). */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "2 kun 3 soat qoldi" — the two largest units, minutes only under a day. */
export function remainingText(ms: number): string {
  if (ms < MINUTE) return "1 daqiqadan kam qoldi";
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const parts =
    days > 0
      ? [`${days} kun`, hours > 0 ? `${hours} soat` : ""]
      : hours > 0
        ? [`${hours} soat`, minutes > 0 ? `${minutes} daqiqa` : ""]
        : [`${minutes} daqiqa`];
  return `${parts.filter(Boolean).join(" ")} qoldi`;
}

/**
 * A deadline (Tashkent time) with what's left of it: muted while there is
 * time, warning-colored in the last 24 hours, a "Muddat tugagan" badge
 * after. `done`: the work is in, so no alarm colors.
 */
export function DueBadge({
  dueAt,
  done = false,
  compact = false,
}: {
  dueAt: string;
  done?: boolean;
  compact?: boolean;
}) {
  const now = useNow();
  const left = new Date(dueAt).getTime() - now;
  if (Number.isNaN(left)) return null;
  if (left <= 0) {
    return (
      <span
        className={
          done
            ? "text-xs text-muted-foreground"
            : "inline-block rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive"
        }
      >
        Muddat tugagan{compact ? "" : ` · ${formatDue(dueAt)}`}
      </span>
    );
  }
  const soon = left < DAY && !done;
  return (
    <span className={`text-xs ${soon ? "font-medium text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}>
      {compact ? "" : `Muddat: ${formatDue(dueAt)} · `}
      {remainingText(left)}
    </span>
  );
}
