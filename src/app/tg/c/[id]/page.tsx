"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { Check, ChevronRight, FileText, ListChecks, Lock, Play, Sigma } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { LoadScreen, useTgJson } from "../../tg-load";
import { useBack } from "../../use-back";
import { Ring, Screen } from "../../tg-ui";

// Markdown + KaTeX is a minor, below-the-fold part of this screen: split it
// (and its KaTeX CSS) out of the page's initial chunk.
const TgMarkdown = dynamic(() => import("../../tg-markdown").then((m) => m.TgMarkdown), {
  loading: () => <div className="skel h-4 w-2/3" aria-hidden />,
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

const KIND_ICON: Record<StepRow["kind"], React.ReactNode> = {
  text: <FileText />,
  video: <Play />,
  test: <ListChecks />,
  problem: <Sigma />,
};

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

/** Course tree: Bob → Stage → Point → steps; locked parts in sequential mode. */
export default function StudentCoursePage() {
  const { id } = useParams<{ id: string }>();
  useBack();
  const { state, reload } = useTgJson<CourseView>(`/api/tg/student/courses/${id}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { course, progress, chapters } = state.data;
  // "Hozir": the first open, unfinished step in course order.
  const currentId =
    chapters
      .flatMap((ch) => ch.stages.flatMap((st) => st.points.flatMap((p) => p.steps)))
      .find((s) => !s.locked && !s.completed)?.id ?? null;

  return (
    <Screen className="gap-3">
      <header className="rise flex items-center gap-3.5">
        <Ring percent={progress.percent} size={56} stroke={3.5} showValue />
        <div className="min-w-0">
          <h1 className="disp text-[21px] leading-[1.15] text-ink">{course.title}</h1>
          <p className="subtle mt-1 text-[12px]">
            {course.teacherName} ·{" "}
            <span className="mono">
              {progress.completed} / {progress.total}
            </span>{" "}
            qadam
          </p>
        </div>
      </header>

      {course.descriptionMd && (
        <TgMarkdown source={course.descriptionMd} className="text-[14px] [&_p]:my-1.5 [&.prose]:text-ink2" />
      )}

      {chapters.length === 0 && (
        <EmptyState glyph="∅" title="Kursda hali mazmun yo'q" className="py-10">
          O&apos;qituvchi bo&apos;limlarni qo&apos;shgach, ular shu yerda paydo bo&apos;ladi.
        </EmptyState>
      )}

      {chapters.map((ch, ci) => (
        <section key={ch.id} className="flex flex-col gap-2.5 pt-2" aria-labelledby={`ch-${ch.id}`}>
          <h2 id={`ch-${ch.id}`} className="cap">
            {ROMAN[ci] ?? ci + 1} bob · {ch.title}
          </h2>
          {ch.stages.map((st) => (
            <div key={st.id} className="flex flex-col gap-2.5">
              <h3 className="muted text-[12.5px] font-medium">{st.title}</h3>
              {st.points.map((p) => (
                <div key={p.id} className="flex flex-col gap-2">
                  <p
                    className={cn(
                      "flex items-center gap-2 text-[14px] font-semibold",
                      p.locked ? "text-ink3" : "text-ink"
                    )}
                  >
                    {p.title}
                    {p.locked && <Lock className="size-3.5" aria-label="Yopiq" role="img" />}
                  </p>
                  <ol className="card overflow-hidden">
                    {p.steps.map((s, i) => {
                      const current = s.id === currentId;
                      const body = (
                        <>
                          <span
                            className={cn(
                              "chip size-7 shrink-0 justify-center p-0 [&_svg]:size-3.5",
                              s.completed && "ok",
                              current && "a"
                            )}
                            aria-hidden
                          >
                            {s.completed ? <Check /> : KIND_ICON[s.kind]}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block text-[14px]", current && "font-medium")}>
                              {KIND_LABEL[s.kind]}
                            </span>
                            <span className="subtle block text-[12px]">
                              <span className="mono">{i + 1}</span>-qadam
                              {s.completed && " · bajarilgan"}
                              {s.locked && " · yopiq"}
                            </span>
                          </span>
                          {current && <span className="acc text-[12px] font-medium">Hozir</span>}
                          {s.locked ? (
                            <Lock className="size-4 shrink-0" aria-hidden />
                          ) : (
                            <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
                          )}
                        </>
                      );
                      const row = "flex min-h-14 items-center gap-3 px-3 py-2 border-b border-line";
                      return (
                        <li key={s.id} className="[&:last-child>*]:border-b-0">
                          {s.locked ? (
                            <span className={cn(row, "text-ink3")}>{body}</span>
                          ) : (
                            <Link
                              href={`/tg/s/${s.id}`}
                              aria-current={current ? "step" : undefined}
                              className={cn(row, "row-h text-ink no-underline!", current && "bg-acc-soft")}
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
