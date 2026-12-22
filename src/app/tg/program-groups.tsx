"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";

export interface ProgramRef {
  id: string;
  title: string;
  grade: string | null;
}

/** Folded / unfolded groups of a list, kept for this Telegram session. */
function useOpenGroups(key: string) {
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try {
      return typeof window === "undefined" ? {} : JSON.parse(sessionStorage.getItem(key) ?? "{}");
    } catch {
      return {};
    }
  });
  const set = (id: string, value: boolean) => {
    const next = { ...open, [id]: value };
    setOpen(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      // optional
    }
  };
  return [open, set] as const;
}

/**
 * Courses under their programs ("katta kurslar"), each program foldable.
 * `rows` come sorted by program from the server. A list without programs
 * stays a plain list.
 */
export function ProgramGroups<T extends { id: string; program: ProgramRef | null }>({
  name,
  rows,
  openId,
  children,
}: {
  /** Session key: one per list. */
  name: string;
  rows: T[];
  /** The course whose group starts unfolded. */
  openId?: string;
  children: (row: T) => React.ReactNode;
}) {
  const [open, setOpen] = useOpenGroups(`tg:groups:${name}`);
  const groups: { id: string; program: ProgramRef | null; rows: T[] }[] = [];
  for (const r of rows) {
    const id = r.program?.id ?? "none";
    const last = groups.at(-1);
    if (last?.id === id) last.rows.push(r);
    else groups.push({ id, program: r.program, rows: [r] });
  }
  const list = (items: T[]) => (
    <ul className="flex flex-col gap-2">
      {items.map((r) => (
        <li key={r.id} className="rise">
          {children(r)}
        </li>
      ))}
    </ul>
  );
  if (groups.length === 1 && !groups[0]!.program) return list(rows);
  return (
    <div className="flex flex-col gap-2">
      {groups.map((g) => {
        const isOpen = open[g.id] ?? (groups.length === 1 || g.rows.some((r) => r.id === openId));
        const panel = `${name}-${g.id}`;
        return (
          <section key={g.id} className="flex flex-col gap-2">
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panel}
                onClick={() => setOpen(g.id, !isOpen)}
                className="flex min-h-12 w-full items-center gap-2.5 rounded-[10px] bg-s2 px-3 py-2 text-left transition-colors hover:bg-s3"
              >
                <ChevronRight
                  className={`size-4 shrink-0 text-ink3 transition-transform ${isOpen ? "rotate-90" : ""}`}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 text-[14px] font-semibold text-ink">
                  {g.program?.title ?? "Alohida kurslar"}
                  {g.program?.grade && <span className="subtle ml-2 text-[12px] font-normal">{g.program.grade}</span>}
                </span>
                <span className="subtle shrink-0 text-[12px]">
                  <span className="mono">{g.rows.length}</span> kurs
                </span>
              </button>
            </h3>
            <div id={panel} hidden={!isOpen}>
              {isOpen && list(g.rows)}
            </div>
          </section>
        );
      })}
    </div>
  );
}
