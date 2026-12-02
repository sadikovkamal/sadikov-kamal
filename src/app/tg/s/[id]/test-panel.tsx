"use client";

import { useState } from "react";
import { useTelegram } from "../../telegram-provider";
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

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await post(
      `/api/tg/student/steps/${stepId}/answer`,
      test.kind === "closed" ? { optionId } : { text }
    );
    setBusy(false);
    if (err) setError(err);
    else onDone();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl bg-card p-3">
      {test.kind === "closed" ? (
        <fieldset className="space-y-2" disabled={!attempts.canSubmit || busy}>
          <legend className="sr-only">Variantlar</legend>
          {test.options.map((o) => {
            const correct = solution?.correctOptionId === o.id;
            return (
              <label
                key={o.id}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 ring-1 ${
                  correct ? "ring-2 ring-primary" : "ring-border"
                }`}
              >
                <input
                  type="radio"
                  name="option"
                  checked={chosen === o.id}
                  onChange={() => setOptionId(o.id)}
                />
                <TgMarkdown source={o.bodyMd} className="[&_p]:my-0" />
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
          className="w-full rounded-lg border bg-background px-3 py-2"
        />
      )}

      {last && (
        <p role="status" className={last.isCorrect ? "text-sm text-primary" : "text-sm text-destructive"}>
          {last.isCorrect ? "To'g'ri!" : "Noto'g'ri."} Ball: {last.score ?? 0}
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <AttemptsLine attempts={attempts} />
      {attempts.canSubmit && (
        <button
          type="submit"
          disabled={busy || (test.kind === "closed" ? !optionId : !text.trim())}
          className="w-full rounded-lg bg-primary px-4 py-3 text-primary-foreground disabled:opacity-40"
        >
          {busy ? "Yuborilmoqda…" : "Javob berish"}
        </button>
      )}

      {solution && (
        <div className="space-y-1 border-t pt-3 text-sm">
          {test.kind === "open" && solution.answers.length > 0 && (
            <p>To&apos;g&apos;ri javob: {solution.answers.join(" yoki ")}</p>
          )}
          {solution.explanationMd && <TgMarkdown source={solution.explanationMd} className="text-sm" />}
        </div>
      )}
    </form>
  );
}
