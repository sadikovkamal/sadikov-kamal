import { cn } from "@/lib/utils";
import { initials } from "./tg-ui";

export interface RankRow {
  place: number;
  name: string;
  me: boolean;
  /** Main figure on the right. */
  value: string;
  /** Small line under the name. */
  hint?: string;
}

const MEDAL = ["bg-warn-soft text-warn", "bg-s3 text-ink2", "bg-acc-soft text-acc-ink"];

/** Places, best first; my row stands out (and stays when I'm far below). */
export function RankingList({ rows }: { rows: RankRow[] }) {
  return (
    <ol className="card rise d1 overflow-hidden">
      {rows.map((r, i) => (
        <li
          key={i}
          aria-current={r.me || undefined}
          className={cn(
            "flex min-h-14 items-center gap-3 border-b border-line px-3.5 py-2 last:border-b-0",
            r.me && "bg-acc-soft",
            // A jump in places: I'm shown under the top.
            i > 0 && r.place > rows[i - 1]!.place + 1 && r.me && "border-t-4 border-t-bg"
          )}
        >
          <span
            className={cn(
              "tnum flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
              MEDAL[r.place - 1] ?? "text-ink3"
            )}
          >
            {r.place}
          </span>
          <span className="av size-8 shrink-0" aria-hidden>
            {initials(r.name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-medium text-ink">
              {r.name}
              {r.me && <span className="acc ml-1.5 text-[12px]">siz</span>}
            </span>
            {r.hint && <span className="subtle tnum block text-[12px]">{r.hint}</span>}
          </span>
          <span className="tnum text-[15px] font-semibold text-ink">{r.value}</span>
        </li>
      ))}
    </ol>
  );
}
