import "server-only";

import ExcelJS from "exceljs";
import { zipUnpacksWithin } from "@/lib/import/zip-guard";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, topics } from "@/db/schema";
import { parentIdSet } from "@/lib/taxonomy/hierarchy";
import { validateBodyMath } from "@/lib/import/validate-math";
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
 *   mavzular topic codes, comma separated (optional, leaves only)
 *   yosh     age-category codes, comma separated (optional)
 *
 * Nothing is written unless every row is valid (bulkCreateTestsTx).
 */

export const MAX_ROWS = 300;
/** XLSX is a ZIP that exceljs fully unpacks in memory — cap it up front. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** What that ZIP may unpack to (a full sheet of this size is ~1–2 MB of XML). */
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
export const OPTION_COLUMNS = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
export const REQUIRED_HEADERS = ["turi", "savol", "javob"] as const;
const OPTIONAL_HEADERS = ["rejim", "xatolik", "izoh", "mavzular", "yosh", ...OPTION_COLUMNS] as const;

type Header = (typeof REQUIRED_HEADERS)[number] | (typeof OPTIONAL_HEADERS)[number];

export interface TestRowReport {
  excelRow: number;
  /** Short preview of the question for the error list. */
  preview: string;
  status: "ok" | "error";
  errors: string[];
}

export interface TestsXlsxReport {
  bundleErrors: string[];
  rows: TestRowReport[];
  okCount: number;
  errorCount: number;
  /** Ready-to-insert inputs, one per ok row (empty unless every row is ok). */
  inputs: TestInputRaw[];
}

type Cells = Partial<Record<Header, string>> & { excelRow: number };

async function readRows(bytes: Uint8Array): Promise<{ rows: Cells[]; bundleErrors: string[] }> {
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

const splitCodes = (s?: string) =>
  (s ?? "")
    .split(/[,;\s]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);

/** Parse and validate the sheet against `ownerId`'s taxonomy. No writes. */
export async function validateTestsXlsx(bytes: Uint8Array, ownerId: string): Promise<TestsXlsxReport> {
  const { rows, bundleErrors } = await readRows(bytes);
  if (bundleErrors.length) return { bundleErrors, rows: [], okCount: 0, errorCount: 0, inputs: [] };

  const [topicRows, ageRows] = await Promise.all([
    db
      .select({ id: topics.id, code: topics.code, parentId: topics.parentId })
      .from(topics)
      .where(eq(topics.ownerId, ownerId)),
    db.select({ id: ageCategories.id, code: ageCategories.code }).from(ageCategories).where(eq(ageCategories.ownerId, ownerId)),
  ]);
  const topicId = new Map(topicRows.map((t) => [t.code, t.id]));
  const parents = parentIdSet(topicRows);
  const ageId = new Map(ageRows.map((a) => [a.code, a.id]));

  const reports: TestRowReport[] = [];
  const inputs: TestInputRaw[] = [];
  for (const c of rows) {
    const errors: string[] = [];
    const kindRaw = (c.turi ?? "").toLowerCase();
    const kind = ["yopiq", "closed"].includes(kindRaw) ? "closed" : ["ochiq", "open"].includes(kindRaw) ? "open" : null;
    if (!kind) errors.push(`turi "yopiq" yoki "ochiq" bo'lishi kerak`);

    const topicIds: string[] = [];
    for (const code of splitCodes(c.mavzular)) {
      const id = topicId.get(code);
      if (!id) errors.push(`Mavzu topilmadi: ${code}`);
      else if (parents.has(id)) errors.push(`Parent mavzuga biriktirib bo'lmaydi: ${code}`);
      else topicIds.push(id);
    }
    const ageCategoryIds: string[] = [];
    for (const code of splitCodes(c.yosh)) {
      const id = ageId.get(code);
      if (!id) errors.push(`Yosh toifasi topilmadi: ${code}`);
      else ageCategoryIds.push(id);
    }

    let raw: TestInputRaw | null = null;
    const common = {
      bodyMd: c.savol ?? "",
      explanationMd: c.izoh ?? null,
      topicIds: [...new Set(topicIds)],
      ageCategoryIds: [...new Set(ageCategoryIds)],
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
      const texts = [raw.bodyMd, raw.explanationMd ?? "", ...(raw.kind === "closed" ? raw.options.map((o) => o.bodyMd) : [])];
      for (const t of texts) {
        for (const m of validateBodyMath(t)) {
          errors.push(`Formula xato: "${m.latex.length > 40 ? `${m.latex.slice(0, 40)}…` : m.latex}" (${m.message})`);
        }
      }
    }

    reports.push({
      excelRow: c.excelRow,
      preview: (c.savol ?? "").slice(0, 60),
      status: errors.length ? "error" : "ok",
      errors,
    });
    if (!errors.length && raw) inputs.push(raw);
  }

  const errorCount = reports.filter((r) => r.status === "error").length;
  return {
    bundleErrors: [],
    rows: reports,
    okCount: reports.length - errorCount,
    errorCount,
    inputs: errorCount ? [] : inputs,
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
