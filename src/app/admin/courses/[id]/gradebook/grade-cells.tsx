import Link from "next/link";
import type { getGradebook } from "@/lib/courses/grading";

type Cell = NonNullable<Awaited<ReturnType<typeof getGradebook>>>["rows"][number]["cells"][number];

/** Gradebook cells: score, "?" waiting, "↺" returned, "—" nothing; problem cells open grading. */
export function GradeCells({ cells }: { cells: Cell[] }) {
  return cells.map((c) => {
    const text =
      c.score !== null && c.status !== "submitted"
        ? String(c.score)
        : c.status === "submitted"
          ? "?"
          : c.status === "returned"
            ? "↺"
            : "—";
    const title =
      c.status === "submitted" ? "Baholanmagan" : c.status === "returned" ? "Qaytarilgan" : undefined;
    return (
      <td key={c.stepId} className="px-2 py-2 text-center tabular-nums whitespace-nowrap" title={title}>
        {c.kind === "problem" && c.submissionId ? (
          <Link href={`/admin/submissions/${c.submissionId}`} className={c.status === "submitted" ? "font-semibold text-amber-700 dark:text-amber-300 hover:underline" : "hover:underline"}>
            {text}
          </Link>
        ) : (
          <span className={text === "—" ? "text-muted-foreground" : undefined}>{text}</span>
        )}
        {c.late && <span className="ml-0.5 text-destructive" aria-label="kechikkan">●</span>}
      </td>
    );
  });
}
