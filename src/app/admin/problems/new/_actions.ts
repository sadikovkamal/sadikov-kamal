"use server";

import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import {
  createPresignedUploadUrl,
  getObjectBytes,
  getObjectSize,
  deleteFile,
  MAX_IMPORT_BYTES,
} from "@/lib/storage/r2";
import { parseBundle } from "@/lib/import/parse";
import { validateBundle, type ValidationReport } from "@/lib/import/validate";
import { executeImport, type ExecuteRow } from "@/lib/import/execute";
import {
  discardBatch,
  finishBatch,
  parseImportMode,
  startBatch,
  type ImportMode,
} from "@/lib/imports/batches";

/**
 * Staging keys live under `imports/` and are random nanoids. The reader
 * actions validate against this shape so an authenticated admin can't
 * point the downloader at an arbitrary object in the bucket. nanoid's
 * default alphabet is `A-Za-z0-9_-`.
 */
const IMPORT_KEY_RE = /^imports\/[A-Za-z0-9_-]+\.zip$/;

const IMPORT_CONTENT_TYPE = "application/zip";

interface UploadUrlSuccess {
  success: true;
  uploadUrl: string;
  storageKey: string;
  /** Echoed back so the client sends the matching PUT Content-Type. */
  contentType: string;
}
export type UploadUrlResult = UploadUrlSuccess | { error: string };

export interface PreviewSuccess {
  success: true;
  size: number;
  validation: ValidationReport;
  parsedSummary: {
    problemCount: number;
    imageCount: number;
  };
}
export type PreviewResult = PreviewSuccess | { error: string };

/**
 * Stage 0: hand the browser a short-lived presigned PUT so it can upload
 * the ZIP straight to R2, bypassing the server-action body cap. The browser then references the returned `storageKey` for both
 * the preview and execute stages.
 */
export async function createImportUploadUrlAction(): Promise<UploadUrlResult> {
  const ownerId = await requireWriteOwner();
  // Owner-prefixed so one teacher can't preview/execute another's ZIP.
  const storageKey = `imports/${ownerId}_${nanoid(16)}.zip`;
  try {
    const uploadUrl = await createPresignedUploadUrl({
      storageKey,
      contentType: IMPORT_CONTENT_TYPE,
    });
    return { success: true, uploadUrl, storageKey, contentType: IMPORT_CONTENT_TYPE };
  } catch (e) {
    console.error("[import] presign failed:", e);
    return { error: "Yuklash manzilini olishda xatolik" };
  }
}

/**
 * Read a staged ZIP back out of R2 with a defensive key-shape check and a
 * size cap. Returns the bytes or a user-facing error string.
 */
async function readStagedBundle(
  storageKey: string,
  ownerId: string
): Promise<{ bytes: Uint8Array } | { error: string }> {
  if (
    !IMPORT_KEY_RE.test(storageKey) ||
    !storageKey.startsWith(`imports/${ownerId}_`)
  ) {
    return { error: "Yaroqsiz fayl kaliti" };
  }
  const tooBig = {
    error: `Arxiv juda katta (maksimum ${MAX_IMPORT_BYTES / (1024 * 1024)} MB).`,
  };
  let bytes: Uint8Array;
  try {
    // Check size before downloading: the presigned PUT can't cap it.
    const size = await getObjectSize(storageKey);
    if (size !== null && size > MAX_IMPORT_BYTES) return tooBig;
    // The object can be overwritten between the HEAD and the GET (the
    // presigned URL stays valid for minutes), so the download is capped
    // too: one byte past the limit is enough to know it's oversized.
    bytes = await getObjectBytes(storageKey, { maxBytes: MAX_IMPORT_BYTES });
  } catch {
    return {
      error: "Yuklangan faylni o'qib bo'lmadi. Qaytadan urinib ko'ring.",
    };
  }
  if (bytes.byteLength > MAX_IMPORT_BYTES) return tooBig;
  return { bytes };
}

export interface ExecuteSuccess {
  success: true;
  batchId: string;
  successCount: number;
  totalCount: number;
  createdCodes: string[];
  updatedCodes: string[];
  skippedCount: number;
  /**
   * Per-problem failures that happened DURING execution (after validation
   * passed) — e.g. a transient R2 upload failure that caused a problem to
   * be skipped. Surfaced so a partially-successful import never hides a
   * broken/skipped problem behind a green "success" modal.
   */
  errors: string[];
}
export type ExecuteResult = ExecuteSuccess | { error: string };

/**
 * Stage 1: parse + validate the ZIP staged in R2, return a report. No
 * writes. The same `storageKey` is reused for execute, so the file is
 * uploaded only once.
 */
export async function previewImportAction(
  storageKey: string
): Promise<PreviewResult> {
  const ownerId = await requireWriteOwner();

  const read = await readStagedBundle(storageKey, ownerId);
  if ("error" in read) return read;

  const bundle = await parseBundle(read.bytes);
  const validation = await validateBundle(bundle, ownerId);

  return {
    success: true,
    size: read.bytes.byteLength,
    validation,
    parsedSummary: {
      problemCount: bundle.problems.length,
      imageCount: bundle.images.size,
    },
  };
}

/**
 * Stage 2. Mode "all" (default) runs the executor only if validation is
 * fully clean; mode "skip" imports the valid problems and reports the
 * rest as skipped (bundle-level errors still stop everything). Every
 * run is recorded as an import batch (list, CSV report, undo).
 */
export async function executeImportAction(
  storageKey: string,
  opts: { mode?: ImportMode; filename?: string } = {}
): Promise<ExecuteResult> {
  const mode = parseImportMode(opts.mode);
  const ownerId = await requireWriteOwner();

  const read = await readStagedBundle(storageKey, ownerId);
  if ("error" in read) return read;

  const bundle = await parseBundle(read.bytes);
  const validation = await validateBundle(bundle, ownerId);

  // Mode "all": any error anywhere means we don't write a single row —
  // the admin fixes the ZIP and retries. Bundle-level errors (manifest,
  // limits) stop every mode.
  if (validation.bundleErrors.length > 0) {
    return {
      error:
        "Arxivda xatolik bor. Avval xatolarni tuzating, so'ng qaytadan urinib ko'ring.",
    };
  }
  if (mode === "all" && validation.errorCount > 0) {
    return {
      error:
        "Arxivda xatolik bor. Avval xatolarni tuzating yoki «xatolarni o'tkazib yuborish» rejimini tanlang.",
    };
  }

  if (bundle.problems.length === 0) {
    return { error: "Arxivda hech qanday masala topilmadi" };
  }
  if (validation.okCount === 0) {
    return { error: "Import qilinadigan to'g'ri masala yo'q" };
  }

  const filename = opts.filename?.trim() || storageKey.split("/").pop() || null;
  const batchId = await startBatch(ownerId, "problems", filename, mode);
  let result;
  try {
    result = await executeImport({
      bundle,
      validation,
      uploadedBy: ownerId,
      importBatchId: batchId,
    });
  } catch (e) {
    await discardBatch(batchId);
    throw e;
  }

  if (result.successCount === 0) {
    await discardBatch(batchId);
    const firstErr = result.errorLog[0]?.error ?? "Import muvaffaqiyatsiz";
    return { error: firstErr };
  }
  await finishBatch(
    batchId,
    [...result.rows]
      .sort((a: ExecuteRow, b: ExecuteRow) => a.index - b.index)
      .map((r) => ({
        row: r.sourcePath,
        externalId: r.externalId,
        code: r.code,
        status: r.status,
        error: r.error,
      }))
  );

  // Import succeeded — the staging ZIP is no longer needed. Best-effort
  // delete: a failure here must not fail the import (and the `imports/`
  // lifecycle rule sweeps anything left behind). Error paths above
  // deliberately keep the object so a transient failure can be retried
  // with the same key; orphans are reclaimed by the lifecycle rule.
  try {
    await deleteFile(storageKey);
  } catch {
    // ignore — lifecycle rule will reclaim it
  }

  // Import affects per-source / per-topic problem counts, so the
  // taxonomy pages must be revalidated too — otherwise the source
  // explorer keeps showing the pre-import "0 ta masala" rollup until
  // the next manual mutation. The dashboard reads taxonomy counts too.
  revalidatePath("/admin/problems");
  revalidatePath("/admin/sources");
  revalidatePath("/admin/topics");
  revalidatePath("/admin");
  revalidatePath("/admin/imports");

  return {
    success: true,
    batchId,
    successCount: result.successCount,
    totalCount: result.totalCount,
    createdCodes: result.createdCodes,
    updatedCodes: result.updatedCodes,
    skippedCount: result.rows.filter((r) => r.status === "skipped").length,
    errors: result.errorLog.map((e) =>
      e.sourcePath ? `${e.sourcePath}: ${e.error}` : e.error
    ),
  };
}
