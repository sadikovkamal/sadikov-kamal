"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Lock, Medal, Minus, X } from "lucide-react";
import { formatDue } from "@/lib/courses/due";
import { formatPoints } from "@/lib/exams/rules";
import { cn } from "@/lib/utils";
import { Choices } from "../../choices";
import { SolutionBox } from "../../solution-box";
import { StaleBanner, type Load } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { Ring, Screen } from "../../tg-ui";
import { useBack } from "../../use-back";
import type { Attempt } from "./page";

/** Score, place, and — when the exam allows it — every question reviewed. */
export function AttemptResult({
  a,
  result: r,
  state,
  reload,
}: {
  a: Attempt;
  result: NonNullable<Attempt["result"]>;
  state: Load<Attempt>;
  reload: () => void;
}) {
  useBack(`/tg/o/${a.exam.id}`);
  const [onlyWrong, setOnlyWrong] = useState(false);
  const questions = a.questions ?? [];
  const review = a.review;
  const passed = a.exam.passPercent === null ? null : r.percent >= a.exam.passPercent;
  const numbered = questions.map((q, i) => ({ q, no: i + 1 }));
  const shown = onlyWrong ? numbered.filter(({ q }) => review?.[q.id]?.isCorrect !== true) : numbered;
  const stats = [
    { label: "To'g'ri", value: r.correct, className: "text-ok" },
    { label: "Noto'g'ri", value: r.wrong, className: "text-err" },
    ...(review ? [{ label: "Javobsiz", value: Math.max(0, questions.length - r.correct - r.wrong), className: "text-ink" }] : []),
  ];

  return (
    <Screen>
      <StaleBanner state={state} reload={reload} />
      <section className="card rise flex flex-col items-center gap-3 px-4 py-6 text-center" aria-label="Natija">
        <p className="cap">{a.exam.title}</p>
        <Ring percent={r.percent} size={108} showValue />
        <h1 className="disp tnum text-[28px] leading-tight text-ink">
          {formatPoints(r.score)} <span className="subtle text-[17px]">/ {formatPoints(r.maxScore)} ball</span>
        </h1>
        {passed !== null && (
          <span className={cn("chip", passed ? "ok" : "e")}>
            {passed ? "O'tdingiz" : `O'tish chegarasi ${a.exam.passPercent}%`}
          </span>
        )}
        <dl className={cn("mt-1 grid w-full divide-x divide-line border-t border-line pt-4", review ? "grid-cols-3" : "grid-cols-2")}>
          {stats.map((s) => (
            <div key={s.label}>
              <dd className={cn("disp tnum text-[22px]", s.className)}>{s.value}</dd>
              <dt className="subtle text-[12px]">{s.label}</dt>
            </div>
          ))}
        </dl>
      </section>

      <div className="rise d1 grid gap-2.5">
        {a.exam.showRanking && (
          <Link href={`/tg/o/${a.exam.id}/ranking`} className="btn lg w-full">
            <Medal aria-hidden />
            Natijalar jadvali
          </Link>
        )}
        <Link href={`/tg/o/${a.exam.id}`} replace className="btn g lg w-full">
          {a.exam.kind === "olympiad" ? "Olimpiada sahifasi" : "Test sahifasi"}
        </Link>
      </div>

      {!review && (
        <p className="muted flex items-center gap-2.5 rounded-[12px] bg-s2 px-3.5 py-3 text-[13.5px]">
          <Lock className="size-4 shrink-0" aria-hidden />
          {a.exam.review === "never"
            ? "Bu yerda to'g'ri javoblar ko'rsatilmaydi."
            : `To'g'ri javoblar va tahlil ${a.exam.endsAt ? `${formatDue(a.exam.endsAt)} dan keyin` : "keyinroq"} ochiladi.`}
        </p>
      )}

      {review && (
        <section className="flex flex-col gap-3" aria-labelledby="review">
          <div className="flex items-center justify-between gap-2">
            <h2 id="review" className="disp text-[20px] text-ink">
              Tahlil
            </h2>
            <label className="flex h-11 cursor-pointer items-center gap-2 text-[13.5px] text-ink2">
              <input type="checkbox" className="size-4.5 accent-[var(--g-acc)]" checked={onlyWrong} onChange={(e) => setOnlyWrong(e.target.checked)} />
              Faqat xatolar
            </label>
          </div>
          {shown.length === 0 && <p className="muted text-[14px]">Xato yo&apos;q — hammasi to&apos;g&apos;ri!</p>}
          <ol className="flex flex-col gap-3">
            {shown.map(({ q, no }) => {
              const v = review[q.id];
              const ok = v?.isCorrect;
              return (
                <li key={q.id} className="card flex flex-col gap-3 p-4">
                  <p className="flex items-center gap-2 text-[13.5px]">
                    <span
                      className={cn(
                        "flex size-6 items-center justify-center rounded-full [&_svg]:size-3.5",
                        ok ? "bg-ok-soft text-ok" : ok === false ? "bg-err-soft text-err" : "bg-s2 text-ink3"
                      )}
                    >
                      {ok ? <Check aria-hidden /> : ok === false ? <X aria-hidden /> : <Minus aria-hidden />}
                    </span>
                    <span className="font-semibold text-ink">{no}-savol</span>
                    <span className="subtle">{ok ? "to'g'ri" : ok === false ? "noto'g'ri" : "javobsiz"}</span>
                    <span className="subtle tnum ml-auto">{formatPoints(q.points)} ball</span>
                  </p>
                  <TgMarkdown source={q.bodyMd} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
                  {q.kind === "closed" ? (
                    <Choices
                      name={q.id}
                      options={q.options}
                      value={q.answer?.optionId ?? null}
                      disabled
                      faded
                      toneOf={(x) => (x === v?.correctOptionId ? "ok" : x === q.answer?.optionId ? "err" : null)}
                    />
                  ) : (
                    q.answer?.text && (
                      <p className="text-[14px]">
                        Sizning javobingiz: <span className={cn("mono font-medium", ok ? "text-ok" : "text-err")}>{q.answer.text}</span>
                      </p>
                    )
                  )}
                  {v && <SolutionBox solution={v} options={q.options} />}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </Screen>
  );
}
