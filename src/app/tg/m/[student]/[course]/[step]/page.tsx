"use client";

import { useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, CircleAlert, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PrimaryAction, useTelegram } from "../../../../telegram-provider";
import { invalidateTg, LoadScreen, useTgJson, useTgPost } from "../../../../tg-load";
import { TgMarkdown } from "../../../../tg-markdown";
import { goBack, useBack } from "../../../../use-back";
import { Screen } from "../../../../tg-ui";
import { StepState, type MenteeStep } from "../step-state";

interface View {
  student: { id: string; name: string };
  course: { id: string; title: string };
  step: MenteeStep & { comment: string | null };
  prevId: string | null;
  nextId: string | null;
  nextWaitingId: string | null;
  bodyMd: string;
  answerMd: string | null;
  solutions: string[];
  test: {
    options: { id: string; bodyMd: string; isCorrect: boolean }[];
    answers: string[];
    chosenOptionId: string | null;
    answerText: string | null;
    attempts: number;
  } | null;
}

const LETTERS = "ABCDEFGHIJ";
const TRIM = "read [&>:first-child]:mt-0 [&>:last-child]:mb-0";

/** One step for the mentor: statement, answer, solutions; problems get points here. */
export default function MenteeStepPage() {
  const { student, course, step } = useParams<{ student: string; course: string; step: string }>();
  const base = `/tg/m/${student}/${course}`;
  useBack(base);
  const { state, reload } = useTgJson<View>(`/api/tg/mentor/${student}/${course}/${step}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} skeleton="page" />;
  return <StepCheck key={step} view={state.data} base={base} />;
}

function StepCheck({ view: v, base }: { view: View; base: string }) {
  const router = useRouter();
  // replace: Telegram's back button returns to the list, not through every step.
  const go = (id: string) => router.replace(`${base}/${id}`);
  return (
    <Screen className="gap-3.5">
      <header className="rise flex flex-col gap-1.5">
        <p className="subtle truncate text-[12px]">
          {v.student.name} · {v.step.chapterTitle}
        </p>
        <h1 className="disp text-[23px] leading-[1.2] text-ink">{v.step.pointTitle}</h1>
        <div>
          <StepState s={v.step} />
        </div>
      </header>

      <div className="card rise d1 p-3.5">
        <TgMarkdown source={v.bodyMd} className={TRIM} />
      </div>

      {v.test && <TestResult test={v.test} />}

      {v.answerMd && (
        <section className="rise d2 flex flex-col gap-1.5 rounded-[12px] bg-ok-soft px-3.5 py-3" aria-label="Javob">
          <p className="cap">Javob</p>
          <TgMarkdown source={v.answerMd} className={TRIM} />
        </section>
      )}
      {v.solutions.map((sol, i) => (
        <details key={i} className="group card rise d2 overflow-hidden" open={!v.answerMd && i === 0}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3.5 text-[14px] font-medium text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-ink3 transition-transform group-open:rotate-90" aria-hidden />
            Yechim {v.solutions.length > 1 ? i + 1 : ""}
          </summary>
          <div className="border-t border-line px-3.5 py-3">
            <TgMarkdown source={sol} className={TRIM} />
          </div>
        </details>
      ))}
      {v.step.kind === "problem" && !v.answerMd && v.solutions.length === 0 && (
        <p className="subtle text-[13px]">Bu masalaga javob yoki yechim kiritilmagan.</p>
      )}

      {v.step.kind === "problem" && <GradeForm view={v} base={base} />}

      <nav className="grid grid-cols-2 gap-2" aria-label="Topshiriqlar">
        <button type="button" disabled={!v.prevId} onClick={() => v.prevId && go(v.prevId)} className="btn lg w-full">
          <ChevronLeft aria-hidden />
          Oldingi
        </button>
        <button type="button" disabled={!v.nextId} onClick={() => v.nextId && go(v.nextId)} className="btn lg w-full">
          Keyingi
          <ChevronRight aria-hidden />
        </button>
      </nav>
    </Screen>
  );
}

function TestResult({ test }: { test: NonNullable<View["test"]> }) {
  return (
    <section className="rise d2 flex flex-col gap-2" aria-label="Test natijasi">
      {test.options.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {test.options.map((o, i) => {
            const chosen = o.id === test.chosenOptionId;
            return (
              <li
                key={o.id}
                className={cn(
                  "card flex min-h-12 items-center gap-3 px-3.5 py-2 text-[15px]",
                  o.isCorrect && "border-ok bg-ok-soft text-ok",
                  chosen && !o.isCorrect && "border-err bg-err-soft text-err"
                )}
              >
                <span className="mono w-4 shrink-0 text-[13px]" aria-hidden>
                  {LETTERS[i] ?? i + 1}
                </span>
                <TgMarkdown source={o.bodyMd} className="min-w-0 flex-1 [&_p]:my-0 [&.prose]:text-inherit" />
                {chosen && <span className="shrink-0 text-[12px]">o&apos;quvchi</span>}
                {o.isCorrect && <Check className="size-4 shrink-0" role="img" aria-label="To'g'ri javob" />}
                {chosen && !o.isCorrect && <X className="size-4 shrink-0" role="img" aria-label="Noto'g'ri" />}
              </li>
            );
          })}
        </ul>
      ) : (
        <dl className="card grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-3.5 py-3 text-[14px]">
          <dt className="subtle">O&apos;quvchi</dt>
          <dd className="mono text-ink">{test.answerText ?? "—"}</dd>
          <dt className="subtle">To&apos;g&apos;ri javob</dt>
          <dd className="mono text-ok">{test.answers.join(" yoki ")}</dd>
        </dl>
      )}
      <p className="subtle text-[12px]">
        Urinishlar: <span className="mono">{test.attempts}</span>
      </p>
    </section>
  );
}

function GradeForm({ view: v, base }: { view: View; base: string }) {
  const router = useRouter();
  const post = useTgPost();
  const { haptic } = useTelegram();
  const max = v.step.maxPoints ?? 0;
  const [score, setScore] = useState(v.step.score === null ? "" : String(v.step.score));
  const [comment, setComment] = useState(v.step.comment ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  // MainButton's handler can fire twice before `busy` re-renders: guard synchronously.
  const inFlight = useRef(false);

  async function send(action: "grade" | "return") {
    if (inFlight.current) return;
    if (action === "return" && !comment.trim()) {
      setError("Qaytarish sababini izohda yozing.");
      commentRef.current?.focus();
      return haptic("warning");
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const res = await post(`/api/tg/mentor/${v.student.id}/${v.course.id}/${v.step.id}`, { action, score, comment });
    inFlight.current = false;
    setBusy(false);
    if (!res.ok) {
      haptic("error");
      return setError(res.error);
    }
    haptic("success");
    invalidateTg("/api/tg/mentor", "/api/tg/me");
    if (v.nextWaitingId) router.replace(`${base}/${v.nextWaitingId}`);
    else goBack(router, base);
  }

  return (
    <form
      className="card rise d3 flex flex-col gap-3 p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (score.trim()) void send("grade");
      }}
    >
      <label className="lbl">
        <span>
          Ball <span className="mono subtle">(0–{max})</span>
        </span>
        <span className="flex gap-2">
          <input
            className="inp mono h-12 min-w-0 flex-1 text-[18px]"
            inputMode="decimal"
            autoComplete="off"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            disabled={busy}
          />
          {/* The usual verdicts in one tap. */}
          <button type="button" className="btn h-12 px-4" disabled={busy} onClick={() => setScore("0")}>
            0
          </button>
          <button type="button" className="btn h-12 px-4" disabled={busy} onClick={() => setScore(String(max))}>
            {max}
          </button>
        </span>
      </label>
      <label className="lbl">
        <span>
          Izoh <span className="subtle">(qaytarishda majburiy)</span>
        </span>
        <textarea
          ref={commentRef}
          className="inp text-[16px]"
          rows={2}
          maxLength={2000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          disabled={busy}
          placeholder="O'quvchiga izoh"
        />
      </label>
      {error && (
        <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      <PrimaryAction label="Ball qo'yish" onClick={() => void send("grade")} disabled={!score.trim()} busy={busy} />
      <button type="button" disabled={busy} onClick={() => void send("return")} className="btn lg w-full">
        <RotateCcw aria-hidden />
        Qayta ishlashga qaytarish
      </button>
    </form>
  );
}
