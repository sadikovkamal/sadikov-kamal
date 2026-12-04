"use client";

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { LoadScreen, useTgJson } from "../tg-load";
import { useBack } from "../use-back";
import { Chip, KindIcon, Screen, ScreenTitle } from "../tg-ui";

// Markdown + KaTeX is a minor, below-the-fold part of this screen: split it
// (and its KaTeX CSS) out of the page's initial chunk.
const TgMarkdown = dynamic(() => import("../tg-markdown").then((m) => m.TgMarkdown), {
  loading: () => <div className="skeleton h-4 w-2/3" aria-hidden />,
});

interface Grades {
  courses: {
    id: string;
    title: string;
    score: number;
    maxScore: number;
    steps: {
      stepId: string;
      kind: "test" | "problem";
      pointTitle: string;
      maxPoints: number | null;
      status: "submitted" | "graded" | "returned" | null;
      score: number | null;
      comment: string | null;
      solutions: string[] | null;
    }[];
  }[];
}

const STATUS = {
  submitted: { label: "Tekshirilmoqda", tone: "warning" },
  graded: { label: "Baholandi", tone: "success" },
  returned: { label: "Qayta yuboring", tone: "danger" },
} as const;

/** "Baholarim": score, teacher comment and (when allowed) solutions per step. */
export default function GradesPage() {
  useBack();
  const [filter, setFilter] = useState<string | null>(null);
  const { state, reload } = useTgJson<Grades>("/api/tg/student/grades");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courses } = state.data;
  const total = courses.reduce((a, c) => a + c.score, 0);
  const max = courses.reduce((a, c) => a + c.maxScore, 0);
  const shown = filter ? courses.filter((c) => c.id === filter) : courses;

  return (
    <Screen>
      <ScreenTitle title="Baholarim" />
      {courses.length === 0 ? (
        <p className="rounded-2xl bg-muted px-4 py-10 text-center text-sm text-muted-foreground">
          Hali baholanadigan topshiriq yo&apos;q.
        </p>
      ) : (
        <>
          <div className="animate-rise grid grid-cols-2 gap-2.5" style={{ "--i": 1 } as React.CSSProperties}>
            <div className="rounded-2xl bg-[#1e3a6e] p-4 text-white">
              <p className="text-xs text-[#c9d4ec]">Jami ball</p>
              <p className="font-display text-4xl leading-tight tabular-nums">{total}</p>
            </div>
            <div className="surface-card p-4">
              <p className="text-xs text-muted-foreground">Natija</p>
              <p className="font-display text-4xl leading-tight tabular-nums">
                {max > 0 ? Math.round((total / max) * 100) : 0}
                <span className="text-2xl text-muted-foreground">%</span>
              </p>
            </div>
          </div>

          {courses.length > 1 && (
            <div role="tablist" aria-label="Kurs bo'yicha" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {[{ id: null, title: "Hammasi" }, ...courses].map((c) => {
                const active = filter === c.id;
                return (
                  <button
                    key={c.id ?? "all"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(c.id)}
                    className={`h-9 shrink-0 rounded-full px-4 text-sm transition-colors ${
                      active ? "bg-foreground text-background" : "border border-border bg-card"
                    }`}
                  >
                    {c.title}
                  </button>
                );
              })}
            </div>
          )}

          {shown.map((c) => (
            <section key={c.id} className="space-y-2.5">
              <h2 className="flex items-baseline justify-between gap-3">
                <span className="text-[15px] font-semibold">{c.title}</span>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {c.score} / {c.maxScore}
                </span>
              </h2>
              <ul className="space-y-2">
                {c.steps.map((s, i) => {
                  const st = s.status ? STATUS[s.status] : null;
                  return (
                    <li
                      key={s.stepId}
                      className="surface-card animate-rise space-y-2 p-3.5 text-sm"
                      style={{ "--i": i } as React.CSSProperties}
                    >
                      <Link href={`/tg/s/${s.stepId}`} className="flex items-start justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <KindIcon kind={s.kind} className="size-8" />
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{s.pointTitle}</span>
                            <span className="block text-xs text-muted-foreground">
                              {s.kind === "test" ? "Test" : "Masala"} · {st ? st.label : "Topshirilmagan"}
                            </span>
                          </span>
                        </span>
                        <Chip tone={s.status === "graded" ? "success" : st ? st.tone : "neutral"} className="tabular-nums">
                          {s.score ?? "—"} / {s.maxPoints ?? 0}
                        </Chip>
                      </Link>
                      {s.comment && (
                        <p className="rounded-lg bg-muted px-3 py-2 text-muted-foreground">
                          <span className="font-medium text-foreground">O&apos;qituvchi:</span> {s.comment}
                        </p>
                      )}
                      {s.solutions?.map((md, i) => (
                        <details key={i} className="group rounded-lg bg-gold-soft/60 px-3 py-2">
                          <summary className="cursor-pointer text-sm font-medium text-gold-strong">
                            Yechim {s.solutions!.length > 1 ? i + 1 : ""}
                          </summary>
                          <TgMarkdown source={md} className="mt-2 text-sm" />
                        </details>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}
    </Screen>
  );
}
