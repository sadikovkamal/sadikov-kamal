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
import type { ValidationReport } from "@/lib/import/validate";
import {
  ChunkError,
  markStopped,
  resumeRun,
  runImportChunk,
  runSummary,
  sha256Hex,
  startChunkedImport,
  validateSlice,
  type ChunkProgress,
  type RunSummary,
} from "@/lib/import/chunked";
import { getBatch, parseImportMode, type ImportMode } from "@/lib/imports/batches";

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
  /** SHA-256 of the ZIP: the import refuses a different file. */
  bundleSha: string;
  /** First problem (0-based) this slice validated. */
  from: number;
  /** Where the next slice starts; null after the last one. */
  next: number | null;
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

/**
 * Stage 1: parse the ZIP staged in R2 and validate ONE slice of its
 * problems (KaTeX checks are the CPU cost, so a whole file is never
 * validated in one request). The browser calls again with `next` until
 * it is null and merges the slices. No writes.
 */
export async function previewImportAction(
  storageKey: string,
  from = 0
): Promise<PreviewResult> {
  const ownerId = await requireWriteOwner();

  const read = await readStagedBundle(storageKey, ownerId);
  if ("error" in read) return read;

  const bundle = await parseBundle(read.bytes);
  const start = Math.max(0, Math.min(Math.trunc(from) || 0, bundle.problems.length));
  const { to, validation } = await validateSlice(bundle, ownerId, start);

  return {
    success: true,
    size: read.bytes.byteLength,
    bundleSha: await sha256Hex(read.bytes),
    from: start,
    next: to < bundle.problems.length ? to : null,
    validation,
    parsedSummary: {
      problemCount: bundle.problems.length,
      imageCount: bundle.images.size,
    },
  };
}

export type StartResult = { success: true; batchId: string; total: number } | { error: string };

/**
 * Stage 2a: record the run. The file must be the one the preview checked
 * (same SHA-256). Writes nothing but the batch row; the chunks do the work.
 */
export async function startImportAction(
  storageKey: string,
  opts: { mode?: ImportMode; filename?: string; bundleSha: string }
): Promise<StartResult> {
  const mode = parseImportMode(opts.mode);
  const ownerId = await requireWriteOwner();

  const read = await readStagedBundle(storageKey, ownerId);
  if ("error" in read) return read;
  const bundleSha = await sha256Hex(read.bytes);
  if (bundleSha !== opts.bundleSha) {
    return { error: "Fayl tekshiruvdan keyin o'zgargan — arxivni qaytadan tekshiring." };
  }
  const bundle = await parseBundle(read.bytes);
  if (bundle.bundleErrors.length > 0) {
    return {
      error: "Arxivda xatolik bor. Avval xatolarni tuzating, so'ng qaytadan urinib ko'ring.",
    };
  }
  if (bundle.problems.length === 0) return { error: "Arxivda hech qanday masala topilmadi" };

  const filename = opts.filename?.trim() || storageKey.split("/").pop() || null;
  const { batchId, total } = await startChunkedImport({
    ownerId,
    storageKey,
    bundle,
    bundleSha,
    mode,
    filename,
  });
  revalidatePath("/admin/imports");
  return { success: true, batchId, total };
}

export type ChunkResult = ({ success: true } & ChunkProgress) | { error: string };

/** Stage 2b: validate + write the chunk that starts at `from`. */
export async function importChunkAction(batchId: string, from: number): Promise<ChunkResult> {
  const ownerId = await requireWriteOwner();
  try {
    const progress = await runImportChunk({
      ownerId,
      batchId,
      from: Math.max(0, Math.trunc(from) || 0),
      readZip: async (key) => {
        const read = await readStagedBundle(key, ownerId);
        if ("error" in read) throw new ChunkError(read.error);
        return read.bytes;
      },
    });
    return { success: true, ...progress };
  } catch (e) {
    if (e instanceof ChunkError) return { error: e.message };
    throw e;
  }
}

/** The browser gave up (network / server errors): mark the run "qisman". */
export async function stopImportAction(batchId: string, reason: string): Promise<void> {
  const ownerId = await requireWriteOwner();
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) return;
  await markStopped(batchId, ownerId, String(reason || "To'xtatildi").slice(0, 300));
  revalidatePath("/admin/imports");
}

/** Where a run stands (resume after a stop). */
export async function resumeImportAction(
  batchId: string
): Promise<({ success: true } & ChunkProgress) | { error: string }> {
  const ownerId = await requireWriteOwner();
  try {
    return { success: true, ...(await resumeRun(batchId, ownerId)) };
  } catch (e) {
    if (e instanceof ChunkError) return { error: e.message };
    throw e;
  }
}

export type FinishResult = ({ success: true; batchId: string } & RunSummary) | { error: string };

/** Stage 2c: the result of the run; drops the staged ZIP once complete. */
export async function finishImportAction(batchId: string): Promise<FinishResult> {
  const ownerId = await requireWriteOwner();
  let summary: RunSummary;
  try {
    summary = await runSummary(batchId, ownerId);
  } catch (e) {
    if (e instanceof ChunkError) return { error: e.message };
    throw e;
  }
  if (summary.done) {
    const batch = await getBatch(batchId, ownerId);
    // Best effort: the `imports/` lifecycle rule sweeps anything left.
    if (batch?.storageKey) await deleteFile(batch.storageKey).catch(() => {});
  }
  // Problem counts per source / topic and the dashboard change too.
  revalidatePath("/admin/problems");
  revalidatePath("/admin/sources");
  revalidatePath("/admin/topics");
  revalidatePath("/admin");
  revalidatePath("/admin/imports");
  return { success: true, batchId, ...summary };
}
