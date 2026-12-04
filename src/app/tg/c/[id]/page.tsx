"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { CheckCircle2, Circle, Lock } from "lucide-react";
import { LoadScreen, useTgJson } from "../../tg-load";
import { useBack } from "../../use-back";
import { KindIcon, ProgressRing, Screen, STEP_KIND } from "../../tg-ui";

// Markdown + KaTeX is a minor, below-the-fold part of this screen: split it
// (and its KaTeX CSS) out of the page's initial chunk.
const TgMarkdown = dynamic(() => import("../../tg-markdown").then((m) => m.TgMarkdown), {
  loading: () => <div className="skeleton h-4 w-2/3" aria-hidden />,
});

interface StepRow {
  id: string;
  kind: "text" | "video" | "test" | "problem";
  completed: boolean;
  locked: boolean;
}
interface CourseView {
  course: { id: string; title: string; descriptionMd: string; teacherName: string; sequentialUnlock: boolean };
  progress: { total: number; completed: number; percent: number };
  chapters: {
    id: string;
    title: string;
    stages: { id: string; title: string; points: { id: string; title: string; locked: boolean; steps: StepRow[] }[] }[];
  }[];
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

/** Course tree: Bob → Stage → Point → steps; locked parts in sequential mode. */
export default function StudentCoursePage() {
  const { id } = useParams<{ id: string }>();
  useBack();
  const { state, reload } = useTgJson<CourseView>(`/api/tg/student/courses/${id}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { course, progress, chapters } = state.data;
  // The first open, unfinished step: highlighted as "current".
  const currentId = chapters
    .flatMap((ch) => ch.stages.flatMap((st) => st.points.flatMap((p) => p.steps)))
    .find((s) => !s.locked && !s.completed)?.id;

  return (
    <Screen>
      <header className="animate-rise flex items-center gap-4">
        <ProgressRing percent={progress.percent} size={64} />
        <div className="min-w-0 space-y-1">
          <h1 className="font-display text-[30px] leading-[1.05]">{course.title}</h1>
          <p className="text-[13px] text-muted-foreground">
            {course.teacherName} · {progress.completed}/{progress.total} qadam
          </p>
        </div>
      </header>
      {course.descriptionMd && (
        <div className="surface-card p-4">
          <TgMarkdown source={course.descriptionMd} className="text-sm" />
        </div>
      )}
      {chapters.length === 0 && (
        <p className="rounded-xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">
          Kursda hali mazmun yo&apos;q.
        </p>
      )}
      {chapters.map((ch, ci) => (
        <section key={ch.id} className="animate-rise space-y-3" style={{ "--i": ci + 1 } as React.CSSProperties}>
          <h2 className="flex items-baseline gap-2.5">
            <span className="font-display text-3xl leading-none text-gold">{ROMAN[ci] ?? ci + 1}</span>
            <span className="text-base font-semibold">{ch.title}</span>
          </h2>
          {ch.stages.map((st) => (
            <div key={st.id} className="space-y-2 border-l-2 border-border pl-3.5">
              <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-gold-strong">{st.title}</h3>
              {st.points.map((p) => (
                <div key={p.id} className="space-y-1.5">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    {p.locked && <Lock className="size-3.5 text-muted-foreground" aria-label="Yopiq" />}
                    {p.title}
                  </p>
                  <ol className="space-y-1">
                    {p.steps.map((s, i) => {
                      const kind = STEP_KIND[s.kind];
                      const current = s.id === currentId;
                      const body = (
                        <>
                          <KindIcon kind={s.kind} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">
                              {i + 1}. {kind.label}
                            </span>
                            {current && <span className="block text-xs text-gold-strong">Hozirgi qadam</span>}
                          </span>
                          {s.locked ? (
                            <Lock className="size-4 text-muted-foreground" aria-label="Yopiq" />
                          ) : s.completed ? (
                            <CheckCircle2 className="size-5 text-success" aria-label="Bajarilgan" />
                          ) : (
                            <Circle className="size-5 text-muted-foreground/60" aria-hidden />
                          )}
                        </>
                      );
                      return (
                        <li key={s.id}>
                          {s.locked ? (
                            <span className="flex items-center gap-3 rounded-xl p-2 opacity-55">{body}</span>
                          ) : (
                            <Link
                              href={`/tg/s/${s.id}`}
                              aria-current={current ? "step" : undefined}
                              className={
                                current
                                  ? "flex items-center gap-3 rounded-xl bg-card p-2 ring-1 ring-accent-brand shadow-[0_8px_20px_-14px_var(--accent-brand)] transition-transform active:scale-[0.99]"
                                  : "flex items-center gap-3 rounded-xl p-2 transition-colors active:bg-muted"
                              }
                            >
                              {body}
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
    </Screen>
  );
}
