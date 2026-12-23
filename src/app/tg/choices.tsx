"use client";

import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { TgMarkdown } from "./tg-markdown";

export const LETTERS = "ABCDEFGHIJ";

export type ChoiceTone = "sel" | "ok" | "err" | null;

/** Options of a closed question as large radio cards (formulas and all). */
export function Choices({
  options,
  value,
  onPick,
  disabled,
  faded = false,
  toneOf,
  name = "option",
}: {
  options: { id: string; bodyMd: string }[];
  value: string | null;
  onPick?: (id: string) => void;
  disabled?: boolean;
  /** Grey out the options nothing is said about (answered questions). */
  faded?: boolean;
  toneOf: (id: string) => ChoiceTone;
  /** Radio group name: one per question on the screen. */
  name?: string;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" disabled={disabled}>
      <legend className="sr-only">Variantlar</legend>
      {options.map((o, i) => {
        const tone = toneOf(o.id);
        return (
          <label
            key={o.id}
            className={cn(
              "card flex min-h-[52px] items-center gap-3 px-3.5 py-2 text-[15px] transition-colors",
              "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc-ink",
              !disabled && "cursor-pointer hover:border-line2 hover:bg-s2",
              tone === "sel" && "border-acc bg-acc-soft text-ink hover:border-acc hover:bg-acc-soft",
              tone === "ok" && "border-ok bg-ok-soft text-ok",
              tone === "err" && "border-err bg-err-soft text-err",
              !tone && faded && "text-ink3"
            )}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === o.id}
              onChange={() => onPick?.(o.id)}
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
  );
}
