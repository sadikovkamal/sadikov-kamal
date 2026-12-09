"use server";

import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { ProblemRuleError } from "@/lib/problems/mutations";
import { executeTestsImport, type TestImportRow } from "@/lib/tests/import";
import { TestRuleError } from "@/lib/tests/validate";
import { validateTestsXlsx, type TestsXlsxReport } from "@/lib/tests/tests-xlsx";
import { discardBatch, finishBatch, parseImportMode, startBatch } from "@/lib/imports/batches";

export type TestsPreviewResult =
  | { success: true; filename: string; report: Omit<TestsXlsxReport, "inputs" | "items" | "images"> }
  | { error: string };
export type TestsImportResult =
  | {
      success: true;
      batchId: string;
      createdCodes: string[];
      updatedCodes: string[];
      skippedCount: number;
      rows: TestImportRow[];
    }
  | { error: string };

async function readFile(formData: FormData): Promise<Uint8Array | null> {
  const file = formData.get("file");
  return file instanceof File ? new Uint8Array(await file.arrayBuffer()) : null;
}

/** Stage 1: parse + validate, no writes. */
export async function previewTestsImportAction(formData: FormData): Promise<TestsPreviewResult> {
  const ownerId = await requireWriteOwner();
  const bytes = await readFile(formData);
  const file = formData.get("file");
  if (!bytes || !(file instanceof File)) return { error: "Fayl yuklanmadi" };
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { inputs, items, images, ...report } = await validateTestsXlsx(bytes, ownerId);
  return { success: true, filename: file.name, report };
}

/**
 * Stage 2: re-validate (never trust the preview), then write. Mode "all"
 * (default) writes only a fully clean sheet, in one transaction; mode
 * "skip" writes the good rows and reports the rest as skipped.
 */
export async function executeTestsImportAction(formData: FormData): Promise<TestsImportResult> {
  const ownerId = await requireWriteOwner();
  const bytes = await readFile(formData);
  const file = formData.get("file");
  if (!bytes || !(file instanceof File)) return { error: "Fayl yuklanmadi" };
  const mode = parseImportMode(formData.get("mode"));
  const report = await validateTestsXlsx(bytes, ownerId);
  if (report.bundleErrors.length) return { error: report.bundleErrors.join("; ") };
  if (mode === "all" && report.errorCount) {
    return { error: "Faylda xatolik bor. Avval xatolarni tuzating yoki «xatolarni o'tkazib yuborish» rejimini tanlang." };
  }
  if (!report.items.length) return { error: "Import qilinadigan to'g'ri qator yo'q" };
  const batchId = await startBatch(ownerId, "tests", file.name, mode);
  try {
    const written = await executeTestsImport(report.items, ownerId, {
      skipFailed: mode === "skip",
      importBatchId: batchId,
      images: report.images,
    });
    const invalid: TestImportRow[] = report.rows
      .filter((r) => r.status === "error")
      .map((r) => ({
        excelRow: r.excelRow,
        externalId: r.externalId,
        code: null,
        status: "skipped",
        error: r.errors.join("; "),
      }));
    const rows = [...written, ...invalid].sort((a, b) => a.excelRow - b.excelRow);
    await finishBatch(
      batchId,
      rows.map((r) => ({ row: String(r.excelRow), externalId: r.externalId, code: r.code, status: r.status, error: r.error }))
    );
    revalidatePath("/admin/tests");
    revalidatePath("/admin/imports");
    return {
      success: true,
      batchId,
      createdCodes: rows.flatMap((r) => (r.status === "created" && r.code ? [r.code] : [])),
      updatedCodes: rows.flatMap((r) => (r.status === "updated" && r.code ? [r.code] : [])),
      skippedCount: rows.filter((r) => r.status === "skipped").length,
      rows,
    };
  } catch (e) {
    await discardBatch(batchId);
    if (e instanceof TestRuleError || e instanceof ProblemRuleError) return { error: e.message };
    console.error("[tests import]", e);
    return { error: "Saqlash muvaffaqiyatsiz tugadi. Qaytadan urinib ko'ring." };
  }
}
