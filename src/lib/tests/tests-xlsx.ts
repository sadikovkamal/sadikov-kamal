import "server-only";

import ExcelJS from "exceljs";
import JSZip from "jszip";
import { zipUnpacksWithin } from "@/lib/import/zip-guard";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sources, testQuestions, topics } from "@/db/schema";
import { readImages } from "@/lib/import/parse";
import { BUNDLE_LIMITS, langSchema } from "@/lib/import/schema";
import { parentIdSet } from "@/lib/taxonomy/hierarchy";
import { buildRefIndex, resolveRef, splitRefs } from "@/lib/taxonomy/refs";
import { validateBodyMath } from "@/lib/import/validate-math";
import { externalIdSchema, levelSchema } from "@/lib/import/schema";
import { testInputSchema, type TestInputRaw } from "./validate";

/**
 * Bulk test import from XLSX (roadmap 3.2.5). One question per row:
 *
 *   turi     yopiq | ochiq
 *   savol    question text (markdown + $formula$)
 *   a … h    options of a closed question (2–8, empty ones skipped)
 *   javob    closed: the correct letter (A–H); open: accepted answers,
 *            separated by ";"
 *   rejim    open only: matn (default) | son
 *   xatolik  open + son only: allowed difference (optional)
 *   izoh     explanation (optional)
 *   mavzular topic codes or slugs, comma separated (optional, leaves only)
 *   yosh     age-category codes or slugs, comma separated (optional)
 *   external_id  id in an outside bank (optional): a known one updates
 *            that test instead of creating a new one
 *   daraja   difficulty 0–5 (optional)
 *   manba    source code or slug (optional, leaves only)
 *   rasm     image file names from images/, ";" separated (ZIP only);
 *            shown under the question. `![](images/x.png)` inside savol,
 *            variants, izoh or asl_matn works too. ≤ 10 per row.
 *   asl_matn the question in its original language (optional)
 *   asl_til  its language: ru, en, uz-Cyrl… (optional)
 *
 * Taxonomy values are looked up code first, then slug.
 *
 * Input: a plain .xlsx (≤ 2 MB), or a .zip holding `tests.xlsx` and
 * `images/` (≤ 3.5 MB, under the 4 MB server-action body cap). Images
 * follow the problem importer's rules (PNG/JPEG/GIF, or sanitized SVG).
 */

export const MAX_ROWS = 500;
/** XLSX is a ZIP that exceljs fully unpacks in memory — cap it up front. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** What that ZIP may unpack to (a full sheet of this size is ~1–2 MB of XML). */
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
/** tests.xlsx + images/ — the upload goes through a 4 MB server action. */
export const MAX_ZIP_BYTES = 3.5 * 1024 * 1024;
const MAX_IMAGES_PER_ROW = BUNDLE_LIMITS.maxImagesPerProblem;
const OPTION_COLUMNS = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
export const REQUIRED_HEADERS = ["turi", "savol", "javob"] as const;
const OPTIONAL_HEADERS = [
  "rejim",
  "xatolik",
  "izoh",
  "mavzular",
  "yosh",
  "external_id",
  "daraja",
  "manba",
  "rasm",
  "asl_matn",
  "asl_til",
  ...OPTION_COLUMNS,
] as const;

type Header = (typeof REQUIRED_HEADERS)[number] | (typeof OPTIONAL_HEADERS)[number];

export interface TestRowReport {
  excelRow: number;
  /** Short preview of the question for the error list. */
  preview: string;
  status: "ok" | "error";
  errors: string[];
  externalId: string | null;
  /** "update" when `external_id` names one of the owner's tests. */
  action: "create" | "update";
  existing: { id: string; code: string } | null;
}

/** One importable (ok) row. */
export interface TestImportItem {
  excelRow: number;
  input: TestInputRaw;
  externalId: string | null;
  existing: { id: string; code: string } | null;
  /** images/ file names the row uses (already appended / inline in its texts). */
  imageRefs: string[];
}

export interface TestsXlsxReport {
  bundleErrors: string[];
  rows: TestRowReport[];
  okCount: number;
  errorCount: number;
  /** Ready-to-insert inputs, one per ok row (empty unless every row is ok). */
  inputs: TestInputRaw[];
  /** Every ok row, whatever the others are (partial import). */
  items: TestImportItem[];
  /** ZIP input: referenced images (SVG sanitized), by file name. Server-only. */
  images: Map<string, Uint8Array>;
}

type Cells = Partial<Record<Header, string>> & { excelRow: number };

async function readRows(bytes: Uint8Array): Promise<{ rows: Cells[]; bundleErrors: string[] }> {
  // Plain .xlsx only; a tests.xlsx inside a ZIP is read by readUpload.
  if (bytes.byteLength > MAX_FILE_BYTES) {
    return { rows: [], bundleErrors: [`Fayl juda katta (maksimum ${MAX_FILE_BYTES / 1024 / 1024} MB)`] };
  }
  // Zip-bomb guard: exceljs inflates every sheet fully in memory.
  if (!(await zipUnpacksWithin(bytes, MAX_UNPACKED_BYTES))) {
    return { rows: [], bundleErrors: ["XLSX fayl o'qib bo'lmadi yoki juda katta"] };
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(bytes).buffer);
  } catch {
    return { rows: [], bundleErrors: ["XLSX fayl o'qib bo'lmadi"] };
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) return { rows: [], bundleErrors: ["Faylda hech qanday sheet topilmadi"] };

  const known = new Set<string>([...REQUIRED_HEADERS, ...OPTIONAL_HEADERS]);
  const colOf = new Map<Header, number>();
  sheet.getRow(1).eachCell((cell, col) => {
    const h = cellToString(cell.value).trim().toLowerCase();
    if (known.has(h)) colOf.set(h as Header, col);
  });
  const missing = REQUIRED_HEADERS.filter((h) => !colOf.has(h));
  if (missing.length) return { rows: [], bundleErrors: missing.map((h) => `Ustun topilmadi: ${h}`) };

  const rows: Cells[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cells: Cells = { excelRow: r };
    let any = false;
    for (const [h, col] of colOf) {
      const v = cellToString(row.getCell(col).value).trim();
      if (v) {
        cells[h] = v;
        any = true;
      }
    }
    // Excel often pads trailing blank rows.
    if (!any) continue;
    rows.push(cells);
    if (rows.length > MAX_ROWS) break;
  }
  const bundleErrors: string[] = [];
  if (rows.length === 0) bundleErrors.push("Faylda hech qanday qator topilmadi");
  else if (rows.length > MAX_ROWS) bundleErrors.push(`Maksimum ${MAX_ROWS} qator`);
  return { rows, bundleErrors };
}

interface ImageCtx {
  zip: boolean;
  images: Map<string, Uint8Array>;
  imageErrors: Map<string, string>;
}

const IMAGE_REF = /!\[[^\]]*\]\(images\/([^)\s]+)\)/g;

function rowImageRefs(c: Cells): { rasm: string[]; inline: string[] } {
  const rasm = (c.rasm ?? "")
    .split(/[;,]/)
    .map((s) => s.trim().replace(/^images\//, ""))
    .filter(Boolean);
  const texts = [c.savol, c.izoh, c.asl_matn, ...OPTION_COLUMNS.map((l) => c[l])];
  const inline = texts.flatMap((t) => [...(t ?? "").matchAll(IMAGE_REF)].map((m) => m[1]!));
  return { rasm, inline };
}

/** Is this upload a bundle ZIP (tests.xlsx + images/) rather than an .xlsx? */
async function openBundle(bytes: Uint8Array): Promise<JSZip | null> {
  try {
    const zip = await JSZip.loadAsync(bytes);
    return zip.file("tests.xlsx") ? zip : null;
  } catch {
    return null;
  }
}

async function readUpload(
  bytes: Uint8Array
): Promise<{ rows: Cells[]; bundleErrors: string[]; ctx: ImageCtx }> {
  const ctx: ImageCtx = { zip: false, images: new Map(), imageErrors: new Map() };
  if (bytes.byteLength > MAX_ZIP_BYTES) {
    return { rows: [], bundleErrors: [`Fayl juda katta (maksimum ${MAX_ZIP_BYTES / 1024 / 1024} MB)`], ctx };
  }
  const zip = (await zipUnpacksWithin(bytes, BUNDLE_LIMITS.maxUncompressedBytes, BUNDLE_LIMITS.maxEntries))
    ? await openBundle(bytes)
    : null;
  if (!zip) {
    const read = await readRows(bytes);
    return { ...read, ctx };
  }
  ctx.zip = true;
  const sheet = new Uint8Array(await zip.file("tests.xlsx")!.async("uint8array"));
  const read = await readRows(sheet);
  if (read.bundleErrors.length) return { ...read, ctx };
  const refs = new Set(read.rows.flatMap((c) => {
    const r = rowImageRefs(c);
    return [...r.rasm, ...r.inline];
  }));
  const bundleErrors: string[] = [];
  try {
    await readImages(zip, refs, { left: BUNDLE_LIMITS.maxUncompressedBytes }, ctx.images, ctx.imageErrors, bundleErrors);
  } catch (e) {
    bundleErrors.push(e instanceof Error ? e.message : "ZIP ichidagi rasmni o'qib bo'lmadi");
  }
  return { rows: read.rows, bundleErrors, ctx };
}

/**
 * Parse and validate an upload — a plain .xlsx or a ZIP with
 * `tests.xlsx` + `images/` — against `ownerId`'s taxonomy and tests.
 * No writes.
 */
export async function validateTestsXlsx(bytes: Uint8Array, ownerId: string): Promise<TestsXlsxReport> {
  const { rows, bundleErrors, ctx } = await readUpload(bytes);
  return validateTestRows(rows, bundleErrors, ownerId, ctx);
}

async function validateTestRows(
  rows: Cells[],
  bundleErrors: string[],
  ownerId: string,
  ctx: ImageCtx
): Promise<TestsXlsxReport> {
  if (bundleErrors.length) {
    return { bundleErrors, rows: [], okCount: 0, errorCount: 0, inputs: [], items: [], images: new Map() };
  }

  const [topicRows, ageRows, sourceRows] = await Promise.all([
    db
      .select({ id: topics.id, code: topics.code, slug: topics.slug, parentId: topics.parentId })
      .from(topics)
      .where(eq(topics.ownerId, ownerId)),
    db
      .select({ id: ageCategories.id, code: ageCategories.code, slug: ageCategories.slug })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId)),
    db
      .select({ id: sources.id, code: sources.code, slug: sources.slug, parentId: sources.parentId })
      .from(sources)
      .where(eq(sources.ownerId, ownerId)),
  ]);
  const sourceRefs = buildRefIndex(sourceRows);
  const sourceParents = parentIdSet(sourceRows);
  const topicRefs = buildRefIndex(topicRows);
  const parents = parentIdSet(topicRows);
  const ageRefs = buildRefIndex(ageRows);

  // external_id → the owner's existing test (upsert target).
  const wantedIds = [
    ...new Set(
      rows.flatMap((c) => {
        const r = externalIdSchema.safeParse(c.external_id ?? "");
        return c.external_id && r.success ? [r.data] : [];
      })
    ),
  ];
  const existingById = new Map<string, { id: string; code: string }>();
  for (let i = 0; i < wantedIds.length; i += 500) {
    const found = await db
      .select({ id: testQuestions.id, code: testQuestions.code, externalId: testQuestions.externalId })
      .from(testQuestions)
      .where(
        and(eq(testQuestions.ownerId, ownerId), inArray(testQuestions.externalId, wantedIds.slice(i, i + 500)))
      );
    for (const f of found) existingById.set(f.externalId!, { id: f.id, code: f.code });
  }

  const reports: TestRowReport[] = [];
  const items: TestImportItem[] = [];
  for (const c of rows) {
    const errors: string[] = [];
    const kindRaw = (c.turi ?? "").toLowerCase();
    const kind = ["yopiq", "closed"].includes(kindRaw) ? "closed" : ["ochiq", "open"].includes(kindRaw) ? "open" : null;
    if (!kind) errors.push(`turi "yopiq" yoki "ochiq" bo'lishi kerak`);

    let externalId: string | null = null;
    if (c.external_id) {
      const r = externalIdSchema.safeParse(c.external_id);
      if (r.success) externalId = r.data;
      else errors.push(r.error.issues[0]?.message ?? "external_id noto'g'ri");
    }
    let level: number | null = null;
    if (c.daraja) {
      const r = levelSchema.safeParse(c.daraja);
      if (r.success) level = r.data;
      else errors.push("daraja 0 dan 5 gacha butun son bo'lishi kerak");
    }

    const topicIds: string[] = [];
    for (const code of splitRefs(c.mavzular)) {
      const id = resolveRef(topicRefs, code);
      if (!id) errors.push(`Mavzu topilmadi: ${code}`);
      else if (parents.has(id)) errors.push(`Parent mavzuga biriktirib bo'lmaydi: ${code}`);
      else topicIds.push(id);
    }
    const ageCategoryIds: string[] = [];
    for (const code of splitRefs(c.yosh)) {
      const id = resolveRef(ageRefs, code);
      if (!id) errors.push(`Yosh toifasi topilmadi: ${code}`);
      else ageCategoryIds.push(id);
    }

    let sourceId: string | null = null;
    if (c.manba) {
      const id = resolveRef(sourceRefs, c.manba);
      if (!id) errors.push(`Manba topilmadi: ${c.manba}`);
      else if (sourceParents.has(id)) errors.push(`Manba parent guruh: ${c.manba} (faqat ichki manba tanlanadi)`);
      else sourceId = id;
    }

    let originalLang: string | null = null;
    if (c.asl_til) {
      const r = langSchema.safeParse(c.asl_til);
      if (r.success) originalLang = r.data;
      else errors.push("asl_til noto'g'ri (masalan ru, en, uz-Cyrl)");
      if (!c.asl_matn) errors.push("asl_til berilgan, lekin asl_matn bo'sh");
    }

    // Images: `rasm` names go under the question; inline refs stay put.
    const { rasm, inline } = rowImageRefs(c);
    const imageRefs = [...new Set([...rasm, ...inline])];
    if (imageRefs.length && !ctx.zip) {
      errors.push("Rasmlar faqat ZIP ichida ishlaydi (tests.xlsx + images/)");
    } else {
      for (const ref of imageRefs) {
        const bad = ctx.imageErrors.get(ref);
        if (bad) errors.push(`images/${ref}: ${bad}`);
        else if (!ctx.images.has(ref)) errors.push(`Rasm arxivda yo'q: images/${ref}`);
      }
    }
    if (imageRefs.length > MAX_IMAGES_PER_ROW) {
      errors.push(`Bir qatorda eng ko'pi bilan ${MAX_IMAGES_PER_ROW} ta rasm (topildi: ${imageRefs.length})`);
    }
    const body = [c.savol ?? "", ...rasm.map((r) => `![](images/${r})`)].filter(Boolean).join("\n\n");

    let raw: TestInputRaw | null = null;
    const common = {
      bodyMd: c.savol ? body : "",
      explanationMd: c.izoh ?? null,
      topicIds: [...new Set(topicIds)],
      ageCategoryIds: [...new Set(ageCategoryIds)],
      level,
      sourceId,
      originalMd: c.asl_matn ?? null,
      originalLang,
    };
    if (kind === "closed") {
      const letters = OPTION_COLUMNS.filter((l) => c[l]);
      const correct = (c.javob ?? "").trim().toLowerCase();
      if (!letters.includes(correct as (typeof OPTION_COLUMNS)[number])) {
        errors.push(`javob to'ldirilgan variant harfi bo'lishi kerak (${letters.join(", ").toUpperCase() || "A–H"})`);
      }
      raw = {
        kind,
        ...common,
        options: letters.map((l) => ({ bodyMd: c[l]!, isCorrect: l === correct })),
      };
    } else if (kind === "open") {
      const modeRaw = (c.rejim ?? "matn").toLowerCase();
      const matchMode = ["son", "number"].includes(modeRaw) ? "number" : ["matn", "text"].includes(modeRaw) ? "text" : null;
      if (!matchMode) errors.push(`rejim "matn" yoki "son" bo'lishi kerak`);
      let tolerance: number | null = null;
      if (c.xatolik) {
        tolerance = Number(c.xatolik.replace(",", "."));
        if (!Number.isFinite(tolerance)) errors.push("xatolik son bo'lishi kerak");
      }
      raw = {
        kind,
        ...common,
        answers: (c.javob ?? "")
          .split(";")
          .map((a) => a.trim())
          .filter(Boolean)
          .map((text) => ({ text, matchMode: matchMode ?? "text", tolerance })),
      };
    }

    if (raw) {
      const parsed = testInputSchema.safeParse(raw);
      if (!parsed.success) errors.push(...new Set(parsed.error.issues.map((i) => i.message)));
      const texts = [
        raw.bodyMd,
        raw.explanationMd ?? "",
        raw.originalMd ?? "",
        ...(raw.kind === "closed" ? raw.options.map((o) => o.bodyMd) : []),
      ];
      for (const t of texts) {
        for (const m of validateBodyMath(t)) {
          errors.push(`Formula xato: "${m.latex.length > 40 ? `${m.latex.slice(0, 40)}…` : m.latex}" (${m.message})`);
        }
      }
    }

    const existing = externalId ? (existingById.get(externalId) ?? null) : null;
    reports.push({
      excelRow: c.excelRow,
      preview: (c.savol ?? "").slice(0, 60),
      status: errors.length ? "error" : "ok",
      errors,
      externalId,
      action: existing ? "update" : "create",
      existing,
    });
    if (!errors.length && raw) items.push({ excelRow: c.excelRow, input: raw, externalId, existing, imageRefs });
  }

  // The same external_id on two rows: which one wins is ambiguous.
  const byExt = new Map<string, TestRowReport[]>();
  for (const r of reports) {
    if (!r.externalId) continue;
    byExt.set(r.externalId, [...(byExt.get(r.externalId) ?? []), r]);
  }
  for (const [id, list] of byExt) {
    if (list.length < 2) continue;
    const where = list.map((r) => r.excelRow).join(", ");
    for (const r of list) {
      r.errors.push(`external_id takrorlangan: ${id} (qatorlar ${where})`);
      r.status = "error";
    }
  }
  const okRows = new Set(reports.filter((r) => r.status === "ok").map((r) => r.excelRow));
  const okItems = items.filter((i) => okRows.has(i.excelRow));

  const errorCount = reports.length - okRows.size;
  return {
    bundleErrors: [],
    rows: reports,
    okCount: okRows.size,
    errorCount,
    inputs: errorCount ? [] : okItems.map((i) => i.input),
    items: okItems,
    images: ctx.images,
  };
}

/** A starter workbook with one closed and one open example row. */
export async function testsTemplateXlsx(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Testlar");
  sheet.columns = [
    { header: "turi", key: "turi", width: 10 },
    { header: "savol", key: "savol", width: 50 },
    ...OPTION_COLUMNS.map((l) => ({ header: l, key: l, width: 14 })),
    { header: "javob", key: "javob", width: 14 },
    { header: "rejim", key: "rejim", width: 8 },
    { header: "xatolik", key: "xatolik", width: 8 },
    { header: "izoh", key: "izoh", width: 30 },
    { header: "mavzular", key: "mavzular", width: 16 },
    { header: "yosh", key: "yosh", width: 12 },
    { header: "external_id", key: "external_id", width: 16 },
    { header: "daraja", key: "daraja", width: 8 },
    { header: "manba", key: "manba", width: 12 },
    { header: "rasm", key: "rasm", width: 14 },
    { header: "asl_matn", key: "asl_matn", width: 30 },
    { header: "asl_til", key: "asl_til", width: 8 },
  ];
  sheet.addRow({ turi: "yopiq", savol: "$2+3$ nechaga teng?", a: "4", b: "5", c: "6", javob: "B", izoh: "$2+3=5$" });
  sheet.addRow({ turi: "ochiq", savol: "$\\frac{1}{2}$ ni o'nli kasrda yozing", javob: "0.5; 1/2", rejim: "son" });
  return new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((rt: ExcelJS.RichText) => rt.text ?? "").join("");
    }
    if ("result" in value && value.result != null) return String(value.result);
    if ("text" in value && typeof value.text === "string") return value.text;
  }
  return "";
}
