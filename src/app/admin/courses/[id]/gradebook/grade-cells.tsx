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
 * Gradebook cells: score chip, "yechdim" marked solved (the mentor hasn't
 * checked it), "qaytarilgan" returned, "kechikkan" past due and not done,
 * "—" nothing.
 */
export function GradeCells({ cells, maxPoints }: { cells: Cell[]; maxPoints?: (number | null)[] }) {
  return cells.map((c, i) => {
    const max = maxPoints?.[i] ?? null;
    const graded = c.score !== null;
    const title =
      c.status === "returned" && !c.done
        ? "Ustoz qaytargan"
        : !graded && c.done
          ? "Yechildi, ustoz hali tekshirmagan"
          : c.late
            ? "Kechikkan"
            : undefined;

    let body: React.ReactNode;
    let cls = "chip";
    if (graded) {
      cls = cn("chip mono tnum", scoreTone(c.score!, max));
      body = max !== null ? `${c.score}/${max}` : String(c.score);
    } else if (c.done) {
      cls = "chip a";
      body = "yechdim";
    } else if (c.status === "returned") {
      cls = "chip w";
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
          <span className="text-ink3" aria-label="Bajarilmagan">
            —
          </span>
        ) : (
          <span className="inline-flex items-center gap-1">
            <span className={cls}>{body}</span>
            {/* Late but scored or returned: keep the late flag visible next to it. */}
            {c.late && (graded || c.status === "returned") && (
              <span className="dot text-err" role="img" aria-label="kechikkan" title="Kechikkan" />
            )}
          </span>
        )}
      </td>
    );
  });
}
