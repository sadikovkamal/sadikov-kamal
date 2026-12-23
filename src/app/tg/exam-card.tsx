"use client";

import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Clock, ListChecks, Trophy, Users } from "lucide-react";
import { formatDue } from "@/lib/courses/due";
import { examPhase, formatDuration, formatPoints } from "@/lib/exams/rules";
import type { ExamCard as Exam } from "@/lib/exams/student";
import { cn } from "@/lib/utils";
import { formatLeft, useNow } from "./use-now";

const Facts = ({ e, className }: { e: Exam; className?: string }) => (
  <span className={cn("flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12.5px] [&_svg]:size-3.5", className)}>
    <span className="inline-flex items-center gap-1.5">
      <ListChecks aria-hidden />
      <span className="tnum">{e.questions}</span> savol
    </span>
    {e.durationMin && (
      <span className="inline-flex items-center gap-1.5">
        <Clock aria-hidden />
        {formatDuration(e.durationMin)}
      </span>
    )}
    {e.people > 0 && (
      <span className="inline-flex items-center gap-1.5">
        <Users aria-hidden />
        <span className="tnum">{e.people}</span>
      </span>
    )}
  </span>
);

/** The one exam to look at now: on, or next, with a live countdown. */
export function ExamHero({ e }: { e: Exam }) {
  const now = useNow();
  const phase = examPhase(e, now);
  const until = phase === "soon" ? e.startsAt : e.endsAt;
  return (
    <Link
      href={`/tg/o/${e.id}`}
      className="rise relative flex shrink-0 flex-col gap-3 overflow-hidden rounded-[16px] bg-acc p-4 text-primary-foreground no-underline! transition-colors hover:bg-acc-h sm:p-5"
    >
      <span
        aria-hidden
        className="math pointer-events-none absolute -right-2 -bottom-9 text-[150px] leading-none opacity-[0.13] select-none"
      >
        ∑
      </span>
      <span className="relative flex items-center justify-between gap-2 text-[12px] font-medium">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/18 px-2.5 py-1">
          {phase === "open" ? (
            <span className="pulse size-1.5 rounded-full bg-primary-foreground" aria-hidden />
          ) : (
            <Trophy className="size-3.5" aria-hidden />
          )}
          {e.running ? "Davom etmoqda" : phase === "open" ? "Hozir ochiq" : phase === "soon" ? "Yaqinda" : "Yakunlandi"}
        </span>
        {until && phase !== "ended" && (
          <span className="tnum opacity-90">
            {phase === "soon" ? "Boshlanishiga " : "Tugashiga "}
            {formatLeft(new Date(until).getTime() - now)}
          </span>
        )}
      </span>
      <span className="disp relative text-[21px] leading-[1.2]">{e.title}</span>
      <Facts e={e} className="relative opacity-90" />
      <span className="relative mt-0.5 inline-flex h-11 items-center justify-center gap-2 rounded-[10px] bg-primary-foreground text-[14px] font-semibold text-[var(--g-acc)] [&_svg]:size-4">
        {e.running ? "Davom ettirish" : phase === "open" ? "Qatnashish" : "Batafsil"}
        <ArrowRight aria-hidden />
      </span>
    </Link>
  );
}

/** One exam in a list. */
export function ExamCard({ e }: { e: Exam }) {
  const now = useNow(30_000);
  const phase = examPhase(e, now);
  return (
    <Link href={`/tg/o/${e.id}`} className="card lift flex h-full items-center gap-3 p-3.5 text-ink no-underline!">
      <span
        aria-hidden
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-[12px] [&_svg]:size-5",
          e.best ? "bg-ok-soft text-ok" : phase === "ended" ? "bg-s2 text-ink3" : "bg-acc-soft text-acc-ink"
        )}
      >
        {e.best ? <Check /> : e.kind === "olympiad" ? <Trophy /> : <ListChecks />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-[14.5px] leading-snug font-medium">{e.title}</span>
        <Facts e={e} className="text-ink3" />
        <span className="text-[12.5px]">
          {e.running ? (
            <span className="font-medium text-warn">Boshlagansiz — davom eting</span>
          ) : e.best ? (
            <span className="text-ok">
              Natija: <span className="tnum font-medium">{formatPoints(e.best.score)}</span> / {formatPoints(e.best.maxScore)}{" "}
              ({e.best.percent}%)
            </span>
          ) : phase === "soon" ? (
            <span className="text-acc-ink">{formatDue(e.startsAt!)} da boshlanadi</span>
          ) : phase === "ended" ? (
            <span className="subtle">{formatDue(e.endsAt!)} da yakunlangan</span>
          ) : e.endsAt ? (
            <span className="text-ok">{formatDue(e.endsAt)} gacha ochiq</span>
          ) : null}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
    </Link>
  );
}
