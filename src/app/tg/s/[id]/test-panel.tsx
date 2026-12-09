"use client";

import { useEffect, useState } from "react";
import { Check, CircleAlert, X } from "lucide-react";
import { formatDue } from "@/lib/courses/due";
import { cn } from "@/lib/utils";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { invalidateTg, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { clearAnswerDraft, loadAnswerDraft, saveAnswerDraft } from "../../draft-store";

export interface Attempts {
  used: number;
  max: number | null;
  canSubmit: boolean;
  reason: string | null;
}

export interface SubmissionRow {
  id: string;
  attemptNo: number;
  status: "submitted" | "graded" | "returned";
  optionId: string | null;
  answerText: string | null;
  isCorrect: boolean | null;
  score: number | null;
  comment: string | null;
  /** When it was sent (ISO). */
  createdAt?: string;
  images?: { id: string }[];
}

/** What the panel holds that leaving the step would lose. */
export type Draft = "none" | "dirty" | "busy";

/** Tell the step page about an unsent answer / a request in flight. */
export function useReportDraft(draft: Draft, onDraft: (d: Draft) => void) {
  useEffect(() => {
    onDraft(draft);
  }, [draft, onDraft]);
  useEffect(() => () => onDraft("none"), [onDraft]);
}

/** The student's progress changed: course lists and grades must refetch. */
export function invalidateProgress() {
  invalidateTg("/api/tg/student/courses", "/api/tg/student/grades");
}

export function AttemptsLine({ attempts }: { attempts: Attempts }) {
  return (
    <p className="subtle text-[12px]">
      Urinishlar:{" "}
      <span className="mono">
        {attempts.used}
        {attempts.max !== null ? ` / ${attempts.max}` : ""}
      </span>
      {attempts.reason && ` · ${attempts.reason}`}
    </p>
  );
}

const LETTERS = "ABCDEFGHIJ";

/** 6.2: closed options (with formulas) or an open answer; graded on submit. */
export function TestPanel({
  stepId,
  test,
  attempts,
  submissions,
  solution,
  onDone,
  onDraft,
}: {
  stepId: string;
  test: { kind: "closed" | "open"; options: { id: string; bodyMd: string }[]; numeric: boolean };
  attempts: Attempts;
  submissions: SubmissionRow[];
  solution: { correctOptionId: string | null; answers: string[]; explanationMd: string | null } | null;
  onDone: () => void;
  onDraft: (d: Draft) => void;
}) {
  const post = useTgPost();
  const { haptic } = useTelegram();
  const last = submissions.at(-1);
  // The panel mounts only after the step loaded on the client, so the
  // saved draft can seed the initial state directly.
  const [draft] = useState(() =>
    attempts.canSubmit && typeof window !== "undefined" ? loadAnswerDraft(stepId) : null
  );
  const [optionId, setOptionId] = useState<string | null>(() =>
    draft?.optionId && test.options.some((o) => o.id === draft.optionId) ? draft.optionId : null
  );
  const [text, setText] = useState(() => (test.kind === "open" ? (draft?.text ?? "") : ""));
  useEffect(() => {
    if (attempts.canSubmit) saveAnswerDraft(stepId, { optionId, text });
  }, [attempts.canSubmit, stepId, optionId, text]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = attempts.canSubmit ? optionId : (last?.optionId ?? null);

  const ready = test.kind === "closed" ? !!optionId : !!text.trim();
  useReportDraft(busy ? "busy" : attempts.canSubmit && ready ? "dirty" : "none", onDraft);

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await post<{ isCorrect?: boolean }>(
      `/api/tg/student/steps/${stepId}/answer`,
      test.kind === "closed" ? { optionId } : { text }
    );
    setBusy(false);
    if (res.ok) {
      clearAnswerDraft(stepId);
      haptic(res.data?.isCorrect ? "success" : "error");
      invalidateProgress();
      return onDone();
    }
    haptic("warning");
    setError(res.error);
    // 409: the attempt state moved on (deadline passed, answered elsewhere).
    if (res.status === 409) onDone();
  }

  const lastWrong = !!last && last.isCorrect === false;
  const lastRight = !!last && last.isCorrect === true;
  // Feedback on the field itself only while it still shows the graded answer.
  const openFeedback = !attempts.canSubmit && last ? (lastRight ? "ok" : lastWrong ? "err" : null) : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="rise d2 flex flex-col gap-3"
    >
      {test.kind === "closed" ? (
        <fieldset className="flex flex-col gap-2" disabled={!attempts.canSubmit || busy}>
          <legend className="sr-only">Variantlar</legend>
          {test.options.map((o, i) => {
            const isSolution = solution?.correctOptionId === o.id;
            const isLast = last?.optionId === o.id;
            const picked = attempts.canSubmit && optionId === o.id;
            // Priority: the student's new pick > graded answer > revealed solution.
            const tone = picked
              ? "sel"
              : isLast && lastRight
                ? "ok"
                : isLast && lastWrong
                  ? "err"
                  : isSolution
                    ? "ok"
                    : null;
            return (
              <label
                key={o.id}
                className={cn(
                  "card flex min-h-[52px] items-center gap-3 px-3.5 py-2 text-[15px] transition-colors",
                  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc-ink",
                  attempts.canSubmit && !busy && "cursor-pointer hover:border-line2 hover:bg-s2",
                  tone === "sel" && "border-acc bg-acc-soft text-ink hover:border-acc hover:bg-acc-soft",
                  tone === "ok" && "border-ok bg-ok-soft text-ok",
                  tone === "ok" && isLast && "pulse [animation-iteration-count:3]",
                  tone === "err" && "shake border-err bg-err-soft text-err",
                  !tone && !attempts.canSubmit && "text-ink3"
                )}
              >
                <input
                  type="radio"
                  name="option"
                  className="sr-only"
                  checked={chosen === o.id}
                  onChange={() => setOptionId(o.id)}
                />
                <span className={cn("mono w-4 shrink-0 text-[13px]", !tone && "subtle")} aria-hidden>
                  {LETTERS[i] ?? i + 1}
                </span>
                <TgMarkdown source={o.bodyMd} className="min-w-0 flex-1 [&_p]:my-0 [&.prose]:text-inherit" />
                {tone === "ok" && <Check className="size-4 shrink-0" aria-label="To'g'ri" role="img" />}
                {tone === "err" && <X className="size-4 shrink-0" aria-label="Noto'g'ri" role="img" />}
              </label>
            );
          })}
        </fieldset>
      ) : (
        <label className="lbl">
          Javobingiz
          <input
            value={attempts.canSubmit ? text : (last?.answerText ?? "")}
            onChange={(e) => setText(e.target.value)}
            disabled={!attempts.canSubmit || busy}
            inputMode={test.numeric ? "decimal" : "text"}
            autoComplete="off"
            maxLength={200}
            placeholder="Javob"
            className={cn(
              "inp h-12 text-[16px] disabled:opacity-100",
              openFeedback === "ok" && "pulse [animation-iteration-count:3] border-ok bg-ok-soft text-ok",
              openFeedback === "err" && "shake border-err bg-err-soft text-err"
            )}
          />
        </label>
      )}

      {last && (
        <p
          role="status"
          className={cn(
            "flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[14px]",
            lastRight ? "bg-ok-soft text-ok" : "bg-err-soft text-err",
            lastWrong && attempts.canSubmit && "shake"
          )}
        >
          {lastRight ? <Check className="size-4 shrink-0" aria-hidden /> : <X className="size-4 shrink-0" aria-hidden />}
          <span className="flex-1 font-medium">{lastRight ? "To'g'ri!" : "Noto'g'ri."}</span>
          <span className="text-[13px]">
            Ball: <span className="mono">{last.score ?? 0}</span>
          </span>
        </p>
      )}
      {last && ((test.kind === "open" && attempts.canSubmit && last.answerText) || last.createdAt) && (
        <p className="subtle -mt-1 text-[12px]">
          {test.kind === "open" && attempts.canSubmit && last.answerText && (
            <>
              Oxirgi javobingiz: <span className="mono text-ink2">{last.answerText}</span>
              {last.createdAt && " · "}
            </>
          )}
          {last.createdAt && <span className="mono">{formatDue(last.createdAt)}</span>}
        </p>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-2 text-[13px] text-err">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      <AttemptsLine attempts={attempts} />
      {attempts.canSubmit && (
        <PrimaryAction label="Javob berish" onClick={() => void submit()} disabled={!ready} busy={busy} />
      )}

      {solution &&
        (solution.explanationMd ||
          (test.kind === "open" && solution.answers.length > 0) ||
          (test.kind === "closed" && solution.correctOptionId)) && (
        <div className="rise card flex flex-col gap-1.5 px-3.5 py-3 text-[14px] leading-[1.55]">
          <p className="cap">Yechim</p>
          {test.kind === "open" && solution.answers.length > 0 && (
            <p className="font-semibold text-ink">
              To&apos;g&apos;ri javob: <span className="math font-normal">{solution.answers.join(" yoki ")}</span>
            </p>
          )}
          {test.kind === "closed" && solution.correctOptionId && (
            <p className="font-semibold text-ink">
              To&apos;g&apos;ri javob:{" "}
              <span className="mono">
                {LETTERS[test.options.findIndex((o) => o.id === solution.correctOptionId)] ?? "—"}
              </span>
            </p>
          )}
          {solution.explanationMd && <TgMarkdown source={solution.explanationMd} className="text-[14px] [&.prose]:text-ink2" />}
        </div>
      )}
    </form>
  );
}
