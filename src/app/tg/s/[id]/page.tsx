"use client";

import { useParams, useRouter } from "next/navigation";
import { VideoEmbed } from "@/components/video-embed";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, useTgJson } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { useBack } from "../../use-back";
import { useSwipe } from "../../use-swipe";
import { TestPanel, type Attempts, type SubmissionRow } from "./test-panel";
import { ProblemPanel } from "./problem-panel";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { Chip, KindIcon } from "../../tg-ui";

interface StepView {
  course: { id: string; title: string };
  step: {
    id: string;
    kind: "text" | "video" | "test" | "problem";
    pointTitle: string;
    number: number;
    total: number;
    maxPoints: number | null;
    dueAt: string | null;
  };
  prevId: string | null;
  nextId: string | null;
  nextLocked: boolean;
  bodyMd?: string;
  videoId?: string | null;
  test?: { kind: "closed" | "open"; options: { id: string; bodyMd: string }[]; numeric: boolean };
  attempts?: Attempts;
  submissions?: SubmissionRow[];
  solution?: { correctOptionId: string | null; answers: string[]; explanationMd: string | null } | null;
  solutions?: string[] | null;
}

/** One step: text (KaTeX), video, problem or test, with prev/next. */
export default function StudentStepPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useBack();
  const { state, reload } = useTgJson<StepView>(`/api/tg/student/steps/${id}`);
  const v = state.kind === "ok" ? state.data : null;
  // replace, not push: Telegram's back button returns to the course tree.
  const go = (stepId: string) => router.replace(`/tg/s/${stepId}`);
  const swipe = useSwipe(
    v?.prevId ? () => go(v.prevId!) : null,
    v?.nextId && !v.nextLocked ? () => go(v.nextId!) : null
  );
  if (!v) return <LoadScreen state={state} reload={reload} />;

  const percent = Math.round((v.step.number / Math.max(1, v.step.total)) * 100);
  return (
    <>
      <div className="sticky top-0 z-10 h-1 bg-muted" aria-hidden>
        <div className="h-full bg-accent-brand transition-[width] duration-500 ease-out" style={{ width: `${percent}%` }} />
      </div>
      <main key={v.step.id} className="animate-rise mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-4 pb-6 pt-4" {...swipe}>
        <header className="space-y-2">
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <span className="truncate">{v.course.title}</span>
            <span aria-hidden>·</span>
            <span className="shrink-0 tabular-nums">
              {v.step.number}/{v.step.total}
            </span>
          </p>
          <div className="flex items-start gap-3">
            <KindIcon kind={v.step.kind} />
            <h1 className="font-display text-[30px] leading-[1.05]">{v.step.pointTitle}</h1>
          </div>
          {(v.step.maxPoints !== null || v.step.dueAt) && (
            <div className="flex flex-wrap gap-1.5">
              {v.step.maxPoints !== null && <Chip tone="gold">{v.step.maxPoints} ball</Chip>}
              {v.step.dueAt && <Chip tone="brand">muddat: {formatDue(v.step.dueAt)}</Chip>}
            </div>
          )}
        </header>

        <div className="flex-1 space-y-4">
          {v.bodyMd !== undefined && <TgMarkdown source={v.bodyMd} className="text-[16px] leading-relaxed" />}
          {v.step.kind === "video" &&
            (v.videoId ? (
              <div className="overflow-hidden rounded-2xl ring-1 ring-border">
                <VideoEmbed id={v.videoId} />
              </div>
            ) : (
              <p className="rounded-xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">Video topilmadi.</p>
            ))}
          {v.test && v.attempts && (
            <TestPanel
              key={v.submissions?.length}
              stepId={v.step.id}
              test={v.test}
              attempts={v.attempts}
              submissions={v.submissions ?? []}
              solution={v.solution ?? null}
              onDone={reload}
            />
          )}
          {v.step.kind === "problem" && v.attempts && (
            <ProblemPanel
              stepId={v.step.id}
              maxPoints={v.step.maxPoints}
              attempts={v.attempts}
              submissions={v.submissions ?? []}
              solutions={v.solutions ?? null}
              onDone={reload}
            />
          )}
        </div>

        <nav aria-label="Qadamlar" className="grid grid-cols-2 gap-2 pt-2">
          <button
            type="button"
            disabled={!v.prevId}
            onClick={() => v.prevId && go(v.prevId)}
            className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-secondary font-medium transition-transform active:scale-[0.98] disabled:opacity-40"
          >
            <ChevronLeft className="size-4" aria-hidden />
            Oldingi
          </button>
          <button
            type="button"
            disabled={!v.nextId || v.nextLocked}
            onClick={() => v.nextId && go(v.nextId)}
            className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-input bg-card font-semibold transition-transform active:scale-[0.98] disabled:opacity-40"
          >
            {v.nextLocked ? (
              <>
                <Lock className="size-4" aria-hidden />
                Keyingisi yopiq
              </>
            ) : (
              <>
                Keyingi
                <ChevronRight className="size-4" aria-hidden />
              </>
            )}
          </button>
        </nav>
        {(v.prevId || (v.nextId && !v.nextLocked)) && (
          <p className="-mt-2 text-center text-xs text-muted-foreground">Qadamlar orasida surib o&apos;tish mumkin</p>
        )}
      </main>
    </>
  );
}
