"use client";

import Link from "next/link";
import { BookOpen, Check, ChevronRight, CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { LoadScreen, Message, StaleBanner, useTgJson } from "./tg-load";
import { Ring, Screen, ScreenTitle } from "./tg-ui";

interface CourseRow {
  id: string;
  title: string;
  teacherName: string;
  total: number;
  completed: number;
  percent: number;
}

export interface CoursesNotice {
  tone: "ok" | "err";
  text: string;
}

/** "Kurslarim": the student's published courses (any teacher) with progress. */
export function StudentCourses({ notice, firstName }: { notice?: CoursesNotice; firstName?: string }) {
  const { state, reload } = useTgJson<{ courses: CourseRow[] }>("/api/tg/student/courses");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courses } = state.data;
  if (courses.length === 0 && !state.stale) {
    return (
      <Message
        icon={<BookOpen />}
        title="Kurslarim"
        text={`${notice?.text ?? ""} O'qituvchingiz sizni kursga biriktirgach, u shu yerda paydo bo'ladi.`.trim()}
      />
    );
  }
  // "Davom etish": the first started-but-unfinished course, else the first unfinished one.
  const current =
    courses.find((c) => c.percent > 0 && c.percent < 100) ?? courses.find((c) => c.percent < 100) ?? null;

  return (
    <Screen className="gap-3.5">
      <ScreenTitle kicker={firstName ? `Salom, ${firstName}` : undefined}>Kurslarim</ScreenTitle>
      <StaleBanner state={state} reload={reload} />

      {notice && (
        <p
          role="status"
          className={cn(
            "rise d1 flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13px]",
            notice.tone === "ok" ? "bg-ok-soft text-ok" : "bg-err-soft text-err"
          )}
        >
          {notice.tone === "ok" ? (
            <Check className="size-4 shrink-0" aria-hidden />
          ) : (
            <CircleAlert className="size-4 shrink-0" aria-hidden />
          )}
          {notice.text}
        </p>
      )}

      {current && (
        <Link
          href={`/tg/c/${current.id}`}
          className="rise d2 relative flex flex-col gap-2.5 overflow-hidden rounded-[12px] bg-acc p-4 text-primary-foreground no-underline! transition-colors hover:bg-acc-h"
        >
          <span className="mono relative text-[11px] tracking-[0.08em] opacity-80">DAVOM ETISH</span>
          <span className="relative text-[17px] font-semibold leading-snug">{current.title}</span>
          <span className="relative text-[13px] opacity-85">
            {current.teacherName} · <span className="mono">{current.completed} / {current.total}</span> qadam
          </span>
          <span
            className="relative block h-1.5 overflow-hidden rounded-full bg-primary-foreground/25"
            role="progressbar"
            aria-valuenow={current.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Kurs bo'yicha progress"
          >
            <span className="block h-full rounded-full bg-primary-foreground" style={{ width: `${current.percent}%` }} />
          </span>
        </Link>
      )}

      <div className="flex items-center justify-between pt-1">
        <h2 className="text-[15px] font-semibold text-ink">Barcha kurslar</h2>
        <Link href="/tg/grades" className="acc -mr-2 inline-flex min-h-11 items-center px-2 text-[13px]">
          Baholarim
        </Link>
      </div>

      <ul className="flex flex-col gap-2">
        {courses.map((c, i) => (
          <li key={c.id} className={cn("rise", i < 2 ? "d3" : "d4")}>
            <Link
              href={`/tg/c/${c.id}`}
              className="card lift flex min-h-16 items-center gap-3 p-3 text-ink no-underline!"
            >
              <Ring percent={c.percent} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{c.title}</span>
                <span className="subtle block truncate text-[12px]">
                  {c.teacherName} ·{" "}
                  <span className="mono">
                    {c.completed}/{c.total} · {c.percent}%
                  </span>
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
