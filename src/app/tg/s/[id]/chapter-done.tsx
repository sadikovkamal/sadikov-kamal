"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, PartyPopper } from "lucide-react";

/** Where the step's chapter stands (openStep). */
export interface ChapterEnd {
  title: string;
  outcome: string | null;
  done: boolean;
  finishedNow: boolean;
  next: { title: string; optional: boolean; stepId: string } | null;
}

interface StepLike {
  step: { id: string; number: number; total: number };
  chapter: ChapterEnd;
}

/**
 * Congratulate when the chapter was finished on this step (by an answer,
 * or by opening its last text), and always on its last step. Coming back
 * to an earlier step of a finished chapter shows nothing.
 */
export function useChapterDone(stepId: string, v: StepLike | null, refreshing: boolean): boolean {
  const [seen, setSeen] = useState({ stepId, earned: false });
  const here = seen.stepId === stepId;
  // A cached copy may predate the finish: only a fresh answer counts.
  const fresh = !!v && !refreshing && v.step.id === stepId;
  const earned = (here && seen.earned) || (fresh && (!v.chapter.done || v.chapter.finishedNow));
  // Adjusting state while rendering: the answer that finishes the chapter
  // arrives later, as new data of the same step.
  if (!here || seen.earned !== earned) setSeen({ stepId, earned });
  return !!v?.chapter.done && (earned || v.step.number === v.step.total);
}

export function ChapterDone({
  courseId,
  chapter,
  onGo,
  disabled,
}: {
  courseId: string;
  chapter: ChapterEnd;
  onGo: (stepId: string) => void;
  disabled: boolean;
}) {
  return (
    <section
      role="status"
      aria-label="Kichik kurs tugadi"
      className="rise flex flex-col gap-3 rounded-[12px] border border-ok bg-ok-soft p-4"
    >
      <p className="flex items-center gap-2.5 text-[16px] font-semibold text-ok">
        <PartyPopper className="size-5 shrink-0" aria-hidden />
        Tabriklaymiz!
      </p>
      <p className="text-[14px] leading-relaxed text-ink">
        &laquo;{chapter.title}&raquo; kichik kursini tugatdingiz.
        {chapter.outcome && (
          <span className="mt-1.5 block">
            <span className="font-medium">O&apos;zlashtirilgan natija:</span> {chapter.outcome}
          </span>
        )}
      </p>
      {chapter.next ? (
        <button
          type="button"
          className="btn p lg h-auto min-h-12 w-full py-2.5 whitespace-normal"
          disabled={disabled}
          onClick={() => onGo(chapter.next!.stepId)}
        >
          <span className="min-w-0">
            Keyingisi: {chapter.next.title}
            {chapter.next.optional && " (qo'shimcha)"}
          </span>
          <ArrowRight className="shrink-0" aria-hidden />
        </button>
      ) : (
        <Link href={`/tg/c/${courseId}`} replace className="btn p lg w-full no-underline!">
          Kursga qaytish
        </Link>
      )}
    </section>
  );
}
