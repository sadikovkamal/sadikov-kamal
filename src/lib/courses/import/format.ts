/**
 * Course ZIP format: ids, limits, frontmatter schemas and the block
 * markup shared by the parser (parse-chapter.ts) and the writer
 * (serialize.ts). Pure module. The format is described for authors in
 * docs/course-format.md — keep the two in step.
 */
import { z } from "zod";
import { SLUG_REGEX } from "@/lib/taxonomy/refs";

export const COURSE_LIMITS = {
  /** Chapter files per ZIP. */
  maxChapters: 200,
  maxStepsPerChapter: 80,
  /** Distinct images per file. */
  maxImagesPerFile: 20,
} as const;

/** Points of a step whose file line gives no `ball` (as in the panel). */
export const DEFAULT_BALL = { problem: 5, test: 1 } as const;

const NUM = "[1-9]\\d{0,4}";
/** `K0` holds exported courses that belong to no program. */
const PROGRAM = `K(?:0|${NUM})`;
export const PROGRAM_ID = new RegExp(`^${PROGRAM}$`);
export const COURSE_ID = new RegExp(`^${PROGRAM}\\.${NUM}$`);
export const CHAPTER_ID = new RegExp(`^${PROGRAM}\\.${NUM}\\.${NUM}$`);
export const STEP_ID = /^[A-Za-z0-9-]{1,20}$/;

/** `K1.2.3` → `K1.2`, `K1.2` → `K1`. */
export const parentId = (id: string) => id.slice(0, id.lastIndexOf("."));
export const stageExtId = (chapterId: string, n: number) => `${chapterId}-${n}`;
export const pointExtId = (stageId: string, n: number) => `${stageId}.${n}`;
export const stepExtId = (chapterId: string, stepId: string) => `${chapterId}-${stepId}`;

/** K1.2 before K1.10. */
export function compareIds(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

// ---- frontmatter (every YAML value arrives as a string) -----------------------

const title = z
  .string("majburiy maydon")
  .trim()
  .min(1, "bo'sh bo'lmasin")
  .max(200, "ko'pi bilan 200 belgi");
const prose = z
  .string("matn bo'lishi kerak")
  .trim()
  .max(1000, "ko'pi bilan 1000 belgi")
  .nullish()
  .transform((s) => s || null);
const order = z
  .string("majburiy maydon")
  .regex(/^[1-9]\d{0,4}$/, "1 dan boshlanadigan butun son bo'lishi kerak")
  .transform(Number);
const idOf = (re: RegExp, sample: string) =>
  z.string("majburiy maydon").regex(re, `${sample} ko'rinishida bo'lishi kerak`);
const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item, "ro'yxat bo'lishi kerak, masalan [a, b]")
    .max(50, "ko'pi bilan 50 ta")
    .nullish()
    .transform((v) => [...new Set((v ?? []) as z.output<T>[])]);

export const programSchema = z.strictObject({
  id: idOf(PROGRAM_ID, "K1"),
  order,
  title,
  grade: prose,
  requires: prose,
  outcome: prose,
});
export type ProgramData = z.output<typeof programSchema>;

export const courseSchema = z.strictObject({
  id: idOf(COURSE_ID, "K1.2"),
  program: idOf(PROGRAM_ID, "K1")
    .nullish()
    .transform((v) => v ?? null),
  order,
  title,
  outcome: prose,
  requires: list(idOf(COURSE_ID, "K1.1")),
});
export type CourseData = z.output<typeof courseSchema>;

export const LEVEL = z
  .string()
  .regex(/^[0-5]$/, "0 dan 5 gacha butun son bo'lishi kerak")
  .transform(Number);

export const chapterSchema = z.strictObject({
  id: idOf(CHAPTER_ID, "K1.2.1"),
  order,
  title,
  outcome: prose,
  optional: z
    .enum(["true", "false"], "true yoki false bo'lishi kerak")
    .nullish()
    .transform((v) => v === "true"),
  topics: list(z.string("mavzu kodi yoki slug'i bo'lishi kerak").regex(SLUG_REGEX, "mavzu kodi yoki slug'i bo'lishi kerak")),
  level: LEVEL.nullish().transform((v) => v ?? null),
});
export type ChapterData = z.output<typeof chapterSchema>;

// ---- block markup -------------------------------------------------------------

export const OPTION = /^\s{0,3}\[([ xX])\](?:\s+|$)/;
export const ANSWER = /^\s{0,3}Javob:/;
export const EXPLANATION = /^\s{0,3}Izoh:/;

/** Line starts that mean something inside a block, by the part they end. */
const SPECIAL = {
  text: ":::",
  test: ":::|\\[[ xX]\\]|Javob:|Izoh:",
} as const;
export type EscapeScope = keyof typeof SPECIAL;

/**
 * A content line that itself starts with a marker is written with a
 * backslash in front (`\:::`, `\Javob:`) and loses one when read back.
 */
export function escapeLines(md: string, scope: EscapeScope): string {
  return md.replace(new RegExp(`^(\\s*)(\\\\*(?:${SPECIAL[scope]}))`, "gm"), "$1\\$2");
}
export function unescapeLine(line: string, scope: EscapeScope): string {
  return line.replace(new RegExp(`^(\\s*)\\\\(\\\\*(?:${SPECIAL[scope]}))`), "$1$2");
}

/** Blank lines around a text carry no meaning; comparisons ignore them. */
export function normText(md: string | null | undefined): string {
  return (md ?? "").replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
}

/** `images/<file>` references of a text. */
export function imageRefs(md: string | null | undefined): string[] {
  return [...(md ?? "").matchAll(/!\[[^\]]*\]\(images\/([^)]+)\)/g)].map((m) => m[1]!);
}

/** Storage keys (`r2:<key>`) a stored text references. */
export function r2Keys(md: string | null | undefined): string[] {
  return [...(md ?? "").matchAll(/\]\(\s*r2:([^)\s]+)/g)].map((m) => m[1]!);
}
