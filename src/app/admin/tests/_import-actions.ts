"use server";

import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { ProblemRuleError } from "@/lib/problems/mutations";
import { executeTestsImport, type TestImportRow } from "@/lib/tests/import";
import { TestRuleError } from "@/lib/tests/validate";
import { validateTestsXlsx, type TestsXlsxReport } from "@/lib/tests/tests-xlsx";

export type TestsPreviewResult =
  | { success: true; filename: string; report: Omit<TestsXlsxReport, "inputs" | "items"> }
  | { error: string };
export type TestsImportResult =
  | { success: true; createdCodes: string[]; updatedCodes: string[]; rows: TestImportRow[] }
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
  const { inputs, items, ...report } = await validateTestsXlsx(bytes, ownerId);
  return { success: true, filename: file.name, report };
}

/** Stage 2: re-validate (never trust the preview) and insert all or nothing. */
export async function executeTestsImportAction(formData: FormData): Promise<TestsImportResult> {
  const ownerId = await requireWriteOwner();
  const bytes = await readFile(formData);
  if (!bytes) return { error: "Fayl yuklanmadi" };
  const report = await validateTestsXlsx(bytes, ownerId);
  if (report.bundleErrors.length || report.errorCount || !report.items.length) {
    return { error: "Faylda xatolik bor. Avval xatolarni tuzating." };
  }
  try {
    const rows = await executeTestsImport(report.items, ownerId);
    revalidatePath("/admin/tests");
    return {
      success: true,
      createdCodes: rows.flatMap((r) => (r.status === "created" && r.code ? [r.code] : [])),
      updatedCodes: rows.flatMap((r) => (r.status === "updated" && r.code ? [r.code] : [])),
      rows,
    };
  } catch (e) {
    if (e instanceof TestRuleError || e instanceof ProblemRuleError) return { error: e.message };
    console.error("[tests import]", e);
    return { error: "Saqlash muvaffaqiyatsiz tugadi. Qaytadan urinib ko'ring." };
  }
}
