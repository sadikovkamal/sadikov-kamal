"use client";

import { use } from "react";
import Link from "next/link";
import { ChevronRight, Inbox } from "lucide-react";
import { EmptyState, StatusChip, type Tone } from "@/components/grafit";
import { useRouter } from "next/navigation";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, StaleBanner, useTgJson } from "../tg-load";
import { useBack } from "../use-back";
import { initials, Screen, ScreenTitle } from "../tg-ui";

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
  /** Rows under these filters (all pages). */
  total: number;
  page: number;
  pageSize: number;
  courses: { id: string; title: string }[];
  steps: { id: string; label: string }[];
  students: { id: string; fullName: string }[];
}

const STATUS: Record<Queue["queue"][number]["status"], { tone: Tone; text: string }> = {
  submitted: { tone: "warn", text: "Baholanmagan" },
  graded: { tone: "ok", text: "Baholangan" },
  returned: { tone: "err", text: "Qaytarilgan" },
};

/** Teacher's grading queue in the Mini App; filters live in the URL. */
export default function TeacherQueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  useBack("/tg");
  const router = useRouter();
  const sp = use(searchParams);
  const query = new URLSearchParams(
    Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "")
  ).toString();
  // keepPrevious: changing a filter dims the old list instead of blanking the screen.
  const { state, reload } = useTgJson<Queue>(`/api/tg/teacher/submissions?${query}`, { keepPrevious: true });
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const q = state.data;

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === "course") next.delete("step");
    if (key !== "page") next.delete("page");
    router.replace(`/tg/t?${next}`);
  };
  const select = "inp h-11 min-w-0 text-[16px]";
  const filtered = !!(sp.course || sp.step || sp.student);
  const all = sp.status === "all";

  return (
    <Screen className="gap-3.5">
      <ScreenTitle aside={<span className="mono subtle pb-1 text-[13px]">{q.total} ta</span>}>
        Topshiriqlar
      </ScreenTitle>
      <StaleBanner state={state} reload={reload} />
      <div className="rise d1 grid grid-cols-2 gap-2">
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
      <div
        aria-busy={state.refreshing}
        className={state.refreshing ? "opacity-60 transition-opacity" : "transition-opacity"}
      >
      {q.queue.length === 0 ? (
        <EmptyState
          icon={<Inbox />}
          title={all ? "Bu filtr bo'yicha yechim yo'q" : "Baholanmagan yechim yo'q"}
          className="py-10"
        >
          {filtered ? "Filtrlarni o'zgartirib ko'ring." : "Yangi yechimlar kelganda shu yerda paydo bo'ladi."}
        </EmptyState>
      ) : (
        <ul className="rise d2 card overflow-hidden">
          {q.queue.map((r) => (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <Link
                href={`/tg/t/${r.id}${query ? `?${query}` : ""}`}
                className="row-h flex min-h-[60px] items-center gap-3 px-3 py-2.5 text-ink no-underline!"
              >
                <span className="av size-9 text-[12px]" aria-hidden>
                  {initials(r.studentName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[14px]">{r.studentName}</span>
                    <StatusChip tone={STATUS[r.status].tone} className="shrink-0">
                      {r.status === "graded" ? (
                        <span className="mono">
                          {r.score}/{r.maxPoints ?? 0}
                        </span>
                      ) : (
                        STATUS[r.status].text
                      )}
                    </StatusChip>
                  </span>
                  <span className="subtle block truncate text-[12px]">
                    {r.courseTitle} · {r.pointTitle} · <span className="mono">{formatDue(r.createdAt)}</span>
                    {r.late && <span className="text-err"> · kechikkan</span>}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {q.total > q.pageSize && (
        <nav aria-label="Sahifalar" className="flex items-center justify-between gap-2 pt-3">
          <button
            type="button"
            className="btn h-11"
            disabled={q.page <= 1 || state.refreshing}
            onClick={() => setFilter("page", q.page > 2 ? String(q.page - 1) : "")}
          >
            Oldingi
          </button>
          <span className="mono subtle text-[12.5px]">
            {(q.page - 1) * q.pageSize + 1}–{Math.min(q.page * q.pageSize, q.total)} / {q.total}
          </span>
          <button
            type="button"
            className="btn h-11"
            disabled={q.page * q.pageSize >= q.total || state.refreshing}
            onClick={() => setFilter("page", String(q.page + 1))}
          >
            Keyingi
          </button>
        </nav>
      )}
      </div>
    </Screen>
  );
}
