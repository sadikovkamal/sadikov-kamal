"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { haptic, PrimaryAction, useTelegram } from "../../telegram-provider";
import { Chip } from "../../tg-ui";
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
  images?: { id: string }[];
}

/** POST JSON or FormData to a student route; returns the error text or null. */
export function useStudentPost() {
  const { tgFetch } = useTelegram();
  return async (url: string, body: FormData | object): Promise<string | null> => {
    try {
      const res = await tgFetch(url, {
        method: "POST",
        ...(body instanceof FormData
          ? { body }
          : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      });
      if (res.ok) return null;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      return data?.error ?? "Yuborib bo'lmadi";
    } catch {
      return navigator.onLine ? "Yuborib bo'lmadi" : "Internet aloqasi yo'q";
    }
  };
}

export function AttemptsLine({ attempts }: { attempts: Attempts }) {
  return (
    <p className="text-xs text-muted-foreground tabular-nums">
      Urinishlar: {attempts.used}
      {attempts.max !== null ? ` / ${attempts.max}` : ""}
      {attempts.reason && ` · ${attempts.reason}`}
    </p>
  );
}

let feedbackPending = false;

/** 6.2: closed options (with formulas) or an open answer; graded on submit. */
export function TestPanel({
  stepId,
  test,
  attempts,
  submissions,
  solution,
  onDone,
}: {
  stepId: string;
  test: { kind: "closed" | "open"; options: { id: string; bodyMd: string }[]; numeric: boolean };
  attempts: Attempts;
  submissions: SubmissionRow[];
  solution: { correctOptionId: string | null; answers: string[]; explanationMd: string | null } | null;
  onDone: () => void;
}) {
  const post = useStudentPost();
  const last = submissions.at(-1);
  const [optionId, setOptionId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = attempts.canSubmit ? optionId : (last?.optionId ?? null);

  const ready = test.kind === "closed" ? !!optionId : !!text.trim();
  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const err = await post(
      `/api/tg/student/steps/${stepId}/answer`,
      test.kind === "closed" ? { optionId } : { text }
    );
    setBusy(false);
    if (err) setError(err);
    else {
      feedbackPending = true;
      onDone();
    }
  }

  // Haptic result feedback, only right after this device submitted (the
  // panel remounts on reload, so a module flag carries the intent across).
  useEffect(() => {
    if (!feedbackPending || !last || last.isCorrect === null) return;
    feedbackPending = false;
    haptic(last.isCorrect ? "success" : "error");
  }, [last]);

  const LETTERS = "ABCDEFGHIJ";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-4"
    >
      {test.kind === "closed" ? (
        <fieldset className="space-y-2.5" disabled={!attempts.canSubmit || busy}>
          <legend className="sr-only">Variantlar</legend>
          {test.options.map((o, i) => {
            const correct = solution?.correctOptionId === o.id;
            const picked = chosen === o.id;
            const wrong = !attempts.canSubmit && picked && last?.isCorrect === false && !correct;
            const right = correct || (!attempts.canSubmit && picked && last?.isCorrect === true);
            return (
              <label
                key={o.id}
                className={[
                  "flex cursor-pointer items-center gap-3 rounded-2xl border-2 bg-card px-3.5 py-3 transition-all has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/25",
                  right
                    ? "animate-pop border-success bg-success-soft"
                    : wrong
                      ? "animate-shake border-destructive bg-danger-soft"
                      : picked
                        ? "border-accent-brand bg-accent-brand-soft/60"
                        : "border-border active:scale-[0.99]",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="option"
                  checked={picked}
                  onChange={() => {
                    haptic("tap");
                    setOptionId(o.id);
                  }}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className={[
                    "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
                    right
                      ? "bg-success text-white"
                      : wrong
                        ? "bg-destructive text-white"
                        : picked
                          ? "bg-accent-brand text-white dark:text-[#161b2e]"
                          : "border border-input bg-background",
                  ].join(" ")}
                >
                  {right ? <Check className="size-4" /> : wrong ? <X className="size-4" /> : LETTERS[i] ?? i + 1}
                </span>
                <TgMarkdown source={o.bodyMd} className="min-w-0 flex-1 [&_p]:my-0" />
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
          placeholder="Javobingiz"
          aria-label="Javob"
          className={[
            "h-14 w-full rounded-2xl border-2 bg-card px-4 text-lg outline-none transition-colors focus:border-accent-brand",
            last && !attempts.canSubmit
              ? last.isCorrect
                ? "border-success bg-success-soft"
                : "animate-shake border-destructive bg-danger-soft"
              : "border-border",
          ].join(" ")}
        />
      )}

      {last && (
        <p
          role="status"
          className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-sm font-medium ${
            last.isCorrect ? "bg-success-soft text-success" : "bg-danger-soft text-destructive"
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {last.isCorrect ? <Check className="size-4" aria-hidden /> : <X className="size-4" aria-hidden />}
            {last.isCorrect ? "To'g'ri!" : "Noto'g'ri."}
          </span>
          <Chip tone={last.isCorrect ? "success" : "danger"} className="bg-card">
            {last.score ?? 0} ball
          </Chip>
        </p>
      )}
      {error && (
        <p role="alert" className="animate-shake rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <AttemptsLine attempts={attempts} />
      {attempts.canSubmit && (
        <PrimaryAction label="Javob berish" onClick={() => void submit()} disabled={!ready} busy={busy} />
      )}

      {solution && (
        <div className="space-y-2 rounded-2xl bg-gold-soft p-4 text-sm text-foreground">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-gold-strong">Izoh</p>
          {test.kind === "open" && solution.answers.length > 0 && (
            <p className="font-medium">To&apos;g&apos;ri javob: {solution.answers.join(" yoki ")}</p>
          )}
          {solution.explanationMd && <TgMarkdown source={solution.explanationMd} className="text-sm" />}
        </div>
      )}
    </form>
  );
}
