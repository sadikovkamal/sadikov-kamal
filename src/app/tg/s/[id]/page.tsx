"use client";

import { useCallback, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { VideoEmbed } from "@/components/video-embed";
import { DueBadge } from "../../due-badge";
import { useClosingConfirmation, useTelegram } from "../../telegram-provider";
import { LoadScreen, StaleBanner, useTgJson } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { useBack } from "../../use-back";
import { useSwipe } from "../../use-swipe";
import { TestPanel, type Attempts, type Draft, type SubmissionRow } from "./test-panel";
import { ProblemPanel } from "./problem-panel";

const LEAVE_DRAFT = "Javobingiz hali yuborilmagan. Sahifadan chiqsangiz, u saqlanmaydi. Chiqasizmi?";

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
  const { confirm, haptic } = useTelegram();
  const { state, reload } = useTgJson<StepView>(`/api/tg/student/steps/${id}`);
  const v = state.kind === "ok" ? state.data : null;
  // An unsent answer / picked photos ("dirty") or a request in flight ("busy").
  const [draft, setDraft] = useState<Draft>("none");
  const onDraft = useCallback((d: Draft) => setDraft(d), []);
  useClosingConfirmation(draft !== "none");
  // A bot button opens the step directly: "back" then means its course.
  useBack(v ? `/tg/c/${v.course.id}` : "/tg", draft === "none" ? null : LEAVE_DRAFT);

  // replace, not push: Telegram's back button returns to the course tree.
  const go = (stepId: string) => {
    if (draft === "busy") return;
    const leave = () => {
      haptic("tap");
      router.replace(`/tg/s/${stepId}`);
    };
    if (draft === "none") return leave();
    void confirm(LEAVE_DRAFT).then((ok) => ok && leave());
  };
  // No swiping away from a draft: an accidental swipe must not cost the photos.
  const canSwipe = draft === "none";
  const swipe = useSwipe(
    canSwipe && v?.prevId ? () => go(v.prevId!) : null,
    canSwipe && v?.nextId && !v.nextLocked ? () => go(v.nextId!) : null
  );
  if (!v) return <LoadScreen state={state} reload={reload} skeleton="page" />;
  const attempted = (v.submissions?.length ?? 0) > 0;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4" {...swipe}>
      <StaleBanner state={state} reload={reload} />
      <header className="space-y-1">
        <p className="text-xs text-muted-foreground">
          {v.course.title} · {v.step.number}/{v.step.total}
          {v.step.maxPoints !== null && ` · ${v.step.maxPoints} ball`}
        </p>
        <h1 className="font-semibold">{v.step.pointTitle}</h1>
        {v.step.dueAt && (
          <p>
            <DueBadge dueAt={v.step.dueAt} done={attempted} />
          </p>
        )}
      </header>

      <div className="flex-1 space-y-4">
        {v.bodyMd !== undefined && <TgMarkdown source={v.bodyMd} />}
        {v.step.kind === "video" &&
          (v.videoId ? <VideoEmbed id={v.videoId} /> : <p className="text-sm text-muted-foreground">Video topilmadi.</p>)}
        {v.test && v.attempts && (
          <TestPanel
            key={`${v.step.id}:${v.submissions?.length ?? 0}`}
            stepId={v.step.id}
            test={v.test}
            attempts={v.attempts}
            submissions={v.submissions ?? []}
            solution={v.solution ?? null}
            onDone={reload}
            onDraft={onDraft}
          />
        )}
        {v.step.kind === "problem" && v.attempts && (
          <ProblemPanel
            key={v.step.id}
            stepId={v.step.id}
            maxPoints={v.step.maxPoints}
            attempts={v.attempts}
            submissions={v.submissions ?? []}
            solutions={v.solutions ?? null}
            onDone={reload}
            onDraft={onDraft}
          />
        )}
      </div>

      <nav className="flex gap-2" aria-label="Qadamlar orasida o'tish">
        <button
          type="button"
          disabled={!v.prevId || draft === "busy"}
          onClick={() => v.prevId && go(v.prevId)}
          className="min-h-12 flex-1 rounded-lg bg-secondary px-4 py-3 disabled:opacity-40"
        >
          Oldingi
        </button>
        <button
          type="button"
          disabled={!v.nextId || v.nextLocked || draft === "busy"}
          onClick={() => v.nextId && go(v.nextId)}
          className="min-h-12 flex-1 rounded-lg bg-primary px-4 py-3 text-primary-foreground disabled:opacity-40"
        >
          {v.nextLocked ? "Keyingisi yopiq" : "Keyingi"}
        </button>
      </nav>
    </main>
  );
}
