"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ErrorText, useAction } from "../courses/course-ui";
import { gradeAction, setDigestAction } from "./_actions";

/** "Yangi yechim" notifications: one per submission, or a daily digest. */
export function DigestToggle({ on }: { on: boolean }) {
  const { error, isPending, run } = useAction();
  // Controlled, so a failed save rolls the box back instead of leaving
  // it showing a state the server never stored.
  const [checked, setChecked] = useState(on);
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={isPending}
        onChange={(e) => {
          const next = e.target.checked;
          setChecked(next);
          run(
            async () => {
              try {
                const res = await setDigestAction(next);
                if ("error" in res) setChecked(!next);
                return res;
              } catch (err) {
                setChecked(!next);
                throw err;
              }
            },
            null,
            "Saqlandi"
          );
        }}
      />
      Yangi yechimlar haqida kuniga bitta yig&apos;ma xabar
      <ErrorText error={error} />
    </label>
  );
}

/** Score + comment; "Baholash" / "Qaytarish", then on to the next waiting one. */
export function GradeForm({
  submissionId,
  maxPoints,
  initial,
  nextHref,
}: {
  submissionId: string;
  maxPoints: number;
  initial: { score: number | null; comment: string | null };
  nextHref: string | null;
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

  return (
    <form
      className="space-y-3 rounded-xl ring-1 ring-foreground/10 bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit("grade");
      }}
    >
      <fieldset disabled={isPending} className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="g-score">Ball (0–{maxPoints})</Label>
          <Input
            id="g-score"
            type="number"
            inputMode="decimal"
            min={0}
            max={maxPoints}
            step="any"
            required
            value={score}
            onChange={(e) => setScore(e.target.value)}
            className="w-32"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="g-comment">Izoh</Label>
          <Textarea id="g-comment" rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
        </div>
        <ErrorText error={error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Baholash</Button>
          <Button type="button" variant="outline" onClick={() => submit("return")}>
            Qaytarish (qayta yuborsin)
          </Button>
          {nextHref && (
            <Button type="button" variant="ghost" onClick={() => router.push(nextHref)}>
              Keyingisi →
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
