import { StatusChip } from "@/components/grafit";
import { examPhase } from "@/lib/exams/rules";

/** Draft / archived, or where a published exam stands in time. */
export function ExamStatus({
  e,
}: {
  e: { status: "draft" | "published" | "archived"; startsAt: Date | string | null; endsAt: Date | string | null };
}) {
  if (e.status === "draft") return <StatusChip tone="neutral">Qoralama</StatusChip>;
  if (e.status === "archived") return <StatusChip tone="neutral">Arxiv</StatusChip>;
  const phase = examPhase(e);
  if (phase === "soon") return <StatusChip tone="info">Kutilmoqda</StatusChip>;
  return phase === "open" ? <StatusChip tone="ok">Ochiq</StatusChip> : <StatusChip tone="neutral">Yakunlangan</StatusChip>;
}
