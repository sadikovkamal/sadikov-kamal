"use client";

import { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, useTgJson } from "../tg-load";
import { useBack } from "../use-back";

interface Queue {
  queue: {
    id: string;
    status: "submitted" | "graded" | "returned";
    score: number | null;
    maxPoints: number | null;
    attemptNo: number;
    createdAt: string;
    late: boolean;
    courseTitle: string;
    pointTitle: string;
    studentName: string;
  }[];
  courses: { id: string; title: string }[];
  steps: { id: string; label: string }[];
  students: { id: string; fullName: string }[];
}

const STATUS = { submitted: "Baholanmagan", graded: "Baholangan", returned: "Qaytarilgan" } as const;

/** Teacher's grading queue in the Mini App; filters live in the URL. */
export default function TeacherQueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  useBack();
  const router = useRouter();
  const sp = use(searchParams);
  const query = new URLSearchParams(
    Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "")
  ).toString();
  const { state, reload } = useTgJson<Queue>(`/api/tg/teacher/submissions?${query}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const q = state.data;

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === "course") next.delete("step");
    router.replace(`/tg/t?${next}`);
  };
  const select = "w-full rounded-lg border bg-card px-2 py-2 text-sm";

  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-lg font-semibold">Topshiriqlar</h1>
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Kurs" className={select} value={sp.course ?? ""} onChange={(e) => setFilter("course", e.target.value)}>
          <option value="">Barcha kurslar</option>
          {q.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <select aria-label="Masala" className={select} value={sp.step ?? ""} onChange={(e) => setFilter("step", e.target.value)} disabled={!sp.course}>
          <option value="">Barcha masalalar</option>
          {q.steps.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select aria-label="O'quvchi" className={select} value={sp.student ?? ""} onChange={(e) => setFilter("student", e.target.value)}>
          <option value="">Barcha o&apos;quvchilar</option>
          {q.students.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
        </select>
        <select aria-label="Holat" className={select} value={sp.status === "all" ? "all" : ""} onChange={(e) => setFilter("status", e.target.value)}>
          <option value="">Baholanmaganlar</option>
          <option value="all">Hammasi</option>
        </select>
      </div>
      {q.queue.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">Baholanmagan yechim yo&apos;q.</p>
      ) : (
        <ul className="divide-y rounded-xl bg-card">
          {q.queue.map((r) => (
            <li key={r.id}>
              <Link href={`/tg/t/${r.id}${query ? `?${query}` : ""}`} className="block px-3 py-2">
                <span className="flex justify-between gap-2">
                  <span className="font-medium">{r.studentName}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {STATUS[r.status]}
                    {r.status === "graded" && ` · ${r.score}/${r.maxPoints ?? 0}`}
                  </span>
                </span>
                <span className="block text-xs text-muted-foreground">
                  {r.courseTitle} · {r.pointTitle} · {formatDue(r.createdAt)}
                  {r.late && <span className="text-destructive"> · kechikkan</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
