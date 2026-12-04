import Link from "next/link";
import type { getGradebook } from "@/lib/courses/grading";
import { cn } from "@/lib/utils";

type Cell = NonNullable<Awaited<ReturnType<typeof getGradebook>>>["rows"][number]["cells"][number];

/**
 * Gradebook cells as pills: score / max (green full, blue partial, red
 * zero), "kutmoqda" waiting, "qaytarilgan" returned, "kechikkan" overdue
 * with nothing sent, "—" nothing. Problem cells open the grading screen.
 */
export function GradeCells({ cells, maxes }: { cells: Cell[]; maxes: number[] }) {
  return cells.map((c, i) => {
    const max = maxes[i] ?? 0;
    let text: string;
    let tone: string;
    if (c.status === "submitted") {
      text = "kutmoqda";
      tone = "bg-gold-soft text-gold-strong";
    } else if (c.status === "returned") {
      text = "qaytarilgan";
      tone = "bg-muted text-muted-foreground";
    } else if (c.score !== null) {
      text = `${c.score}/${max}`;
      tone =
        max > 0 && c.score >= max
          ? "bg-success-soft text-success"
          : c.score === 0
            ? "bg-destructive/10 text-destructive"
            : "bg-primary/10 text-primary";
    } else if (c.late) {
      text = "kechikkan";
      tone = "bg-destructive/10 text-destructive";
    } else {
      text = "—";
      tone = "text-muted-foreground";
    }
    const late = c.late && text !== "kechikkan";
    const pill = (
      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs", tone)}>
        {c.status === "submitted" && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
        {text}
        {late && (
          <span className="text-destructive" aria-label="kechikkan" title="Kech topshirilgan">
            ●
          </span>
        )}
      </span>
    );
    return (
      <td key={c.stepId} className="px-2 py-2.5 text-center tabular-nums whitespace-nowrap">
        {c.kind === "problem" && c.submissionId ? (
          <Link href={`/admin/submissions/${c.submissionId}`} className="hover:opacity-80" title="Baholash ekranini ochish">
            {pill}
          </Link>
        ) : (
          pill
        )}
      </td>
    );
  });
}
