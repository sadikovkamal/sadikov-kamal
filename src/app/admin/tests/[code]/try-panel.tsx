"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const [pending, startTransition] = useTransition();

  function check(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      setResult(await tryTestAction(code, options ? { optionId } : { text }));
    });
  }

  return (
    <form onSubmit={check} className="space-y-3">
      {options ? (
        <div role="radiogroup" aria-label="Javob" className="space-y-2">
          {options.map((o, i) => (
            <label
              key={o.id}
              className={cn(
                "flex items-start gap-2 rounded-lg ring-1 ring-foreground/10 px-3 py-2 cursor-pointer text-sm",
                optionId === o.id && "ring-[var(--accent-brand)]"
              )}
            >
              <input
                type="radio"
                name="try-option"
                checked={optionId === o.id}
                onChange={() => {
                  setOptionId(o.id);
                  setResult(null);
                }}
                className="mt-1 accent-[var(--accent-brand)]"
              />
              <span className="font-medium shrink-0">{String.fromCharCode(65 + i)}.</span>
              <div className="min-w-0 flex-1">{o.label}</div>
            </label>
          ))}
        </div>
      ) : (
        <Input
          aria-label="Javob"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResult(null);
          }}
          placeholder="Javobni kiriting"
        />
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Tekshirilmoqda…" : "Tekshirish"}
        </Button>
        <p aria-live="polite" className="text-sm">
          {result &&
            ("error" in result ? (
              <span className="text-destructive">{result.error}</span>
            ) : result.correct ? (
              <span className="text-green-700 dark:text-green-400 font-medium">To&apos;g&apos;ri</span>
            ) : (
              <span className="text-destructive font-medium">Noto&apos;g&apos;ri</span>
            ))}
        </p>
      </div>
    </form>
  );
}
