"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Check, ChevronDown, ChevronRight, FileText, ListChecks, Lock, Play, Sigma } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { DueBadge } from "../../due-badge";
import { LoadScreen, StaleBanner, useTgJson, type Load } from "../../tg-load";
import { useBack } from "../../use-back";
import { Progress, Ring, Screen } from "../../tg-ui";
import { MentorCard } from "./mentor-card";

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
  // Test result / mentor's verdict. Optional: older API answers lack them.
  status?: "graded" | "returned" | null;
  score?: number | null;
  isCorrect?: boolean | null;
  maxPoints?: number | null;
  dueAt?: string | null;
}
interface CourseView {
  course: { id: string; title: string; descriptionMd: string; mentorName: string | null; sequentialUnlock: boolean };
  progress: { total: number; completed: number; percent: number };
  /** First open step the student can still finish; null = none. */
  resumeStepId: string | null;
  resumeChapterId: string | null;
  /** Required chapters finished / in all. */
  mastered: { total: number; completed: number };
  chapters: Chapter[];
}
interface Chapter {
  id: string;
  title: string;
  /** What the student can do after it. */
  outcome: string | null;
  /** Extra: not in the percent, holds nothing back. */
  optional: boolean;
  total: number;
  completed: number;
  done: boolean;
  locked: boolean;
  stages: { id: string; title: string; points: { id: string; title: string; locked: boolean; steps: StepRow[] }[] }[];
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

const TONE = {
  muted: "text-ink3",
  warn: "text-warn",
  bad: "text-err",
} as const;

/** Status word for a step's latest attempt, or null when there is none. */
function stepStatus(s: StepRow): { text: string; tone: keyof typeof TONE } | null {
  if (!s.status) return null;
  if (s.status === "returned") return { text: "Qaytarildi — qayta ishlang", tone: "warn" };
  if (s.kind === "test" && typeof s.isCorrect === "boolean") {
    return s.isCorrect ? { text: "To'g'ri", tone: "muted" } : { text: "Noto'g'ri", tone: "bad" };
  }
  return { text: "Tekshirildi", tone: "muted" };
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

/** The course: its chapters as cards, the steps of the open one. */
export default function StudentCoursePage() {
  const { id } = useParams<{ id: string }>();
  useBack("/tg/courses");
  const { state, reload } = useTgJson<CourseView>(`/api/tg/student/courses/${id}`);
  useScrollRestore(`tg:scroll:c:${id}`, state.kind === "ok");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  return <CourseScreen view={state.data} state={state} reload={reload} />;
}

function CourseScreen({ view, state, reload }: { view: CourseView; state: Load<CourseView>; reload: () => Promise<void> }) {
  const { course, progress, chapters, mastered } = view;
  const [openId, setOpenId] = useOpenChapter(course.id, view.resumeChapterId);
  const allSteps = chapters.flatMap((ch) => ch.stages.flatMap((st) => st.points.flatMap((p) => p.steps)));
  // "Hozir": where to pick up. The server's answer is final: null means
  // nothing is left to do (done, or the rest is past due).
  const resumeId = view.resumeStepId;
  const resume = resumeId ? allSteps.find((s) => s.id === resumeId) : undefined;
  const currentId = resume?.id ?? null;
  const started = progress.completed > 0;

  return (
    <Screen className="gap-3">
      <StaleBanner state={state} reload={reload} />
      <header className="rise flex items-center gap-3.5">
        <Ring percent={progress.percent} size={56} stroke={3.5} showValue />
        <div className="min-w-0">
          <h1 className="disp text-[21px] leading-[1.15] text-ink">{course.title}</h1>
          <p className="subtle mt-1 text-[12px]">
            <span className="mono">
              {mastered.completed} / {mastered.total}
            </span>{" "}
            kichik kurs o&apos;zlashtirildi
          </p>
        </div>
      </header>

      {resume ? (
        <Link href={`/tg/s/${resume.id}`} className="btn p lg rise d1 w-full no-underline!">
          {started ? "Davom etish" : "Boshlash"}
        </Link>
      ) : (
        progress.total > 0 &&
        progress.completed === progress.total && (
          <p role="status" className="rise d1 flex items-center gap-2.5 rounded-[10px] bg-ok-soft px-3 py-2.5 text-[13px] text-ok">
            <Check className="size-4 shrink-0" aria-hidden />
            Kursdagi barcha qadamlar bajarildi.
          </p>
        )
      )}

      <MentorCard courseId={course.id} mentorName={course.mentorName} onChange={reload} />

      {course.descriptionMd && (
        <TgMarkdown source={course.descriptionMd} className="text-[14px] [&_p]:my-1.5 [&.prose]:text-ink2" />
      )}

      {chapters.length === 0 && (
        <EmptyState glyph="∅" title="Kursda hali mazmun yo'q" className="py-10">
          Kichik kurslar qo&apos;shilgach, ular shu yerda paydo bo&apos;ladi.
        </EmptyState>
      )}

      {chapters.length > 0 && (
        <ol className="flex flex-col gap-2.5" aria-label="Kichik kurslar">
          {chapters.map((ch, i) => (
            <ChapterCard
              key={ch.id}
              ch={ch}
              number={i + 1}
              open={openId === ch.id}
              onToggle={() => setOpenId(openId === ch.id ? null : ch.id)}
              currentId={currentId}
            />
          ))}
        </ol>
      )}
    </Screen>
  );
}

/**
 * Which chapter shows its steps: the one being studied, or what the
 * student opened since (kept while they visit a step and come back, until
 * the course moves on to another chapter).
 */
function useOpenChapter(courseId: string, current: string | null) {
  const key = `tg:open:c:${courseId}`;
  const [picked, setPicked] = useState<{ current: string | null; open: string | null } | null>(() => {
    try {
      return typeof window === "undefined" ? null : JSON.parse(sessionStorage.getItem(key) ?? "null");
    } catch {
      return null;
    }
  });
  const open = picked && picked.current === current ? picked.open : current;
  const set = (id: string | null) => {
    const next = { current, open: id };
    setPicked(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      // optional
    }
  };
  return [open, set] as const;
}

/** One chapter: name, outcome, share done; its steps only while open. */
function ChapterCard({
  ch,
  number,
  open,
  onToggle,
  currentId,
}: {
  ch: Chapter;
  number: number;
  open: boolean;
  onToggle: () => void;
  currentId: string | null;
}) {
  return (
    <li className="card overflow-hidden">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`ch-${ch.id}`}
          onClick={onToggle}
          className="row-h flex w-full items-start gap-3 p-3.5 text-left"
        >
          <span
            className={cn("chip mono size-8 shrink-0 justify-center p-0 text-[13px] [&_svg]:size-4", ch.done && "ok")}
            aria-hidden
          >
            {ch.done ? <Check /> : ch.locked ? <Lock /> : number}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className={cn("text-[15px] leading-snug font-semibold", ch.locked ? "text-ink2" : "text-ink")}>
              {ch.title}
              {ch.optional && (
                <span className="chip ml-2 h-5 px-1.5 align-middle text-[11px] font-normal">Qo&apos;shimcha</span>
              )}
            </span>
            {ch.outcome && <span className="subtle text-[12.5px] leading-snug">{ch.outcome}</span>}
            <span className="flex items-center gap-2.5">
              <Progress percent={(100 * ch.completed) / ch.total} label="Bajarilgan ulushi" className="flex-1" />
              <span className="mono subtle shrink-0 text-[12px]">
                {ch.completed} / {ch.total}
              </span>
            </span>
            {ch.done && <span className="sr-only">O&apos;zlashtirildi</span>}
            {ch.locked && <span className="sr-only">Yopiq</span>}
          </span>
          <ChevronDown
            className={cn("mt-1.5 size-4 shrink-0 text-ink3 transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
      </h2>
      <div id={`ch-${ch.id}`} hidden={!open}>
        {open && <ChapterSteps ch={ch} currentId={currentId} />}
      </div>
    </li>
  );
}

function ChapterSteps({ ch, currentId }: { ch: Chapter; currentId: string | null }) {
  return (
    <div className="flex flex-col gap-4 border-t border-line px-3.5 py-3.5">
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
                      const st8 = stepStatus(s);
                      const scored =
                        s.status === "graded" && typeof s.score === "number" && typeof s.maxPoints === "number";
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
                            {st8 && (
                              <span className={cn("block text-[12px]", TONE[st8.tone])}>
                                {st8.text}
                                {scored && (
                                  <>
                                    {" · "}
                                    <span className="mono">
                                      {s.score}/{s.maxPoints}
                                    </span>
                                  </>
                                )}
                              </span>
                            )}
                            {s.dueAt && !s.locked && s.status !== "graded" && (
                              <span className="block">
                                <DueBadge dueAt={s.dueAt} done={s.completed} compact />
                              </span>
                            )}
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
    </div>
  );
}
