import { z } from "zod";
import { IMAGE_MAX_BYTES } from "@/lib/storage/image-upload";
import { REF_REGEX } from "@/lib/taxonomy/refs";

/**
 * Frontmatter schema for the bulk-import format (v3, backward compatible
 * with v2 — see docs/format-spec.md).
 *
 *   ---
 *   external_id: M3781-b1-01     # optional, unique per teacher → upsert
 *   level: 3                     # optional, 0–5
 *   source: S000001              # code or slug (e.g. M3781)
 *   age_categories: [A000010, A000011]
 *   topics: [T000042, N1.5]
 *   ---
 *
 *   # Shart
 *   ...
 *
 * Taxonomy values are looked up in the owner's rows: code first, then
 * slug. The importer never auto-creates taxonomy rows — an unknown value
 * is an error on that problem.
 */

/** YAML reads `2019` or `1.5` as numbers; references are always text. */
const text = z.union([z.string(), z.number()]).transform((v) => String(v).trim());

const ref = (what: string) =>
  text.pipe(
    z
      .string()
      .regex(REF_REGEX, `${what}: kod (masalan S000001) yoki slug (harf, raqam, . - _) bo'lishi kerak`)
  );

/** Outside-bank id: 1–64 visible characters (CHECK in migration 0034). */
export const externalIdSchema = text.pipe(
  z
    .string()
    .min(1, "external_id bo'sh")
    .max(64, "external_id ko'pi bilan 64 belgi")
    .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "external_id ichida boshqaruv belgilari bo'lmasin")
);

/** Difficulty level 0–5; YAML/XLSX may give it as a string. */
export const levelSchema = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === "string" ? Number(v.trim()) : v))
  .pipe(
    z
      .number({ error: "level 0 dan 5 gacha butun son bo'lishi kerak" })
      .int("level 0 dan 5 gacha butun son bo'lishi kerak")
      .min(0, "level 0 dan 5 gacha butun son bo'lishi kerak")
      .max(5, "level 0 dan 5 gacha butun son bo'lishi kerak")
  );

/** Language of `# Asl matn` / `asl_til`: "ru", "en", "uz-Cyrl"… (CHECK in migration 0036). */
export const LANG_REGEX = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
export const langSchema = text.pipe(
  z.string().regex(LANG_REGEX, "til kodi noto'g'ri (masalan ru, en, uz-Cyrl)")
);

export const problemFrontmatterSchema = z.object({
  external_id: externalIdSchema.nullish(),
  level: levelSchema.nullish(),
  original_lang: langSchema.nullish(),
  source: ref("source"),
  age_categories: z
    .array(ref("age_categories"))
    .min(1, "at least one age category required"),
  topics: z.array(ref("topics")).min(1, "at least one topic required"),
});

export type ProblemFrontmatter = z.infer<typeof problemFrontmatterSchema>;

/** Bundle-wide caps. Pulled here so parse.ts and the UI share the numbers. */
export const BUNDLE_LIMITS = {
  // Workers isolates have 128 MB: the ZIP plus everything it unpacks to
  // must fit, so both caps stay well under that.
  maxBytes: 25 * 1024 * 1024,
  maxUncompressedBytes: 32 * 1024 * 1024,
  /** Per image — same as the editor's single-upload cap (IMAGE_MAX_BYTES). */
  maxImageBytes: IMAGE_MAX_BYTES,
  maxEntries: 2000,
  maxProblems: 500,
  /** Distinct images per problem, across all its sections (v3; v2 allowed 1). */
  maxImagesPerProblem: 10,
} as const;
