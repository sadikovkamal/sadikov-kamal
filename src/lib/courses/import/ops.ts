import "server-only";

import { ChunkError, loadReport, loadRun, progressOf, resumeRun, sha256Hex } from "@/lib/import/chunked";
import { readStagedBundle } from "@/lib/import/ops";
import { deleteFile } from "@/lib/storage/r2";
import { parseCourseBundle } from "./bundle";
import { previewCourseBundle, runCourseChunk, startCourseImport } from "./run";
import type { ChunkResult, CourseFinishResult, CoursePreviewResult, ImportMode, ResumeResult, StartResult } from "./api-types";

/** The steps of POST /api/admin/course-import, on the ZIP staged in R2. */

/** Rule violations become `{ error }`; anything else is a 500. */
async function guard<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ChunkError) return { error: e.message };
    throw e;
  }
}

async function readZip(storageKey: string, ownerId: string): Promise<Uint8Array> {
  const read = await readStagedBundle(storageKey, ownerId);
  if ("error" in read) throw new ChunkError(read.error);
  return read.bytes;
}

export const previewCourses = (ownerId: string, storageKey: string, from: number): Promise<CoursePreviewResult> =>
  guard(async () => {
    const bytes = await readZip(storageKey, ownerId);
    const preview = await previewCourseBundle(await parseCourseBundle(bytes), ownerId, from);
    return { success: true as const, bundleSha: await sha256Hex(bytes), ...preview };
  });

export const startCourses = (
  ownerId: string,
  storageKey: string,
  opts: { mode: ImportMode; filename?: string; bundleSha: string }
): Promise<StartResult> =>
  guard(async () => {
    const bytes = await readZip(storageKey, ownerId);
    const bundleSha = await sha256Hex(bytes);
    if (bundleSha !== opts.bundleSha) {
      throw new ChunkError("Fayl tekshiruvdan keyin o'zgargan — arxivni qaytadan tekshiring.");
    }
    const run = await startCourseImport({
      ownerId,
      storageKey,
      bundle: await parseCourseBundle(bytes),
      bundleSha,
      mode: opts.mode,
      filename: opts.filename?.trim() || null,
    });
    return { success: true as const, ...run };
  });

export const courseChunk = (ownerId: string, batchId: string, from: number): Promise<ChunkResult> =>
  guard(async () => ({
    success: true as const,
    ...(await runCourseChunk({ ownerId, batchId, from, readZip: (key) => readZip(key, ownerId) })),
  }));

export const resumeCourses = (ownerId: string, batchId: string): Promise<ResumeResult> =>
  guard(async () => ({ success: true as const, ...(await resumeRun(batchId, ownerId, "courses")) }));

/** The result of the run; drops the staged ZIP once complete. */
export const finishCourses = (ownerId: string, batchId: string): Promise<CourseFinishResult> =>
  guard(async () => {
    const batch = await loadRun(batchId, ownerId, "courses");
    const progress = progressOf(batch);
    // Best effort: the `imports/` lifecycle rule sweeps anything left.
    if (progress.done && batch.storageKey) await deleteFile(batch.storageKey).catch(() => {});
    return {
      success: true as const,
      batchId,
      ...progress,
      errors: (await loadReport(batchId)).filter((r) => r.status === "skipped").map((r) => `${r.row}: ${r.error ?? ""}`),
    };
  });
