"use client";

import Link from "next/link";
import { LoadScreen, Message, StaleBanner, useTgJson } from "./tg-load";

interface CourseRow {
  id: string;
  title: string;
  teacherName: string;
  total: number;
  completed: number;
  percent: number;
}

/** "Kurslarim": the student's published courses (any teacher) with progress. */
export function StudentCourses({ notice }: { notice?: string }) {
  const { state, reload } = useTgJson<{ courses: CourseRow[] }>("/api/tg/student/courses");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courses } = state.data;
  if (courses.length === 0 && !state.stale) {
    return (
      <Message
        title="Kurslarim"
        text={`${notice ?? ""} O'qituvchingiz sizni kursga biriktirgach, u shu yerda paydo bo'ladi.`.trim()}
      />
    );
  }
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Kurslarim</h1>
        <Link
          href="/tg/grades"
          className="flex min-h-11 items-center rounded-lg bg-secondary px-3 text-sm font-medium"
        >
          Baholarim
        </Link>
      </div>
      <StaleBanner state={state} reload={reload} />
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      <ul className="space-y-2">
        {courses.map((c) => (
          <li key={c.id}>
            <Link href={`/tg/c/${c.id}`} className="block space-y-2 rounded-xl bg-card p-3">
              <span className="block font-medium">{c.title}</span>
              <span className="block text-xs text-muted-foreground">{c.teacherName}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuenow={c.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${c.title}: bajarilgan qism`}
                >
                  <span className="block h-full bg-primary" style={{ width: `${c.percent}%` }} />
                </span>
                {c.completed}/{c.total} · {c.percent}%
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
