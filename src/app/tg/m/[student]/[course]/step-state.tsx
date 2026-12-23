import { StatusChip } from "@/components/grafit";

export interface MenteeStep {
  id: string;
  kind: "test" | "problem";
  chapterTitle: string;
  pointTitle: string;
  maxPoints: number | null;
  done: boolean;
  status: "graded" | "returned" | null;
  score: number | null;
  isCorrect: boolean | null;
  waiting: boolean;
}

/** Where one step stands, as the mentor needs to know it. */
export function StepState({ s }: { s: MenteeStep }) {
  if (s.kind === "test") {
    if (s.isCorrect === null) return <StatusChip>Javob yo&apos;q</StatusChip>;
    return <StatusChip tone={s.isCorrect ? "ok" : "err"}>{s.isCorrect ? "To'g'ri" : "Noto'g'ri"}</StatusChip>;
  }
  if (s.status === "graded") {
    return (
      <StatusChip tone="ok" dot={false} className="mono">
        {s.score ?? 0} / {s.maxPoints ?? 0}
      </StatusChip>
    );
  }
  if (s.waiting) return <StatusChip tone="acc">Tekshiring</StatusChip>;
  if (s.status === "returned") return <StatusChip tone="warn">Qaytarilgan</StatusChip>;
  return <StatusChip>Yechilmagan</StatusChip>;
}
