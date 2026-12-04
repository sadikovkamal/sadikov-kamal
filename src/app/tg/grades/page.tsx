"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { LoadScreen, useTgJson } from "../tg-load";
import { useBack } from "../use-back";

// Markdown + KaTeX is a minor, below-the-fold part of this screen: split it
// (and its KaTeX CSS) out of the page's initial chunk.
const TgMarkdown = dynamic(() => import("../tg-markdown").then((m) => m.TgMarkdown), {
  loading: () => <div className="h-4 w-2/3 animate-pulse rounded bg-muted" aria-hidden />,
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
  submitted: "Tekshirilmoqda",
  graded: "Baholandi",
  returned: "Qaytarildi",
} as const;

/** "Baholarim": score, teacher comment and (when allowed) solutions per step. */
export default function GradesPage() {
  useBack();
  const { state, reload } = useTgJson<Grades>("/api/tg/student/grades");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courses } = state.data;
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-lg font-semibold">Baholarim</h1>
      {courses.length === 0 && <p className="text-sm text-muted-foreground">Hali baholanadigan topshiriq yo&apos;q.</p>}
      {courses.map((c) => (
        <section key={c.id} className="space-y-2">
          <h2 className="font-semibold">
            {c.title} · {c.score} / {c.maxScore}
          </h2>
          <ul className="space-y-2">
            {c.steps.map((s) => (
              <li key={s.stepId} className="space-y-1 rounded-xl bg-card p-3 text-sm">
                <Link href={`/tg/s/${s.stepId}`} className="flex justify-between gap-2">
                  <span>
                    {s.kind === "test" ? "Test" : "Masala"} · {s.pointTitle}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {s.score ?? "—"} / {s.maxPoints ?? 0}
                  </span>
                </Link>
                <p className="text-xs text-muted-foreground">{s.status ? STATUS[s.status] : "Topshirilmagan"}</p>
                {s.comment && <p className="text-muted-foreground">O&apos;qituvchi: {s.comment}</p>}
                {s.solutions?.map((md, i) => (
                  <details key={i}>
                    <summary className="cursor-pointer text-accent-brand">Yechim {s.solutions!.length > 1 ? i + 1 : ""}</summary>
                    <TgMarkdown source={md} className="text-sm" />
                  </details>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
