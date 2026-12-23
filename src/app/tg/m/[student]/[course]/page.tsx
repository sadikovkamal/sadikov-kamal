"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronRight, ListChecks, Sigma } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { useTelegram } from "../../../telegram-provider";
import { invalidateTg, LoadScreen, StaleBanner, useTgJson, useTgPost } from "../../../tg-load";
import { useBack } from "../../../use-back";
import { Ring, Screen } from "../../../tg-ui";
import { StepState, type MenteeStep } from "./step-state";

interface View {
  student: { id: string; name: string };
  course: { id: string; title: string };
  progress: { total: number; completed: number; percent: number };
  score: number;
  maxScore: number;
  steps: MenteeStep[];
}

const FILTERS = [
  ["waiting", "Tekshirish"],
  ["problem", "Masalalar"],
  ["test", "Testlar"],
] as const;

/** One student in one course, for their mentor: problems to check, test results. */
export default function MenteePage() {
  const { student, course } = useParams<{ student: string; course: string }>();
  const router = useRouter();
  const post = useTgPost();
  const { confirm } = useTelegram();
  useBack("/tg/m");
  const url = `/api/tg/mentor/${student}/${course}`;
  const { state, reload } = useTgJson<View>(url);
  const [picked, setPicked] = useState<(typeof FILTERS)[number][0] | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const v = state.data;
  const count = {
    waiting: v.steps.filter((s) => s.waiting).length,
    problem: v.steps.filter((s) => s.kind === "problem").length,
    test: v.steps.filter((s) => s.kind === "test").length,
  };
  const filter = picked ?? (count.waiting ? "waiting" : count.problem ? "problem" : "test");
  const shown = v.steps.filter((s) => (filter === "waiting" ? s.waiting : s.kind === filter));

  async function leave() {
    if (!(await confirm(`${v.student.name}ga ustozlikni to'xtatasizmi?`))) return;
    const res = await post(url, {}, "DELETE");
    if (!res.ok) return setError(res.error);
    invalidateTg("/api/tg/mentor", "/api/tg/me");
    router.replace("/tg");
  }

  return (
    <Screen className="gap-3.5">
      <StaleBanner state={state} reload={reload} />
      <header className="rise flex items-center gap-3.5">
        <Ring percent={v.progress.percent} size={56} stroke={3.5} showValue />
        <div className="min-w-0">
          <h1 className="disp text-[21px] leading-[1.15] text-ink">{v.student.name}</h1>
          <p className="subtle mt-1 text-[12px]">
            {v.course.title} ·{" "}
            <span className="mono">
              {v.score} / {v.maxScore}
            </span>{" "}
            ball
          </p>
        </div>
      </header>

      <div className="rise d1 grid grid-cols-3 gap-1.5" role="group" aria-label="Saralash">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setPicked(key)}
            className={cn(
              "btn h-11 px-2 text-[13px]",
              filter === key && "border-transparent bg-ink text-bg hover:bg-ink"
            )}
          >
            {label} <span className="mono opacity-70">{count[key]}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <EmptyState glyph="∅" title={filter === "waiting" ? "Hammasi tekshirilgan" : "Bu yerda hech narsa yo'q"} className="py-10">
          {filter === "waiting" && "O'quvchi masalani «Yechdim» deb belgilasa, u shu yerda chiqadi."}
        </EmptyState>
      ) : (
        <ol className="card rise d2 overflow-hidden">
          {shown.map((s) => (
            <li key={s.id} className="border-b border-line last:border-b-0">
              <Link
                href={`/tg/m/${student}/${course}/${s.id}`}
                className="row-h flex min-h-14 items-center gap-3 px-3.5 py-2.5 text-ink no-underline!"
              >
                <span className="shrink-0 text-ink3 [&_svg]:size-4" aria-hidden>
                  {s.kind === "test" ? <ListChecks /> : <Sigma />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px]">{s.pointTitle}</span>
                  <span className="subtle block truncate text-[12px]">{s.chapterTitle}</span>
                </span>
                <StepState s={s} />
                <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
              </Link>
            </li>
          ))}
        </ol>
      )}

      {error && (
        <p role="alert" className="text-[13px] text-err">
          {error}
        </p>
      )}
      <button type="button" className="btn g h-11 self-center text-[13px] text-ink3" onClick={() => void leave()}>
        Ustozlikni to&apos;xtatish
      </button>
    </Screen>
  );
}
