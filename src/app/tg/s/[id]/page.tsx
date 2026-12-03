"use client";

import { useParams, useRouter } from "next/navigation";
import { VideoEmbed } from "@/app/admin/courses/video-embed";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, useTgJson } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { useBack } from "../../use-back";
import { useSwipe } from "../../use-swipe";
import { TestPanel, type Attempts, type SubmissionRow } from "./test-panel";
import { ProblemPanel } from "./problem-panel";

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

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-4" {...swipe}>
      <header className="space-y-1">
        <p className="text-xs text-muted-foreground">
          {v.course.title} · {v.step.number}/{v.step.total}
        </p>
        <h1 className="font-semibold">{v.step.pointTitle}</h1>
        {(v.step.maxPoints !== null || v.step.dueAt) && (
          <p className="text-xs text-muted-foreground">
            {v.step.maxPoints !== null && `${v.step.maxPoints} ball`}
            {v.step.maxPoints !== null && v.step.dueAt && " · "}
            {v.step.dueAt && `muddat: ${formatDue(v.step.dueAt)}`}
          </p>
        )}
      </header>

      <div className="flex-1 space-y-4">
        {v.bodyMd !== undefined && <TgMarkdown source={v.bodyMd} />}
        {v.step.kind === "video" &&
          (v.videoId ? <VideoEmbed id={v.videoId} /> : <p className="text-sm text-muted-foreground">Video topilmadi.</p>)}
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

      <nav className="flex gap-2">
        <button
          type="button"
          disabled={!v.prevId}
          onClick={() => v.prevId && go(v.prevId)}
          className="flex-1 rounded-lg bg-secondary px-4 py-3 disabled:opacity-40"
        >
          Oldingi
        </button>
        <button
          type="button"
          disabled={!v.nextId || v.nextLocked}
          onClick={() => v.nextId && go(v.nextId)}
          className="flex-1 rounded-lg bg-primary px-4 py-3 text-primary-foreground disabled:opacity-40"
        >
          {v.nextLocked ? "Keyingisi yopiq" : "Keyingi"}
        </button>
      </nav>
    </main>
  );
}
