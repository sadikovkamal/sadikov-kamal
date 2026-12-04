"use client";

import { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, useTgJson } from "../tg-load";
import { useBack } from "../use-back";
import { Avatar, Chip, Screen, ScreenTitle, tgField } from "../tg-ui";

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

const STATUS = {
  submitted: { label: "Baholanmagan", tone: "warning" },
  graded: { label: "Baholangan", tone: "success" },
  returned: { label: "Qaytarilgan", tone: "danger" },
} as const;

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
  const select = `${tgField} h-11 text-sm`;

  return (
    <Screen>
      <ScreenTitle eyebrow={`${q.queue.length} ta yechim`} title="Topshiriqlar" />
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
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-muted px-4 py-10 text-center">
          <p aria-hidden className="font-display text-5xl text-success">✓</p>
          <p className="font-medium">Baholanmagan yechim yo&apos;q.</p>
          <p className="text-sm text-muted-foreground">Yangi yechim kelganda bot xabar beradi.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {q.queue.map((r, i) => {
            const st = STATUS[r.status];
            return (
              <li key={r.id} className="animate-rise" style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
                <Link
                  href={`/tg/t/${r.id}${query ? `?${query}` : ""}`}
                  className="surface-card flex items-center gap-3 p-3.5 transition-transform active:scale-[0.99]"
                >
                  <Avatar name={r.studentName} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.studentName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.courseTitle} · {r.pointTitle}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {formatDue(r.createdAt)}
                      {r.late && <span className="font-medium text-destructive"> · kechikkan</span>}
                    </span>
                  </span>
                  <Chip tone={st.tone} className="tabular-nums">
                    {r.status === "graded" ? `${r.score}/${r.maxPoints ?? 0}` : st.label}
                  </Chip>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Screen>
  );
}
