/**
 * Pure helpers of the temporary export (see ./config.ts): no DB, no R2,
 * no `server-only` — the admin page uses the CSV builders in the browser
 * to assemble the all-in-one ZIP.
 *
 * Everything here writes the import v3 format (docs/format-spec.md)
 * backwards: a file built here must parse with src/lib/import/parse.ts
 * into exactly the stored texts.
 */

/** Slug a taxonomy node is exported under: its own, else `old-<code>`. */
export function nodeSlug(node: { slug: string | null; code: string }): string {
  return node.slug ?? `old-${node.code}`;
}

/** external_id a problem / test is exported under: its own, else `OLD-<code>`. */
export function exportExternalId(row: { externalId: string | null; code: string }): string {
  return row.externalId ?? `OLD-${row.code}`;
}

/** File-name-safe form (`images/` names allow letters, digits, `-`, `_`, `.`). */
export function safeStem(s: string): string {
  const out = s.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "_");
  return out || "_";
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Markdown images pointing at our storage: `![alt](r2:KEY)` and, for rows
 * written before refs became portable, `![alt](<R2_PUBLIC_URL>/KEY)`.
 * Anything else (outside URLs, titles) is left alone.
 */
function storageImageRe(baseUrl: string): RegExp {
  const base = baseUrl.replace(/\/+$/, "");
  const abs = base ? `|${escapeRegExp(base)}/([^)\\s]+)` : "";
  return new RegExp(`!\\[([^\\]]*)\\]\\(\\s*(?:r2:([^)\\s]+)${abs})\\s*\\)`, "g");
}

/** Storage keys of the images in `md`, in order of first appearance. */
export function imageKeysIn(md: string | null | undefined, baseUrl: string): string[] {
  if (!md) return [];
  const keys: string[] = [];
  for (const m of md.matchAll(storageImageRe(baseUrl))) {
    const key = m[2] ?? m[3];
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** Rewrite storage image refs to `images/<name>`; keys without a name stay as they are. */
export function rewriteImageRefs(
  md: string,
  baseUrl: string,
  nameByKey: ReadonlyMap<string, string>
): string {
  return md.replace(storageImageRe(baseUrl), (whole, alt: string, k1?: string, k2?: string) => {
    const name = nameByKey.get((k1 ?? k2)!);
    return name ? `![${alt}](images/${name})` : whole;
  });
}

/**
 * A storage ref left in exported text (`](r2:…`): the importer can't
 * resolve it and the image would be lost, so the export must never write
 * one. Checked on every `.md` before it goes into a ZIP.
 */
const STORAGE_REF_RE = /\]\(\s*r2:/;

export function hasStorageRef(text: string): boolean {
  return STORAGE_REF_RE.test(text);
}

/** Thrown when exported text still points at storage; stops the export. */
export class ExportIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportIntegrityError";
  }
}

/** Throws if `text` (the file `file`) still holds a `](r2:` reference. */
export function assertNoStorageRefs(file: string, text: string): void {
  const m = /.*\]\(\s*r2:[^)\n]*\)?.*/.exec(text);
  if (m) {
    throw new ExportIntegrityError(`${file}: rasm havolasi "r2:" bo'lib qoldi (${m[0].trim().slice(0, 120)}) — eksport to'xtatildi`);
  }
}

/** YAML scalar: JSON strings are valid YAML double-quoted scalars. */
const q = (s: string) => JSON.stringify(s);

export interface ProblemDocInput {
  externalId: string;
  level: number | null;
  sourceSlug: string | null;
  ageSlugs: string[];
  topicSlugs: string[];
  methodSlugs: string[];
  originalLang: string | null;
  platformCode: string;
  createdAt: Date;
  body: string;
  answer: string | null;
  solutions: string[];
  original: string | null;
}

const blank = (s: string | null | undefined) => !s || s.trim() === "";

/**
 * One `problems/<external_id>.md` document. Empty sections are left out;
 * extra frontmatter fields (`methods`, `platform_code`, `created_at`) are
 * dropped by the importer's schema (zod strips unknown keys).
 */
export function problemMarkdown(p: ProblemDocInput): string {
  const fm: string[] = ["---", `external_id: ${q(p.externalId)}`];
  if (p.level !== null && p.level !== undefined) fm.push(`level: ${p.level}`);
  if (p.sourceSlug) fm.push(`source: ${q(p.sourceSlug)}`);
  fm.push(`age_categories: [${p.ageSlugs.map(q).join(", ")}]`);
  fm.push(`topics: [${p.topicSlugs.map(q).join(", ")}]`);
  if (p.methodSlugs.length) fm.push(`methods: [${p.methodSlugs.map(q).join(", ")}]`);
  if (p.originalLang && !blank(p.original)) fm.push(`original_lang: ${q(p.originalLang)}`);
  fm.push(`platform_code: ${q(p.platformCode)}`);
  fm.push(`created_at: ${q(p.createdAt.toISOString().slice(0, 19) + "Z")}`);
  fm.push("---");

  const parts = [fm.join("\n"), `# Shart\n\n${p.body}`];
  if (!blank(p.answer)) parts.push(`# Javob\n\n${p.answer}`);
  const sols = p.solutions.filter((s) => !blank(s));
  sols.forEach((s, i) => parts.push(`${i === 0 ? "# Yechim" : `# Yechim ${i + 1}`}\n\n${s}`));
  if (!blank(p.original)) parts.push(`# Asl matn\n\n${p.original}`);
  return parts.join("\n\n") + "\n";
}

const HEADING = /^#\s+(Shart|Yechim|Javob|Asl\s+matn)\b/i;

/**
 * Top-level lines that the importer would read as a section heading
 * (outside fenced code), i.e. text that would not survive the round trip.
 */
export function headingConflicts(md: string | null | undefined): string[] {
  if (!md) return [];
  const out: string[] = [];
  let inFence = false;
  for (const line of md.split(/\r?\n/)) {
    const t = line.trim();
    if (/^(```|~~~)/.test(t)) inFence = !inFence;
    if (!inFence && HEADING.test(t)) out.push(t);
  }
  return out;
}

/** Text the importer would not give back byte for byte (it trims and joins with LF). */
export function wouldChangeOnImport(md: string | null | undefined): boolean {
  if (!md) return false;
  return md !== md.trim() || md.includes("\r");
}

// ---------------------------------------------------------------- CSV

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV, CRLF line ends, UTF-8 without BOM. */
export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export interface IndexRow {
  platform_code: string;
  external_id: string;
  zip_file: string;
  source_slug: string;
  topic_slugs: string[];
  age_slugs: string[];
  level: number | null;
  image_count: number;
  solution_count: number;
  has_answer: boolean;
  statement_chars: number;
  statement_sha1: string;
}

export const INDEX_HEADER = [
  "platform_code",
  "external_id",
  "zip_file",
  "source_slug",
  "topic_slugs",
  "age_slugs",
  "level",
  "image_count",
  "solution_count",
  "has_answer",
  "statement_chars",
  "statement_sha1",
] as const;

export function indexCsv(rows: readonly IndexRow[]): string {
  return toCsv(
    INDEX_HEADER,
    rows.map((r) => [
      r.platform_code,
      r.external_id,
      r.zip_file,
      r.source_slug,
      r.topic_slugs.join(";"),
      r.age_slugs.join(";"),
      r.level ?? "",
      r.image_count,
      r.solution_count,
      r.has_answer ? 1 : 0,
      r.statement_chars,
      r.statement_sha1,
    ])
  );
}

export interface ExportWarning {
  /** P-code / slug / file the warning is about. */
  ref: string;
  /** `xato`: the importer will refuse it as it is; `diqqat`: imports, but not identical. */
  level: "xato" | "diqqat";
  message: string;
}

export function warningsCsv(rows: readonly ExportWarning[]): string {
  return toCsv(["ref", "daraja", "xabar"], rows.map((w) => [w.ref, w.level, w.message]));
}

/** `problems_01.zip`; two digits, more when there are 100+ parts. */
export function partFileName(n: number, total: number): string {
  const width = Math.max(2, String(total).length);
  return `problems_${String(n).padStart(width, "0")}.zip`;
}

/** `YYYYMMDD-HHMM` in Tashkent time. */
export function exportStamp(d: Date): string {
  const t = new Date(d.getTime() + 5 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}`;
}

/** README.txt of the all-in-one export ZIP. */
export function readmeText(m: { owner: string; generatedAt: string; filterLabel: string; total: number; parts: number }): string {
  return [
    `Eksport: ${m.owner}, ${m.generatedAt}`,
    `Filtr: ${m.filterLabel}`,
    `Masalalar: ${m.total}, bo'laklar: ${m.parts}`,
    "",
    "Import tartibi (import v3, docs/format-spec.md):",
    "1. taxonomy/1_manbalar*.xlsx       -> Manbalar -> XLSX import (fayl nomi tartibida)",
    "2. taxonomy/2_mavzular*.xlsx       -> Mavzular -> XLSX import",
    "3. taxonomy/3_yosh_toifalari*.xlsx -> Yosh toifalari -> XLSX import",
    "4. problems_NN.zip                 -> Masalalar -> Yangi -> ZIP import (har biri alohida)",
    "5. tests.xlsx                      -> Testlar -> XLSX import (bo'sh bo'lsa shart emas)",
    "",
    "taksonomiya.xlsx - hamma turlar bitta faylda (o'qish va qayta tartiblash uchun).",
    "taxonomy/4_metodlar_faqat_malumot.xlsx - metodlar importi yo'q, faqat ma'lumot.",
    "index.csv - har masala: kod, external_id, qaysi ZIP, slug'lar, rasm/yechim soni, sha1.",
    "ogohlantirishlar.csv - import rad etadigan (xato) yoki aynan qaytmaydigan (diqqat) joylar.",
    "",
    "Masalalardagi havolalar slug bilan: tugunning o'z slug'i, bo'lmasa old-<kod> (old-T000562).",
    "Taksonomiya o'chirilmay qolgan bazaga qaytarishda old-T000562 ni T000562 ga almashtirsa bo'ladi",
    "(import avval kodni qidiradi).",
    "",
  ].join("\r\n");
}
