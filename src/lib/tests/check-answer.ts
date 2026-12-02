/**
 * Auto-grading for test questions (roadmap Phase 3.1.2). Pure — no I/O —
 * so the same function runs on the server, in the teacher's "Sinab
 * ko'rish" preview, and in smoke tests.
 */

export type MatchMode = "text" | "number";

export type QuestionForCheck =
  | { kind: "closed"; options: ReadonlyArray<{ id: string; isCorrect: boolean }> }
  | {
      kind: "open";
      answers: ReadonlyArray<{
        text: string;
        matchMode: MatchMode;
        /** Absolute tolerance for number mode; null = exact (float-safe). */
        tolerance: number | null;
      }>;
    };

export type StudentAnswer = { optionId?: string | null; text?: string | null };

export function checkAnswer(q: QuestionForCheck, a: StudentAnswer): boolean {
  if (q.kind === "closed") {
    if (!a.optionId) return false;
    return q.options.some((o) => o.id === a.optionId && o.isCorrect);
  }
  const raw = a.text ?? "";
  if (normalizeText(raw) === "") return false;
  return q.answers.some((ans) =>
    ans.matchMode === "number"
      ? numbersMatch(raw, ans.text, ans.tolerance)
      : normalizeText(raw) === normalizeText(ans.text)
  );
}

/** Trim, collapse inner whitespace, case-insensitive, Unicode-normalised. */
export function normalizeText(s: string): string {
  return s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Parse "0.5", "0,5", "-3", "1/2", "−1/4", "1 000". Returns null for
 * anything else (so "abc" never equals a number).
 */
export function parseNumber(input: string): number | null {
  const s = input
    .normalize("NFKC")
    .replace(/[−–]/g, "-") // unicode minus / en dash
    .replace(/\s+/g, "")
    .replace(",", ".");
  if (s === "") return null;
  const frac = /^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/.exec(s);
  if (frac) {
    const den = Number(frac[2]);
    return den === 0 ? null : Number(frac[1]) / den;
  }
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : null;
}

function numbersMatch(given: string, expected: string, tolerance: number | null) {
  const g = parseNumber(given);
  const e = parseNumber(expected);
  if (g === null || e === null) return false;
  const eps = tolerance ?? 1e-9 * Math.max(1, Math.abs(e));
  return Math.abs(g - e) <= eps;
}
