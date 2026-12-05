/**
 * Human-facing sequential codes (`T000042`, `P0000001`, …): a letter
 * prefix plus a zero-padded sequence number. Codes are assigned at create
 * time and never reused. Each taxonomy declares its family once.
 */
export interface CodeFamily {
  /** Matches a well-formed code of this family. */
  regex: RegExp;
  format(seq: number): string;
  /** Numeric part of a code; NaN when the input isn't of this family. */
  parse(code: string): number;
  /**
   * Next code after the highest in `existingCodes`. The DB has a UNIQUE
   * constraint on `code`, so racing creates fail cleanly, never collide.
   */
  next(existingCodes: string[]): string;
}

export function makeCodeFamily(opts: { prefix: string; pad: number }): CodeFamily {
  const { prefix, pad } = opts;
  const regex = new RegExp(`^${prefix}\\d{${pad},}$`);
  const format = (seq: number) => `${prefix}${String(seq).padStart(pad, "0")}`;
  const parse = (code: string) =>
    regex.test(code) ? Number.parseInt(code.slice(prefix.length), 10) : Number.NaN;
  return {
    regex,
    format,
    parse,
    next(existingCodes) {
      let max = 0;
      for (const code of existingCodes) {
        const n = parse(code);
        if (Number.isFinite(n) && n > max) max = n;
      }
      return format(max + 1);
    },
  };
}
