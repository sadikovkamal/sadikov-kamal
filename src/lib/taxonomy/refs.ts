import { z } from "zod";

/**
 * Taxonomy references in imports (import v3): a row may be named by its
 * stable code (`T000042`, `S000001`, `A000010`) or by the teacher's own
 * `slug` (`N1.5`, `M3781`). Lookup order is fixed: code first, then slug.
 * Slugs compare case-insensitively.
 *
 * Pure module (no I/O) — callers load the owner's rows and build an index.
 */

/** Allowed slug shape: letters, digits, dot, dash, underscore; ≤ 64 chars. */
export const SLUG_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

/** What an import may write where a code is expected (codes fit too). */
export const REF_REGEX = SLUG_REGEX;

export const SLUG_HINT =
  "slug faqat harf, raqam, nuqta, chiziqcha va pastki chiziqdan iborat bo'ladi (ko'pi bilan 64 belgi)";

/** Trim; empty → null. Does not validate the shape (see {@link SLUG_REGEX}). */
export function normalizeSlug(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  return s === "" ? null : s;
}

export interface RefRow {
  id: string;
  code: string;
  slug: string | null;
}

export interface RefIndex {
  byCode: Map<string, string>;
  /** lower(slug) → id */
  bySlug: Map<string, string>;
}

export function buildRefIndex(rows: Iterable<RefRow>): RefIndex {
  const byCode = new Map<string, string>();
  const bySlug = new Map<string, string>();
  for (const r of rows) {
    byCode.set(r.code, r.id);
    if (r.slug) bySlug.set(r.slug.toLowerCase(), r.id);
  }
  return { byCode, bySlug };
}

/** Resolve a code or slug to an id: code first, then slug. */
export function resolveRef(index: RefIndex, ref: string): string | undefined {
  const r = ref.trim();
  if (!r) return undefined;
  return index.byCode.get(r) ?? index.byCode.get(r.toUpperCase()) ?? index.bySlug.get(r.toLowerCase());
}

/** Split a cell like "T000001, N1.5; A000002" into references. */
export function splitRefs(cell: string | null | undefined): string[] {
  return (cell ?? "")
    .split(/[,;\s]+/)
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * Form value → stored slug: blank means "no slug" (null); anything else
 * must match {@link SLUG_REGEX}. Returns an error message instead when it
 * doesn't.
 */
export function parseSlugInput(raw: unknown): { slug: string | null } | { error: string } {
  if (raw == null) return { slug: null };
  if (typeof raw !== "string") return { error: SLUG_HINT };
  const s = normalizeSlug(raw);
  if (s === null) return { slug: null };
  return SLUG_REGEX.test(s) ? { slug: s } : { error: SLUG_HINT };
}

/** True when a DB error is the per-owner slug unique index. */
export function isSlugConflict(e: unknown): boolean {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let i = 0; cur && i < 4; i++) {
    const o = cur as { message?: unknown; constraint_name?: unknown; cause?: unknown };
    parts.push(String(o.message ?? ""), String(o.constraint_name ?? ""));
    cur = o.cause;
  }
  return parts.some((p) => /_owner_slug_idx/.test(p));
}

/**
 * Zod field for the admin dialogs: undefined = leave the stored slug
 * alone, blank = clear it, else it must match {@link SLUG_REGEX}.
 */
export const slugFormSchema = z
  .string()
  .nullish()
  .transform((v, ctx) => {
    if (v === undefined) return undefined;
    const r = parseSlugInput(v);
    if ("error" in r) {
      ctx.addIssue({ code: "custom", message: r.error });
      return z.NEVER;
    }
    return r.slug;
  });
