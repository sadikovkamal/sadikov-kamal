"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { CheckCircle2, Circle, Lock } from "lucide-react";
import { LoadScreen, useTgJson } from "../../tg-load";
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

const KIND_LABEL: Record<StepRow["kind"], string> = {
  text: "Matn",
  video: "Video",
  test: "Test",
  problem: "Masala",
};

/** Course tree: Bob → Stage → Point → steps; locked parts in sequential mode. */
export default function StudentCoursePage() {
  const { id } = useParams<{ id: string }>();
  useBack();
  const { state, reload } = useTgJson<CourseView>(`/api/tg/student/courses/${id}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { course, progress, chapters } = state.data;

  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="text-lg font-semibold">{course.title}</h1>
        <p className="text-xs text-muted-foreground">
          {course.teacherName} · {progress.completed}/{progress.total} bajarildi ({progress.percent}%)
        </p>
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
                  <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                    {p.locked && <Lock className="size-4 text-muted-foreground" aria-label="Yopiq" />}
                    {p.title}
                  </p>
                  <ol className="space-y-1">
                    {p.steps.map((s, i) => {
                      const label = `${i + 1}. ${KIND_LABEL[s.kind]}`;
                      const icon = s.locked ? (
                        <Lock className="size-4" aria-label="Yopiq" />
                      ) : s.completed ? (
                        <CheckCircle2 className="size-4 text-primary" aria-label="Bajarilgan" />
                      ) : (
                        <Circle className="size-4" aria-hidden />
                      );
                      return (
                        <li key={s.id}>
                          {s.locked ? (
                            <span className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                              {icon}
                              {label}
                            </span>
                          ) : (
                            <Link
                              href={`/tg/s/${s.id}`}
                              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                            >
                              {icon}
                              {label}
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
