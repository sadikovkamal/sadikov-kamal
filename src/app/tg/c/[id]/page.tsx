"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, Circle, Lock } from "lucide-react";
import { DueBadge } from "../../due-badge";
import { LoadScreen, StaleBanner, useTgJson } from "../../tg-load";
import { useBack } from "../../use-back";

// Markdown + KaTeX is a minor, below-the-fold part of this screen: split it
// (and its KaTeX CSS) out of the page's initial chunk.
const TgMarkdown = dynamic(() => import("../../tg-markdown").then((m) => m.TgMarkdown), {
  loading: () => <div className="h-4 w-2/3 animate-pulse rounded bg-muted" aria-hidden />,
});

interface StepRow {
  id: string;
  kind: "text" | "video" | "test" | "problem";
  completed: boolean;
  locked: boolean;
  // Latest attempt, on graded steps. Optional: older API answers lack them.
  status?: "submitted" | "graded" | "returned" | null;
  score?: number | null;
  isCorrect?: boolean | null;
  maxPoints?: number | null;
  dueAt?: string | null;
}
interface CourseView {
  course: { id: string; title: string; descriptionMd: string; teacherName: string; sequentialUnlock: boolean };
  progress: { total: number; completed: number; percent: number };
  /** First open, unfinished step (newer API answers). */
  resumeStepId?: string | null;
  chapters: {
    id: string;
    title: string;
    stages: { id: string; title: string; points: { id: string; title: string; locked: boolean; steps: StepRow[] }[] }[];
  }[];
}

const KIND_LABEL: Record<StepRow["kind"], string> = {
  text: "Matn",
  video: "Video",
  test: "Test",
  problem: "Masala",
};

const TONE = {
  muted: "text-muted-foreground",
  warn: "text-amber-600 dark:text-amber-400",
  bad: "text-destructive",
} as const;

/** Status word for a step's latest attempt, or null when there is none. */
function stepStatus(s: StepRow): { text: string; tone: keyof typeof TONE } | null {
  if (!s.status) return null;
  if (s.status === "submitted") return { text: "Tekshirilmoqda", tone: "muted" };
  if (s.status === "returned") return { text: "Qaytarildi — qayta yuboring", tone: "warn" };
  if (s.kind === "test" && typeof s.isCorrect === "boolean") {
    return s.isCorrect ? { text: "To'g'ri", tone: "muted" } : { text: "Noto'g'ri", tone: "bad" };
  }
  return { text: "Baholandi", tone: "muted" };
}

/** Keep the tree's scroll position across a visit to a step and back. */
function useScrollRestore(key: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    try {
      const y = Number(sessionStorage.getItem(key));
      if (y > 0) window.scrollTo(0, y);
    } catch {
      // optional
    }
    let t: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        try {
          sessionStorage.setItem(key, String(Math.round(window.scrollY)));
        } catch {
          // optional
        }
      }, 150);
    };
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener("scroll", save);
    };
  }, [key, ready]);
}

/** Course tree: Bob → Stage → Point → steps; locked parts in sequential mode. */
export default function StudentCoursePage() {
  const { id } = useParams<{ id: string }>();
  useBack("/tg");
  const { state, reload } = useTgJson<CourseView>(`/api/tg/student/courses/${id}`);
  useScrollRestore(`tg:scroll:c:${id}`, state.kind === "ok");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { course, progress, chapters } = state.data;

  const allSteps = chapters.flatMap((ch) => ch.stages.flatMap((st) => st.points.flatMap((p) => p.steps)));
  // Where to pick up: the first open step that isn't done yet.
  const resumeId = state.data.resumeStepId;
  const resume =
    (resumeId && allSteps.find((s) => s.id === resumeId)) || allSteps.find((s) => !s.locked && !s.completed);
  const started = progress.completed > 0;

  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-4 p-4">
      <StaleBanner state={state} reload={reload} />
      <header className="space-y-2">
        <h1 className="text-lg font-semibold">{course.title}</h1>
        <p className="text-xs text-muted-foreground">{course.teacherName}</p>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Kursning bajarilgan qismi"
          >
            <span className="block h-full bg-primary" style={{ width: `${progress.percent}%` }} />
          </span>
          <span className="shrink-0 tabular-nums">
            {progress.completed}/{progress.total} · {progress.percent}%
          </span>
        </div>
        {resume ? (
          <Link
            href={`/tg/s/${resume.id}`}
            className="flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 py-3 font-medium text-primary-foreground"
          >
            {started ? "Davom etish" : "Boshlash"}
          </Link>
        ) : (
          progress.total > 0 &&
          progress.completed === progress.total && (
            <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
              Kursdagi barcha qadamlar bajarildi.
            </p>
          )
        )}
      </header>
      {course.descriptionMd && <TgMarkdown source={course.descriptionMd} className="text-sm" />}
      {chapters.length === 0 && <p className="text-sm text-muted-foreground">Kursda hali mazmun yo&apos;q.</p>}
      {chapters.map((ch, ci) => (
        <section key={ch.id} className="space-y-2">
          <h2 className="font-semibold">
            {ci + 1}. {ch.title}
          </h2>
          {ch.stages.map((st) => (
            <div key={st.id} className="space-y-2">
              <h3 className="text-sm text-muted-foreground">{st.title}</h3>
              {st.points.map((p) => (
                <div key={p.id} className="rounded-xl bg-card p-3">
                  <p className="mb-1 flex items-center gap-2 text-sm font-medium">
                    {p.locked && <Lock className="size-4 text-muted-foreground" aria-label="Yopiq" />}
                    {p.title}
                  </p>
                  <ol>
                    {p.steps.map((s, i) => {
                      const label = `${i + 1}. ${KIND_LABEL[s.kind]}`;
                      const icon = s.locked ? (
                        <Lock className="size-4 shrink-0" aria-label="Yopiq" />
                      ) : s.completed ? (
                        <CheckCircle2 className="size-4 shrink-0 text-primary" aria-label="Bajarilgan" />
                      ) : (
                        <Circle className="size-4 shrink-0" aria-hidden />
                      );
                      const st8 = stepStatus(s);
                      const scored =
                        s.status === "graded" && typeof s.score === "number" && typeof s.maxPoints === "number";
                      const meta = (
                        <span className="ml-auto flex shrink-0 flex-col items-end gap-0.5 text-xs">
                          {st8 && (
                            <span className={TONE[st8.tone]}>
                              {st8.text}
                              {scored && ` · ${s.score}/${s.maxPoints}`}
                            </span>
                          )}
                          {s.dueAt && !s.locked && s.status !== "graded" && (
                            <DueBadge dueAt={s.dueAt} done={s.status === "submitted"} compact />
                          )}
                        </span>
                      );
                      const row = "flex min-h-11 items-center gap-2 rounded-lg px-2 py-2 text-sm";
                      return (
                        <li key={s.id}>
                          {s.locked ? (
                            <span className={`${row} text-muted-foreground`}>
                              {icon}
                              {label}
                              {meta}
                            </span>
                          ) : (
                            <Link
                              href={`/tg/s/${s.id}`}
                              className={`${row} active:bg-muted ${s.id === resume?.id ? "font-medium" : ""}`}
                            >
                              {icon}
                              {label}
                              {meta}
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}
