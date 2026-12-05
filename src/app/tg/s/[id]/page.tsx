"use client";

import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, FileText, ListChecks, Lock, Play, Sigma, VideoOff } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { VideoEmbed } from "@/components/video-embed";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, useTgJson } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { useBack } from "../../use-back";
import { useSwipe } from "../../use-swipe";
import { Progress, Screen } from "../../tg-ui";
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

const KIND_LABEL = { text: "Matn", video: "Video", test: "Test", problem: "Masala" } as const;
const KIND_ICON: Record<keyof typeof KIND_LABEL, React.ReactNode> = {
  text: <FileText />,
  video: <Play />,
  test: <ListChecks />,
  problem: <Sigma />,
};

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

  const hasOwnAction = !!v.attempts?.canSubmit && (v.step.kind === "test" || v.step.kind === "problem");
  const nextBlocked = !v.nextId || v.nextLocked;
  const isText = v.step.kind === "text";

  return (
    <Screen className="gap-3.5" {...swipe}>
      <header className="rise flex flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          <Progress
            percent={(100 * v.step.number) / Math.max(1, v.step.total)}
            label="Kursdagi o'rni"
            className="flex-1"
          />
          <span className="mono subtle shrink-0 text-[12px]">
            {v.step.number} / {v.step.total}
          </span>
        </div>
        <p className="subtle truncate text-[12px]">
          {v.course.title}
          {v.step.maxPoints !== null && (
            <>
              {" · "}
              <span className="mono">{v.step.maxPoints}</span> ball
            </>
          )}
          {v.step.dueAt && (
            <>
              {" · muddat "}
              <span className="mono">{formatDue(v.step.dueAt)}</span>
            </>
          )}
        </p>
        <div className="flex flex-col gap-1.5">
          <span className="chip o self-start [&_svg]:size-3" aria-hidden>
            {KIND_ICON[v.step.kind]}
            {KIND_LABEL[v.step.kind]}
          </span>
          <h1 className="disp text-[24px] leading-[1.2] text-ink">{v.step.pointTitle}</h1>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4">
        {v.bodyMd !== undefined &&
          (v.step.kind === "problem" ? (
            <div className="card rise d1 p-3.5">
              <TgMarkdown source={v.bodyMd} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
            </div>
          ) : (
            <TgMarkdown
              source={v.bodyMd}
              className={cn("read rise d1", !isText && "[&>:first-child]:mt-0")}
            />
          ))}
        {v.step.kind === "video" &&
          (v.videoId ? (
            <div className="rise d1 overflow-hidden rounded-[12px] border border-line bg-s1" data-no-swipe>
              <VideoEmbed id={v.videoId} />
            </div>
          ) : (
            <EmptyState icon={<VideoOff />} title="Video topilmadi" className="card py-8" />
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

      {(v.prevId || v.nextId) && (
        <p className="subtle text-center text-[12px]" aria-hidden>
          ← surib qadamlar orasida o&apos;ting →
        </p>
      )}
      <nav className="grid grid-cols-2 gap-2" aria-label="Qadamlar">
        <button
          type="button"
          disabled={!v.prevId}
          onClick={() => v.prevId && go(v.prevId)}
          className="btn lg w-full"
        >
          <ChevronLeft aria-hidden />
          Oldingi
        </button>
        <button
          type="button"
          disabled={nextBlocked}
          onClick={() => v.nextId && go(v.nextId)}
          // One indigo action per screen: when the step has its own submit
          // (Telegram MainButton), "Keyingi" stays secondary.
          className={cn("btn lg w-full", !hasOwnAction && !nextBlocked && "p")}
        >
          {v.nextLocked ? (
            <>
              <Lock aria-hidden />
              Keyingisi yopiq
            </>
          ) : (
            <>
              Keyingi
              <ChevronRight aria-hidden />
            </>
          )}
        </button>
      </nav>
    </Screen>
  );
}
