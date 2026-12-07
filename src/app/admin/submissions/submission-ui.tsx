"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ErrorText, useAction } from "../courses/course-ui";
import { gradeAction, setDigestAction } from "./_actions";

/** "Yangi yechim" notifications: one per submission, or a daily digest. */
export function DigestToggle({ on }: { on: boolean }) {
  // A failed save rolls the switch back instead of leaving it showing a
  // state the server never stored.
  const [value, setValue] = useState(on);
  const { error, isPending, run } = useAction();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-h-11 items-center gap-2.5 text-[13px] text-ink2 sm:min-h-0">
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-labelledby="digest-label"
          disabled={isPending}
          className="switch focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink disabled:opacity-60"
          onClick={() => {
            const next = !value;
            setValue(next);
            run(
              async () => {
                try {
                  const res = await setDigestAction(next);
                  if ("error" in res) setValue(!next);
                  return res;
                } catch (err) {
                  setValue(!next);
                  throw err;
                }
              },
              null,
              "Saqlandi"
            );
          }}
        />
        <span id="digest-label">Yangi yechimlar haqida kuniga bitta yig&apos;ma xabar</span>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** Ready-made comment snippets (appended to the comment). */
const SNIPPETS = ["Tenglik holatini tekshiring.", "Asoslash yetarli emas.", "A'lo!"];

/** Score + comment; "Baholash" / "Qaytarish", then on to the next waiting one. */
export function GradeForm({
  submissionId,
  maxPoints,
  initial,
  nextHref,
  className,
}: {
  submissionId: string;
  maxPoints: number;
  initial: { score: number | null; comment: string | null };
  nextHref: string | null;
  className?: string;
}) {
  const router = useRouter();
  const [score, setScore] = useState(initial.score === null ? "" : String(initial.score));
  const [comment, setComment] = useState(initial.comment ?? "");
  const { error, isPending, run } = useAction();
  const submit = (action: "grade" | "return") =>
    run(
      () => gradeAction(submissionId, { action, score, comment }),
      () => (nextHref ? router.push(nextHref) : router.refresh()),
      action === "grade" ? "Baholandi" : "Qaytarildi"
    );
  // One-tap score buttons when the scale is small enough to fit.
  const quick = maxPoints > 0 && maxPoints <= 12 ? Array.from({ length: maxPoints + 1 }, (_, i) => i) : [];

  // Keyboard: digits pick a score, J opens the next one — only outside fields.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isPending) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select, [contenteditable='true']") || t.isContentEditable)) return;
      if (/^[0-9]$/.test(e.key) && Number(e.key) <= maxPoints) {
        setScore(e.key);
      } else if ((e.key === "j" || e.key === "J") && nextHref) {
        router.push(nextHref);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [maxPoints, nextHref, router, isPending]);

  return (
    <form
      aria-label="Baholash"
      className={cn("flex flex-col gap-3", className)}
      onSubmit={(e) => {
        e.preventDefault();
        submit("grade");
      }}
    >
      <fieldset disabled={isPending} className="flex min-w-0 flex-col gap-3">
        <label htmlFor="g-score" className="text-[12.5px] font-medium text-ink2 max-sm:sr-only">
          Ball <span className="font-normal text-ink3">· maks. {maxPoints}</span>
        </label>
        <div className="-mt-1 flex items-center gap-2 max-sm:mt-0">
          <Input
            id="g-score"
            type="number"
            inputMode="decimal"
            min={0}
            max={maxPoints}
            step="any"
            required
            placeholder="—"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            className="disp h-11 w-[72px] shrink-0 text-center text-[20px] tnum sm:h-10 sm:w-20 sm:text-[20px]"
          />
          <span className="disp shrink-0 text-[18px] text-ink3">/ {maxPoints}</span>
          {quick.length > 0 && (
            // Phones: one scrollable row next to the input.
            <QuickScores
              values={quick}
              score={score}
              onPick={setScore}
              className="-my-1 min-w-0 flex-1 overflow-x-auto py-1 pl-1 [scrollbar-width:none] sm:hidden"
            />
          )}
        </div>
        {quick.length > 0 && (
          <QuickScores values={quick} score={score} onPick={setScore} className="grid grid-cols-6 max-sm:hidden" />
        )}

        <label htmlFor="g-comment" className="lbl">
          <span className="max-sm:sr-only">Izoh o&apos;quvchiga</span>
          <Textarea
            id="g-comment"
            rows={3}
            maxLength={2000}
            placeholder="Izoh o'quvchiga…"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className="max-h-28 max-sm:min-h-11 sm:max-h-60"
          />
        </label>
        <div className="flex flex-wrap gap-1.5 max-sm:hidden">
          {SNIPPETS.map((t) => (
            <button
              key={t}
              type="button"
              className="chip o cursor-pointer hover:border-ink3 hover:text-ink focus-visible:outline-2 focus-visible:outline-acc-ink"
              onClick={() => setComment((c) => (c.trim() ? `${c.trimEnd()} ${t}` : t))}
            >
              + {t}
            </button>
          ))}
        </div>
        <ErrorText error={error} />
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:h-10"
            onClick={() => submit("return")}
            title="O'quvchi qayta yuborsin"
          >
            <Undo2 data-icon="inline-start" />
            Qaytarish
          </Button>
          <Button type="submit" className="h-11 flex-1 sm:h-10">
            {isPending ? "Saqlanmoqda…" : nextHref ? "Baholash va keyingisi" : "Baholash"}
            <span className="kbd border-transparent bg-primary-foreground/15 text-primary-foreground max-sm:hidden" aria-hidden>
              ↵
            </span>
          </Button>
        </div>
        <p className="mono text-[11.5px] text-ink3 max-sm:hidden">
          0–9 ball · ↵ saqlash{nextHref ? " · J keyingisi" : ""}
        </p>
      </fieldset>
    </form>
  );
}

function QuickScores({
  values,
  score,
  onPick,
  className,
}: {
  values: number[];
  score: string;
  onPick: (v: string) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Tez ball tanlash" className={cn("flex gap-1.5", className)}>
      {values.map((v) => {
        const on = score !== "" && Number(score) === v;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(String(v))}
            className={cn(
              "mono h-11 min-w-11 shrink-0 rounded-[8px] border text-[14px] font-medium transition-[background,box-shadow,border-color] duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink sm:h-10 sm:min-w-0",
              on
                ? "border-transparent bg-acc text-primary-foreground shadow-[0_0_0_3px_var(--g-acc-soft)]"
                : "border-line2 bg-s2 text-ink hover:border-ink3 hover:bg-s3"
            )}
          >
            {v}
          </button>
        );
      })}
    </div>
  );
}
