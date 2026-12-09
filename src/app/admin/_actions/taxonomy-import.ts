"use server";

import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import {
  executeTaxonomyImport,
  parseTaxonomyXlsx,
  validateTaxonomyBundle,
  type TaxonomyImportRow,
  type TaxonomyKind,
  type ValidationReport,
} from "@/lib/taxonomy/taxonomy-xlsx";
import { TaxonomyRuleError } from "@/lib/taxonomy/mutations";
import { discardBatch, finishBatch, parseImportMode, startBatch } from "@/lib/imports/batches";

const KINDS: readonly TaxonomyKind[] = ["topics", "sources", "age_categories"];
const PAGES: Record<TaxonomyKind, string> = {
  topics: "/admin/topics",
  sources: "/admin/sources",
  age_categories: "/admin/age-categories",
};

export interface TaxonomyPreviewSuccess {
  success: true;
  filename: string;
  size: number;
  validation: ValidationReport;
  parsedSummary: { rowCount: number };
}
export type TaxonomyPreviewResult = TaxonomyPreviewSuccess | { error: string };

export interface TaxonomyExecuteSuccess {
  success: true;
  batchId: string;
  successCount: number;
  skippedCount: number;
  createdCodes: string[];
  updatedCodes: string[];
  rows: TaxonomyImportRow[];
}
export type TaxonomyExecuteResult = TaxonomyExecuteSuccess | { error: string };

async function readInput(
  formData: FormData
): Promise<{ kind: TaxonomyKind; file: File; bytes: Uint8Array } | { error: string }> {
  const kind = formData.get("kind");
  if (typeof kind !== "string" || !KINDS.includes(kind as TaxonomyKind)) {
    return { error: "Noto'g'ri import turi" };
  }
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Fayl yuklanmadi" };
  return { kind: kind as TaxonomyKind, file, bytes: new Uint8Array(await file.arrayBuffer()) };
}

/**
 * Stage 1: parse + validate, return a report. No writes. The client keeps
 * the File and re-sends it on execute; stage 2 re-validates rather than
 * trusting the report.
 */
export async function previewTaxonomyImportAction(
  formData: FormData
): Promise<TaxonomyPreviewResult> {
  const ownerId = await requireWriteOwner();
  const input = await readInput(formData);
  if ("error" in input) return input;
  const parsed = await parseTaxonomyXlsx(input.bytes, input.kind);
  const validation = await validateTaxonomyBundle(parsed, ownerId);
  return {
    success: true,
    filename: input.file.name,
    size: input.file.size,
    validation,
    parsedSummary: { rowCount: parsed.rows.length },
  };
}

/**
 * Stage 2: mode "all" (default) writes only a fully clean file; mode
 * "skip" writes the good rows (a row under a failed parent fails too)
 * and reports the rest as skipped. One transaction either way.
 */
export async function executeTaxonomyImportAction(
  formData: FormData
): Promise<TaxonomyExecuteResult> {
  const ownerId = await requireWriteOwner();
  const input = await readInput(formData);
  if ("error" in input) return input;
  const parsed = await parseTaxonomyXlsx(input.bytes, input.kind);
  const validation = await validateTaxonomyBundle(parsed, ownerId);
  const mode = parseImportMode(formData.get("mode"));
  if (validation.bundleErrors.length > 0) return { error: validation.bundleErrors.join("; ") };
  if (mode === "all" && validation.errorCount > 0) {
    return {
      error:
        "Faylda xatolik bor. Avval xatolarni tuzating yoki «xatolarni o'tkazib yuborish» rejimini tanlang.",
    };
  }
  if (validation.okCount === 0) return { error: "Import qilinadigan to'g'ri qator yo'q" };

  const batchId = await startBatch(ownerId, input.kind, input.file.name, mode);
  try {
    const rows = await executeTaxonomyImport(input.kind, validation, ownerId, { importBatchId: batchId });
    await finishBatch(
      batchId,
      rows.map((r) => ({ row: String(r.excelRow), externalId: r.slug, code: r.code, status: r.status, error: r.error }))
    );
    revalidatePath(PAGES[input.kind]);
    revalidatePath("/admin/imports");
    revalidatePath("/admin");
    const createdCodes = rows.flatMap((r) => (r.status === "created" && r.code ? [r.code] : []));
    const updatedCodes = rows.flatMap((r) => (r.status === "updated" && r.code ? [r.code] : []));
    return {
      success: true,
      batchId,
      successCount: createdCodes.length + updatedCodes.length,
      skippedCount: rows.filter((r) => r.status === "skipped").length,
      createdCodes,
      updatedCodes,
      rows,
    };
  } catch (e) {
    await discardBatch(batchId);
    if (e instanceof TaxonomyRuleError) return { error: e.message };
    const msg = e instanceof Error ? e.message : String(e);
    if (/unique/i.test(msg) || /23505/.test(msg)) {
      return { error: "Saqlash paytida to'qnashuv yuz berdi (kod yoki slug band). Qaytadan urinib ko'ring." };
    }
    console.error("[taxonomy import]", e);
    return { error: "Saqlash muvaffaqiyatsiz tugadi" };
  }
}
