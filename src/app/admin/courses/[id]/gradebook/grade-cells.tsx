import Link from "next/link";
import type { getGradebook } from "@/lib/courses/grading";
import { cn } from "@/lib/utils";

type Cell = NonNullable<Awaited<ReturnType<typeof getGradebook>>>["rows"][number]["cells"][number];

/** Score chip tone: ≥ 80% ok, < 50% err, else neutral. */
function scoreTone(score: number, max: number | null | undefined) {
  if (!max) return "";
  const r = score / max;
  return r >= 0.8 ? "ok" : r < 0.5 ? "e" : "";
}

/**
 * Gradebook cells: score chip, "kutmoqda" waiting, "qaytarilgan" returned,
 * "kechikkan" late with nothing handed in, "—" nothing; problem cells open grading.
 */
export function GradeCells({ cells, maxPoints }: { cells: Cell[]; maxPoints?: (number | null)[] }) {
  return cells.map((c, i) => {
    const max = maxPoints?.[i] ?? null;
    const graded = c.score !== null && c.status !== "submitted";
    const title =
      c.status === "submitted"
        ? "Baholanmagan"
        : c.status === "returned"
          ? "Qaytarilgan"
          : c.late
            ? "Kechikkan"
            : undefined;

    let body: React.ReactNode;
    let cls = "chip";
    if (graded) {
      cls = cn("chip mono tnum", scoreTone(c.score!, max));
      body = max !== null ? `${c.score}/${max}` : String(c.score);
    } else if (c.status === "submitted") {
      cls = "chip w";
      body = (
        <>
          <span className="dot" aria-hidden />
          kutmoqda
        </>
      );
    } else if (c.status === "returned") {
      cls = "chip i";
      body = (
        <>
          <span className="dot" aria-hidden />
          qaytarilgan
        </>
      );
    } else if (c.late) {
      cls = "chip e";
      body = (
        <>
          <span className="dot" aria-hidden />
          kechikkan
        </>
      );
    } else {
      body = null;
    }

    return (
      <td key={c.stepId} className="text-center whitespace-nowrap" title={title}>
        {body === null ? (
          <span className="text-ink3" aria-label="Topshirilmagan">
            —
          </span>
        ) : (
          <span className="inline-flex items-center gap-1">
            {c.kind === "problem" && c.submissionId ? (
              <Link
                href={`/admin/submissions/${c.submissionId}`}
                className={cn(cls, "no-underline! transition-[filter] hover:brightness-125 focus-visible:outline-2 focus-visible:outline-acc-ink")}
              >
                {body}
              </Link>
            ) : (
              <span className={cls}>{body}</span>
            )}
            {/* Late but handed in / graded: keep the late flag visible next to the score. */}
            {c.late && (graded || c.status === "submitted" || c.status === "returned") && (
              <span className="dot text-err" role="img" aria-label="kechikkan" title="Kechikkan" />
            )}
          </span>
        )}
      </td>
    );
  });
}
