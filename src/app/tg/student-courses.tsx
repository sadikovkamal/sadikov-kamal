"use client";

import Link from "next/link";
import { ChevronRight, CircleAlert, CircleCheck, Star } from "lucide-react";
import { LoadScreen, Message, useTgJson } from "./tg-load";
import { ProgressBar, ProgressRing, Screen, ScreenTitle } from "./tg-ui";

interface CourseRow {
  id: string;
  title: string;
  teacherName: string;
  total: number;
  completed: number;
  percent: number;
}

/** "Kurslarim": the student's published courses (any teacher) with progress. */
export function StudentCourses({
  firstName,
  notice,
  noticeTone = "success",
}: {
  firstName?: string;
  notice?: string;
  noticeTone?: "success" | "danger";
}) {
  const { state, reload } = useTgJson<{ courses: CourseRow[] }>("/api/tg/student/courses");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courses } = state.data;
  if (courses.length === 0) {
    return (
      <Message
        glyph="∅"
        title="Hali kurs yo'q"
        text={`${notice ?? ""} O'qituvchingiz sizni kursga biriktirgach, u shu yerda paydo bo'ladi.`.trim()}
      />
    );
  }
  // "Continue" = the first course that is started but not finished, else the first unfinished.
  const current =
    courses.find((c) => c.percent > 0 && c.percent < 100) ?? courses.find((c) => c.percent < 100);

  return (
    <Screen>
      <ScreenTitle eyebrow={firstName ? `Salom, ${firstName}` : undefined} title="Kurslarim" />

      {notice && (
        <p
          role="status"
          className={`animate-rise flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm ${
            noticeTone === "danger" ? "bg-danger-soft text-destructive" : "bg-success-soft text-success"
          }`}
        >
          {noticeTone === "danger" ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          {notice}
        </p>
      )}

      {current && (
        <Link
          href={`/tg/c/${current.id}`}
          className="animate-rise relative block space-y-3 overflow-hidden rounded-[20px] bg-[#1e3a6e] bg-[radial-gradient(circle_at_100%_0%,rgb(217_174_91/0.45),transparent_55%)] p-5 text-white transition-transform active:scale-[0.99]"
          style={{ "--i": 1 } as React.CSSProperties}
        >
          <span className="relative block font-mono text-[11px] uppercase tracking-[0.14em] text-[#d9ae5b]">
            {current.percent > 0 ? "Davom etish" : "Boshlash"}
          </span>
          <span className="relative block text-lg font-semibold leading-snug">{current.title}</span>
          <span className="relative block text-[13px] text-[#c9d4ec]">
            {current.completed} / {current.total} qadam · {current.percent}%
          </span>
          <span className="relative block h-1.5 overflow-hidden rounded-full bg-white/20">
            <span className="animate-fill block h-full rounded-full bg-[#d9ae5b]" style={{ width: `${current.percent}%` }} />
          </span>
        </Link>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Barcha kurslar</h2>
          <Link
            href="/tg/grades"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-accent-brand"
          >
            <Star className="size-3.5" aria-hidden />
            Baholarim
          </Link>
        </div>
        <ul className="space-y-2.5">
          {courses.map((c, i) => (
            <li key={c.id} className="animate-rise" style={{ "--i": i + 2 } as React.CSSProperties}>
              <Link
                href={`/tg/c/${c.id}`}
                className="surface-card flex items-center gap-3.5 p-3.5 transition-transform active:scale-[0.99]"
              >
                <ProgressRing percent={c.percent} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block truncate font-semibold">{c.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {c.teacherName} · {c.completed}/{c.total} qadam
                  </span>
                  <ProgressBar percent={c.percent} className="h-1" />
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Screen>
  );
}
