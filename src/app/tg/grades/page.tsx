"use client";

import { useState } from "react";
import Link from "next/link";
import { EmptyState, StatusChip } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { LoadScreen, StaleBanner, useTgJson } from "../tg-load";
import { useBack } from "../use-back";
import { Screen, ScreenTitle } from "../tg-ui";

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
      status: "graded" | "returned" | null;
      done: boolean;
      score: number | null;
      comment: string | null;
    }[];
  }[];
}

type Step = Grades["courses"][number]["steps"][number];

function StepChip({ s }: { s: Step }) {
  if (s.status === "graded") {
    return (
      <StatusChip tone="ok" dot={false} className="mono">
        {s.score ?? 0} / {s.maxPoints ?? 0}
      </StatusChip>
    );
  }
  if (s.status === "returned") return <StatusChip tone="err">Qayta ishlang</StatusChip>;
  if (s.done) return <StatusChip tone="acc">Yechildi</StatusChip>;
  return <StatusChip>Bajarilmagan</StatusChip>;
}

/** "Baholarim": score and the mentor's comment per step. */
export default function GradesPage() {
  useBack("/tg");
  const { state, reload } = useTgJson<Grades>("/api/tg/student/grades");
  // UI-only course filter.
  const [only, setOnly] = useState<string | null>(null);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courses } = state.data;
  const total = courses.reduce((a, c) => a + c.score, 0);
  const max = courses.reduce((a, c) => a + c.maxScore, 0);
  const graded = courses.flatMap((c) => c.steps).filter((s) => s.status === "graded");
  const avg = graded.length ? graded.reduce((a, s) => a + (s.score ?? 0), 0) / graded.length : null;
  const shown = only ? courses.filter((c) => c.id === only) : courses;

  return (
    <Screen className="gap-3.5">
      <ScreenTitle>Baholarim</ScreenTitle>
      <StaleBanner state={state} reload={reload} />
      {courses.length === 0 ? (
        <EmptyState glyph="∅" title="Hali baholanadigan topshiriq yo'q" className="py-10">
          Kurs boshlaganingizdan so&apos;ng natijalar shu yerda ko&apos;rinadi.
        </EmptyState>
      ) : (
        <>
          <div className="rise d1 grid grid-cols-2 gap-2">
            <div className="rounded-[12px] bg-acc p-3.5 text-primary-foreground">
              <p className="text-[12px] opacity-80">Jami ball</p>
              <p className="disp tnum text-[30px] leading-tight">
                {total}
                <span className="text-[15px] opacity-70"> / {max}</span>
              </p>
            </div>
            <div className="card p-3.5">
              <p className="subtle text-[12px]">O&apos;rtacha</p>
              <p className="disp tnum text-[30px] leading-tight text-ink">
                {avg === null ? "—" : avg.toFixed(1).replace(/\.0$/, "")}
              </p>
            </div>
          </div>

          {courses.length > 1 && (
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Kurs bo'yicha saralash">
              {[{ id: null, title: "Hammasi" }, ...courses].map((c) => {
                const on = only === c.id;
                return (
                  <button
                    key={c.id ?? "all"}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setOnly(c.id)}
                    className={cn("btn h-11 shrink-0", on && "border-transparent bg-ink text-bg hover:bg-ink")}
                  >
                    {c.title}
                  </button>
                );
              })}
            </div>
          )}

          {shown.map((c) => (
            <section key={c.id} className="rise d2 flex flex-col gap-2" aria-labelledby={`g-${c.id}`}>
              <h2 id={`g-${c.id}`} className="flex items-baseline justify-between gap-2 pt-1">
                <span className="truncate text-[15px] font-semibold text-ink">{c.title}</span>
                <span className="mono subtle shrink-0 text-[12.5px]">
                  {c.score} / {c.maxScore}
                </span>
              </h2>
              {c.steps.length === 0 ? (
                <p className="subtle text-[13px]">Baholanadigan topshiriq yo&apos;q.</p>
              ) : (
                <ul className="card overflow-hidden">
                  {c.steps.map((s) => (
                    <li key={s.stepId} className="border-b border-line last:border-b-0">
                      <Link
                        href={`/tg/s/${s.stepId}`}
                        className="row-h flex min-h-14 flex-col justify-center gap-1 px-3.5 py-3 text-ink no-underline!"
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate text-[14px]">
                            <span className="muted">{s.kind === "test" ? "Test" : "Masala"}:</span> {s.pointTitle}
                          </span>
                          <StepChip s={s} />
                        </span>
                        {s.comment && (
                          <span className="subtle text-[12.5px]">Ustoz: &ldquo;{s.comment}&rdquo;</span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
    </Screen>
  );
}
