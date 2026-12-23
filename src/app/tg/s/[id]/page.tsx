"use client";

import { useCallback, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, FileText, ListChecks, Lock, Play, Sigma, VideoOff } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { VideoEmbed } from "@/components/video-embed";
import { DueBadge } from "../../due-badge";
import { useClosingConfirmation, useTelegram } from "../../telegram-provider";
import { LoadScreen, StaleBanner, useTgJson } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { useBack } from "../../use-back";
import { useSwipe } from "../../use-swipe";
import { Progress, Screen } from "../../tg-ui";
import { TestPanel, type Attempts, type Draft, type SubmissionRow } from "./test-panel";
import { ChapterDone, useChapterDone, type ChapterEnd } from "./chapter-done";
import { ProblemPanel, type ProblemCheck } from "./problem-panel";

const LEAVE_DRAFT = "Javobingiz hali yuborilmagan. U shu qurilmada qoralama bo'lib qoladi. Chiqasizmi?";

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
  chapter: ChapterEnd & { title: string };
  bodyMd?: string;
  videoId?: string | null;
  test?: { kind: "closed" | "open"; options: { id: string; bodyMd: string }[]; numeric: boolean };
  attempts?: Attempts;
  submissions?: SubmissionRow[];
  solution?: { correctOptionId: string | null; answers: string[]; explanationMd: string | null } | null;
  check?: ProblemCheck;
  original?: { md: string; lang: string | null } | null;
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
  const { confirm, haptic } = useTelegram();
  const { state, reload } = useTgJson<StepView>(`/api/tg/student/steps/${id}`);
  const v = state.kind === "ok" ? state.data : null;
  // An unsent answer ("dirty") or a request in flight ("busy").
  const [draft, setDraft] = useState<Draft>("none");
  const onDraft = useCallback((d: Draft) => setDraft(d), []);
  useClosingConfirmation(draft !== "none");
  // A bot button opens the step directly: "back" then means its course.
  useBack(v ? `/tg/c/${v.course.id}` : "/tg/courses", draft === "none" ? null : LEAVE_DRAFT);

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
  // No swiping away from a draft: an accidental swipe must not cost the answer.
  const canSwipe = draft === "none";
  const swipe = useSwipe(
    canSwipe && v?.prevId ? () => go(v.prevId!) : null,
    canSwipe && v?.nextId && !v.nextLocked ? () => go(v.nextId!) : null
  );
  const celebrate = useChapterDone(id, v, state.kind === "ok" && !!state.refreshing);
  if (!v) return <LoadScreen state={state} reload={reload} skeleton="page" />;
  const attempted = v.check ? v.check.done : (v.submissions?.length ?? 0) > 0;

  const hasOwnAction = v.check ? !v.check.done : !!v.attempts?.canSubmit;
  const nextBlocked = !v.nextId || v.nextLocked;
  const isText = v.step.kind === "text";

  return (
    <Screen className="gap-3.5" {...swipe}>
      <StaleBanner state={state} reload={reload} />
      <header className="rise flex flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          <Progress
            percent={(100 * v.step.number) / Math.max(1, v.step.total)}
            label="Kichik kursdagi o'rni"
            className="flex-1"
          />
          <span className="mono subtle shrink-0 text-[12px]">
            {v.step.number} / {v.step.total}
          </span>
        </div>
        <p className="subtle truncate text-[12px]">
          {v.chapter.title}
          {v.step.maxPoints !== null && (
            <>
              {" · "}
              <span className="mono">{v.step.maxPoints}</span> ball
            </>
          )}
        </p>
        {v.step.dueAt && (
          <p>
            <DueBadge dueAt={v.step.dueAt} done={attempted} />
          </p>
        )}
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
        {v.original && (
          <details className="card rise d1 px-3.5 py-2.5">
            <summary className="cap cursor-pointer select-none">
              Asl matn{v.original.lang && <span className="mono ml-2 normal-case">{v.original.lang}</span>}
            </summary>
            <TgMarkdown source={v.original.md} className="read mt-2 [&>:first-child]:mt-0" />
          </details>
        )}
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
        {v.check && (
          <ProblemPanel
            key={v.step.id}
            stepId={v.step.id}
            courseId={v.course.id}
            maxPoints={v.step.maxPoints}
            check={v.check}
            onDone={reload}
          />
        )}
      </div>

      {celebrate && <ChapterDone courseId={v.course.id} chapter={v.chapter} onGo={go} disabled={draft === "busy"} />}

      {(v.prevId || v.nextId) && (
        <p className="subtle text-center text-[12px]" aria-hidden>
          ← surib qadamlar orasida o&apos;ting →
        </p>
      )}
      <nav className="grid grid-cols-2 gap-2" aria-label="Qadamlar">
        <button
          type="button"
          disabled={!v.prevId || draft === "busy"}
          onClick={() => v.prevId && go(v.prevId)}
          className="btn lg w-full"
        >
          <ChevronLeft aria-hidden />
          Oldingi
        </button>
        <button
          type="button"
          disabled={nextBlocked || draft === "busy"}
          onClick={() => v.nextId && go(v.nextId)}
          // One indigo action per screen: when the step has its own submit
          // (Telegram MainButton), "Keyingi" stays secondary.
          className={cn("btn lg w-full", !hasOwnAction && !nextBlocked && !celebrate && "p")}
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
