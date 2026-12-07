"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import { tryTestAction } from "../_actions";

/**
 * "Sinab ko'rish": the teacher answers the SAVED question and the server
 * grades it with the same `checkAnswer` students will get.
 */
export function TryPanel({
  code,
  options,
}: {
  code: string;
  /** Closed test: option ids with server-rendered bodies. Null = open test. */
  options: { id: string; label: React.ReactNode }[] | null;
}) {
  const [optionId, setOptionId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ correct: boolean } | { error: string } | null>(null);
  // Bumped on every check so the feedback motion replays.
  const [attempt, setAttempt] = useState(0);
  const [pending, startTransition] = useTransition();

  function check(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await tryTestAction(code, options ? { optionId } : { text });
      setResult(res);
      setAttempt((n) => n + 1);
    });
  }

  const graded = result && !("error" in result) ? result : null;
  const correct = graded?.correct === true;
  const wrong = graded?.correct === false;

  return (
    <form onSubmit={check} className="flex flex-col gap-3">
      {options ? (
        <div role="radiogroup" aria-label="Javob" className="flex flex-col gap-1.5">
          {options.map((o, i) => {
            const selected = optionId === o.id;
            const letter = String.fromCharCode(65 + i);
            return (
              <label
                key={o.id}
                className={cn(
                  "flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[14px] transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-acc-ink",
                  !selected && "border-line2 hover:bg-s2",
                  selected && !graded && "border-acc bg-acc-soft",
                  selected && correct && "border-ok bg-ok-soft",
                  selected && wrong && "border-err bg-err-soft"
                )}
              >
                <input
                  type="radio"
                  name="try-option"
                  checked={selected}
                  onChange={() => {
                    setOptionId(o.id);
                    setResult(null);
                  }}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className={cn(
                    "mono mt-px flex size-5 shrink-0 items-center justify-center rounded-[5px] border text-[11px]",
                    !selected && "border-line2 text-ink3",
                    selected && !graded && "border-acc bg-acc text-white",
                    selected && correct && "border-ok text-ok",
                    selected && wrong && "border-err text-err"
                  )}
                >
                  {letter}
                </span>
                <span className="sr-only">{letter}.</span>
                <div className="min-w-0 flex-1">{o.label}</div>
              </label>
            );
          })}
        </div>
      ) : (
        <input
          aria-label="Javob"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResult(null);
          }}
          placeholder="Javobni kiriting"
          aria-invalid={wrong || undefined}
          className={cn(
            "inp h-11 text-base sm:h-9 md:text-sm",
            correct && "border-ok shadow-[0_0_0_3px_var(--g-ok-soft)]"
          )}
        />
      )}
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="submit" className="btn max-sm:h-11 max-sm:flex-1" disabled={pending}>
          {pending && <span className="spin" aria-hidden />}
          {pending ? "Tekshirilmoqda" : "Tekshirish"}
        </button>
        <div aria-live="polite" className="min-h-[26px]">
          {result &&
            ("error" in result ? (
              <p className="text-[13px] text-err">{result.error}</p>
            ) : result.correct ? (
              <p key={attempt} className="chip ok pulse h-[26px] [animation-iteration-count:2]">
                <span className="dot" aria-hidden />
                To&apos;g&apos;ri
              </p>
            ) : (
              <p key={attempt} className="chip e shake h-[26px]">
                <span className="dot" aria-hidden />
                Noto&apos;g&apos;ri
              </p>
            ))}
        </div>
      </div>
    </form>
  );
}
