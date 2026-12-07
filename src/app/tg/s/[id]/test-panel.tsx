"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { formatDue } from "@/lib/courses/due";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { invalidateTg, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";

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
    <p className="text-xs text-muted-foreground">
      Urinishlar: {attempts.used}
      {attempts.max !== null ? ` / ${attempts.max}` : ""}
      {attempts.reason && ` · ${attempts.reason}`}
    </p>
  );
}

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
  const [optionId, setOptionId] = useState<string | null>(null);
  const [text, setText] = useState("");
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
      haptic(res.data?.isCorrect ? "success" : "error");
      invalidateProgress();
      return onDone();
    }
    haptic("warning");
    setError(res.error);
    // 409: the attempt state moved on (deadline passed, answered elsewhere).
    if (res.status === 409) onDone();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-3 rounded-xl bg-card p-3"
    >
      {test.kind === "closed" ? (
        <fieldset className="space-y-2" disabled={!attempts.canSubmit || busy}>
          <legend className="sr-only">Variantlar</legend>
          {test.options.map((o) => {
            const correct = solution?.correctOptionId === o.id;
            // The option picked last time, when it was wrong.
            const wrong = !correct && last?.isCorrect === false && last.optionId === o.id;
            return (
              <label
                key={o.id}
                className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 ring-1 ${
                  correct ? "ring-2 ring-primary" : wrong ? "ring-destructive" : "ring-border"
                }`}
              >
                <input
                  type="radio"
                  name="option"
                  className="size-5 shrink-0 accent-[var(--primary)]"
                  checked={chosen === o.id}
                  onChange={() => setOptionId(o.id)}
                />
                <TgMarkdown source={o.bodyMd} className="flex-1 [&_p]:my-0" />
                {correct && <CheckCircle2 className="size-5 shrink-0 text-primary" aria-label="To'g'ri javob" />}
                {wrong && <XCircle className="size-5 shrink-0 text-destructive" aria-label="Noto'g'ri javob" />}
              </label>
            );
          })}
        </fieldset>
      ) : (
        <input
          value={attempts.canSubmit ? text : (last?.answerText ?? "")}
          onChange={(e) => setText(e.target.value)}
          disabled={!attempts.canSubmit || busy}
          inputMode={test.numeric ? "decimal" : "text"}
          maxLength={200}
          placeholder="Javob"
          aria-label="Javob"
          className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base"
        />
      )}

      {last && (
        <p
          role="status"
          className={`flex items-center gap-1.5 text-sm ${last.isCorrect ? "text-primary" : "text-destructive"}`}
        >
          {last.isCorrect ? (
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          ) : (
            <XCircle className="size-4 shrink-0" aria-hidden />
          )}
          <span>
            {last.isCorrect ? "To'g'ri!" : "Noto'g'ri."} Ball: {last.score ?? 0}
            {test.kind === "open" && attempts.canSubmit && last.answerText && ` · javobingiz: ${last.answerText}`}
            {last.createdAt && <span className="text-muted-foreground"> · {formatDue(last.createdAt)}</span>}
          </span>
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <AttemptsLine attempts={attempts} />
      {attempts.canSubmit && (
        <PrimaryAction label="Javob berish" onClick={() => void submit()} disabled={!ready} busy={busy} />
      )}

      {solution && (
        <div className="space-y-1 border-t border-border pt-3 text-sm">
          {test.kind === "open" && solution.answers.length > 0 && (
            <p>To&apos;g&apos;ri javob: {solution.answers.join(" yoki ")}</p>
          )}
          {solution.explanationMd && <TgMarkdown source={solution.explanationMd} className="text-sm" />}
        </div>
      )}
    </form>
  );
}
