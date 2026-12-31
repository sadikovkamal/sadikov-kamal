import "server-only";

import { and, eq, getTableColumns, sql } from "drizzle-orm";
import { db } from "@/db";
import { importBatches, type ImportBatch, type ImportReportRow } from "@/db/schema";
import { parseBundle, type ParsedBundle } from "./parse";
import { validateBundle, type ValidationReport } from "./validate";
import { executeImport, ImportWriteError, type ExecuteRow, type ImageUploader } from "./execute";
import type { ImportMode } from "@/lib/imports/batches";
import type { ChunkProgress, RunSummary } from "./api-types";

export type { ChunkProgress, RunSummary };

/**
 * Chunked problem import.
 *
 * A Worker request has hard per-invocation limits (CPU time, memory,
 * 50 subrequests on the Free plan), and the old single-request import
 * spent all of them at once: KaTeX validation of the whole file, every R2
 * image upload and ~8 database round trips per problem. Now:
 *
 *  - the preview validates the file in slices (`validateSlice`);
 *  - `startChunkedImport` only records the run (no validation, no writes);
 *  - each `runImportChunk` call validates and writes ONE slice of at most
 *    CHUNK_LIMITS.maxProblems problems / maxImages new images, in one
 *    transaction that also advances the batch's `processed_count`;
 *  - the browser drives the loop and shows "N / total".
 *
 * A chunk is idempotent: it runs only when `from` equals the stored
 * `processed_count` (checked again under a row lock in the write
 * transaction), so a retried request after a lost response never writes
 * twice. A run that stops keeps what was written, shows as "qisman" with
 * the row it stopped at, and can be resumed or re-uploaded (external_id
 * upsert).
 */
export const CHUNK_LIMITS = {
  /** Problems written per request. */
  maxProblems: 50,
  /** New R2 uploads per request (each one is a subrequest). */
  maxImages: 20,
  /** R2 deletes of replaced images per request (subrequests too). */
  maxOrphanDeletes: 15,
  /** Problems validated per preview request (KaTeX is the CPU cost). */
  validateProblems: 50,
} as const;

export class ChunkError extends Error {}

const UNDONE_MESSAGE = "Bu import bekor qilingan";

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** End (exclusive) of the chunk that starts at `from`. */
export function chunkEnd(bundle: ParsedBundle, from: number): number {
  const total = bundle.problems.length;
  let images = new Set<string>();
  let to = from;
  while (to < total && to - from < CHUNK_LIMITS.maxProblems) {
    const p = bundle.problems[to]!;
    const next = new Set(images);
    for (const ref of [...p.imageRefs, ...p.solutionImageRefs, ...p.extraImageRefs]) {
      if (bundle.images.has(ref)) next.add(ref);
    }
    // A single problem always fits, however many images it has.
    if (to > from && next.size > CHUNK_LIMITS.maxImages) break;
    images = next;
    to++;
  }
  return to;
}

/** Preview slice: validation of problems [from, to). */
export async function validateSlice(
  bundle: ParsedBundle,
  ownerId: string,
  from: number
): Promise<{ to: number; validation: ValidationReport }> {
  const to = Math.min(bundle.problems.length, from + CHUNK_LIMITS.validateProblems);
  const validation = await validateBundle(bundle, ownerId, { from, to });
  return { to, validation };
}

/** Record a run; the chunks do the work. */
export async function startChunkedImport(p: {
  ownerId: string;
  storageKey: string;
  bundle: ParsedBundle;
  bundleSha: string;
  mode: ImportMode;
  filename: string | null;
}): Promise<{ batchId: string; total: number }> {
  const total = p.bundle.problems.length;
  const [row] = await db
    .insert(importBatches)
    .values({
      ownerId: p.ownerId,
      kind: "problems",
      filename: p.filename?.slice(0, 255) || null,
      mode: p.mode,
      status: "running",
      totalCount: total,
      processedCount: 0,
      nextRow: p.bundle.problems[0]?.sourcePath ?? null,
      storageKey: p.storageKey,
      uploadPrefix: `problems/imported/${Date.now()}`,
      bundleSha: p.bundleSha,
    })
    .returning({ id: importBatches.id });
  return { batchId: row!.id, total };
}

/** A run without its report, which grows with every chunk (see loadReport). */
export type ImportRun = Omit<ImportBatch, "report">;

export function progressOf(b: ImportRun): ChunkProgress {
  const total = b.totalCount ?? b.processedCount;
  return {
    processed: b.processedCount,
    total,
    done: b.status === "done",
    created: b.createdCount,
    updated: b.updatedCount,
    skipped: b.skippedCount,
  };
}

/** Kinds imported in chunks; the course import reuses this bookkeeping. */
export type ChunkedKind = "problems" | "courses";

const RUN_COLUMNS = (() => {
  const { report, ...rest } = getTableColumns(importBatches);
  void report;
  return rest;
})();

export async function loadRun(
  batchId: string,
  ownerId: string,
  kind: ChunkedKind = "problems"
): Promise<ImportRun> {
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) throw new ChunkError("Import topilmadi");
  const [b] = await db
    .select(RUN_COLUMNS)
    .from(importBatches)
    .where(and(eq(importBatches.id, batchId), eq(importBatches.ownerId, ownerId)))
    .limit(1);
  if (!b || b.kind !== kind || !b.storageKey || b.totalCount === null) {
    throw new ChunkError("Import topilmadi");
  }
  if (b.undoneAt) throw new ChunkError(UNDONE_MESSAGE);
  return b;
}

/** The per-row report of a run {@link loadRun} returned; read it once, at the end. */
export async function loadReport(batchId: string): Promise<ImportReportRow[]> {
  const [b] = await db
    .select({ report: importBatches.report })
    .from(importBatches)
    .where(eq(importBatches.id, batchId));
  return b?.report ?? [];
}

/** Mark the run stopped (keeps what was written). */
export async function markStopped(batchId: string, ownerId: string, error: string): Promise<void> {
  await db
    .update(importBatches)
    .set({ status: "partial", lastError: error.slice(0, 500), updatedAt: new Date() })
    .where(
      and(
        eq(importBatches.id, batchId),
        eq(importBatches.ownerId, ownerId),
        sql`${importBatches.status} <> 'done'`
      )
    );
}

const toReport = (r: ExecuteRow): ImportReportRow => ({
  row: r.sourcePath,
  externalId: r.externalId,
  code: r.code,
  status: r.status,
  error: r.error,
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Take the run's row lock inside the write transaction. Throws when the
 * run was undone meanwhile, or when this chunk is already written.
 */
export async function lockRun(tx: Tx, batchId: string, from: number): Promise<void> {
  // Same chunk twice at once: only the first one may write.
  const [locked] = await tx
    .select({ processed: importBatches.processedCount, undoneAt: importBatches.undoneAt })
    .from(importBatches)
    .where(eq(importBatches.id, batchId))
    .for("update");
  // Undone since loadRun(): writing now would leave rows the undo never saw.
  if (locked?.undoneAt) throw new ImportWriteError(UNDONE_MESSAGE);
  if (locked?.processed !== from) throw new Error("chunk already written");
}

/** Record a written chunk: progress, counts and its report rows. */
export async function advanceRun(
  tx: Tx,
  batchId: string,
  p: { to: number; total: number; nextRow: string | null; rows: ImportReportRow[] }
): Promise<void> {
  const n = (s: ImportReportRow["status"]) => p.rows.filter((r) => r.status === s).length;
  await tx
    .update(importBatches)
    .set({
      processedCount: p.to,
      report: sql`${importBatches.report} || ${JSON.stringify(p.rows)}::jsonb`,
      createdCount: sql`${importBatches.createdCount} + ${n("created")}`,
      updatedCount: sql`${importBatches.updatedCount} + ${n("updated")}`,
      skippedCount: sql`${importBatches.skippedCount} + ${n("skipped")}`,
      status: p.to >= p.total ? "done" : "running",
      nextRow: p.nextRow,
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(importBatches.id, batchId));
}

/**
 * Validate and write the chunk starting at `from`. Returns the progress;
 * a retried call for a chunk already written returns the current
 * progress without writing. Any failure marks the run "partial" and is
 * thrown as ChunkError.
 */
export async function runImportChunk(p: {
  ownerId: string;
  batchId: string;
  from: number;
  readZip: (storageKey: string) => Promise<Uint8Array>;
  upload?: ImageUploader;
}): Promise<ChunkProgress> {
  const { ownerId, batchId, from } = p;
  const batch = await loadRun(batchId, ownerId);
  if (batch.status === "done" || from < batch.processedCount) return progressOf(batch);
  if (from !== batch.processedCount) throw new ChunkError("Import tartibi buzildi, sahifani yangilang");

  try {
    const bytes = await p.readZip(batch.storageKey!);
    if ((await sha256Hex(bytes)) !== batch.bundleSha) {
      throw new ChunkError("Yuklangan fayl o'zgargan — arxivni qaytadan yuklang");
    }
    const bundle = await parseBundle(bytes);
    if (bundle.bundleErrors.length > 0) throw new ChunkError(bundle.bundleErrors[0]!);
    if (bundle.problems.length !== batch.totalCount) {
      throw new ChunkError("Arxivdagi masalalar soni o'zgargan");
    }
    const to = chunkEnd(bundle, from);
    const validation = await validateBundle(bundle, ownerId, { from, to });
    if (batch.mode === "all" && validation.errorCount > 0) {
      const bad = validation.problems.find((v) => v.status === "error")!;
      throw new ChunkError(`${bad.sourcePath}: ${bad.errors.join("; ")}`);
    }

    const total = batch.totalCount!;
    await executeImport({
      bundle,
      validation,
      uploadedBy: ownerId,
      upload: p.upload,
      importBatchId: batchId,
      uploadPrefix: batch.uploadPrefix!,
      stableImageNames: true,
      maxOrphanDeletes: CHUNK_LIMITS.maxOrphanDeletes,
      inTx: async (tx, rows) => {
        await lockRun(tx, batchId, from);
        await advanceRun(tx, batchId, {
          to,
          total,
          nextRow: to < total ? bundle.problems[to]!.sourcePath : null,
          rows: rows.map(toReport),
        });
      },
    });
    return progressOf(await loadRun(batchId, ownerId));
  } catch (e) {
    // A concurrent duplicate of this chunk already wrote it: not a failure.
    const fresh = await loadRun(batchId, ownerId).catch(() => null);
    if (fresh && fresh.processedCount > from) return progressOf(fresh);
    const known = e instanceof ChunkError || e instanceof ImportWriteError;
    const msg = known ? e.message : "Masalalarni yozib bo'lmadi";
    if (!known) console.error(`[import] chunk ${from} of ${batchId} failed`, e);
    await markStopped(batchId, ownerId, msg).catch(() => {});
    throw new ChunkError(msg);
  }
}

/** Resume a stopped run from where it stopped. */
export async function resumeRun(
  batchId: string,
  ownerId: string,
  kind: ChunkedKind = "problems"
): Promise<ChunkProgress> {
  const b = await loadRun(batchId, ownerId, kind);
  if (b.status === "partial") {
    await db
      .update(importBatches)
      .set({ status: "running", lastError: null, updatedAt: new Date() })
      .where(eq(importBatches.id, batchId));
  }
  return progressOf(b);
}

export async function runSummary(batchId: string, ownerId: string): Promise<RunSummary> {
  const b = await loadRun(batchId, ownerId);
  const rows = await loadReport(b.id);
  return {
    ...progressOf(b),
    createdCodes: rows.filter((r) => r.status === "created").map((r) => r.code!),
    updatedCodes: rows.filter((r) => r.status === "updated").map((r) => r.code!),
    errors: rows.filter((r) => r.status === "skipped").map((r) => `${r.row}: ${r.error ?? ""}`),
  };
}
