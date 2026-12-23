"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Check, CircleAlert, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { useTgPost } from "../../tg-load";
import { invalidateProgress } from "./test-panel";

export interface ProblemCheck {
  done: boolean;
  status: "graded" | "returned" | null;
  score: number | null;
  comment: string | null;
  mentorName: string | null;
}

/**
 * A problem is solved on paper: the student only marks it "Yechdim", the
 * mentor looks at the notebook and gives the points. Nothing is uploaded
 * and no answer is shown here.
 */
export function ProblemPanel({
  stepId,
  courseId,
  maxPoints,
  check,
  onDone,
}: {
  stepId: string;
  courseId: string;
  maxPoints: number | null;
  check: ProblemCheck;
  onDone: () => void;
}) {
  const post = useTgPost();
  const { haptic } = useTelegram();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // MainButton's handler can fire twice before `busy` re-renders: guard synchronously.
  const inFlight = useRef(false);

  async function mark(done: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const res = await post(`/api/tg/student/steps/${stepId}/done`, { done });
    inFlight.current = false;
    setBusy(false);
    if (!res.ok) {
      haptic("error");
      setError(res.error);
    } else {
      haptic(done ? "success" : "tap");
      invalidateProgress();
    }
    if (res.ok || res.status === 409) onDone();
  }

  const graded = check.status === "graded";
  const returned = check.status === "returned" && !check.done;
  return (
    <section className="rise d2 flex flex-col gap-3" aria-label="Masala holati">
      {(graded || returned || check.done) && (
        <div
          role="status"
          className={cn(
            "flex flex-col gap-1.5 rounded-[10px] px-3.5 py-3 text-[13.5px]",
            returned ? "bg-err-soft text-err" : "bg-ok-soft text-ok"
          )}
        >
          <p className="flex items-center gap-2.5 font-medium">
            {returned ? (
              <RotateCcw className="size-4 shrink-0" aria-hidden />
            ) : (
              <Check className="size-4 shrink-0" aria-hidden />
            )}
            <span className="flex-1">
              {graded ? "Ustoz tekshirdi" : returned ? "Qayta ishlang" : "Yechildi"}
            </span>
            {graded && (
              <span className="mono">
                {check.score ?? 0}
                {maxPoints !== null ? ` / ${maxPoints}` : ""} ball
              </span>
            )}
          </p>
          {check.comment && (graded || returned) && (
            <p className="whitespace-pre-line text-ink">Ustoz: {check.comment}</p>
          )}
        </div>
      )}

      {!graded && (
        <p className="muted text-[13px]">
          {check.mentorName ? (
            <>
              Masalani daftaringizda yeching. Yechimni{" "}
              <span className="font-medium text-ink">{check.mentorName}</span> ko&apos;rib tekshiradi —
              rasm yuborish shart emas.
            </>
          ) : (
            <>
              Masalani daftaringizda yeching. Tekshirib borishi uchun{" "}
              <Link href={`/tg/c/${courseId}`} className="acc">
                ustozingizni belgilang
              </Link>
              .
            </>
          )}
        </p>
      )}

      {error && (
        <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {!check.done && <PrimaryAction label="Yechdim" onClick={() => void mark(true)} busy={busy} />}
      {check.done && !graded && (
        <button type="button" className="btn g self-start max-sm:h-11" disabled={busy} onClick={() => void mark(false)}>
          Belgini olib tashlash
        </button>
      )}
    </section>
  );
}
