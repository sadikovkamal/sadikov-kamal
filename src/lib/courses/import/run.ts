import "server-only";

import { db } from "@/db";
import { importBatches, type ImportReportRow } from "@/db/schema";
import {
  advanceRun,
  ChunkError,
  loadRun,
  lockRun,
  markStopped,
  progressOf,
  sha256Hex,
  type ChunkProgress,
} from "@/lib/import/chunked";
import { ImportWriteError, r2Uploader, runWithConcurrency, type ImageUploader } from "@/lib/import/execute";
import type { ImportMode } from "@/lib/imports/batches";
import { cleanupOrphans } from "@/lib/problems/orphans";
import { ProblemRuleError } from "@/lib/problems/mutations";
import { TestRuleError } from "@/lib/tests/validate";
import { parseCourseBundle, type CourseBundle } from "./bundle";
import { contentName, knownImageKeys, prepareUnits, type Prepared } from "./validate";
import { writeUnit } from "./write";
import type { CoursePreviewSuccess, UnitView } from "./api-types";

/**
 * Course ZIP import, in the same small steps as the problems import
 * (src/lib/import/chunked.ts, whose run bookkeeping it shares): the run is
 * a row of import_batches, every request writes ONE file of the ZIP in one
 * transaction that also advances `processed_count`, and a repeated or
 * resumed request can't write twice.
 */

/** Files checked per preview request (KaTeX is the CPU cost). */
const PREVIEW_UNITS = 10;
/** R2 deletes of replaced images per request (each is a subrequest). */
const MAX_ORPHAN_DELETES = 15;

/** Preview of the files [from, …): what each would do, or why it can't. */
export async function previewCourseBundle(
  bundle: CourseBundle,
  ownerId: string,
  from: number
): Promise<Omit<CoursePreviewSuccess, "success" | "bundleSha">> {
  const total = bundle.units.length;
  const start = Math.max(0, Math.min(Math.trunc(from) || 0, total));
  const to = Math.min(total, start + PREVIEW_UNITS);
  const { prepared, missingRefs } = await prepareUnits(db, bundle, ownerId, { from: start, to });
  return {
    total,
    from: start,
    next: to < total ? to : null,
    units: prepared.map((p) => p.view),
    bundleErrors: bundle.bundleErrors,
    bundleWarnings: bundle.warnings,
    missingRefs,
  };
}

const firstError = (v: UnitView) => `${v.path}: ${v.errors.join("; ")}`;

/**
 * Record a run. In mode "all" a single error anywhere in the ZIP stops it
 * here (formulas, checked by the preview, are checked again file by file).
 */
export async function startCourseImport(p: {
  ownerId: string;
  storageKey: string;
  bundle: CourseBundle;
  bundleSha: string;
  mode: ImportMode;
  filename: string | null;
}): Promise<{ batchId: string; total: number }> {
  const { bundle, ownerId } = p;
  if (bundle.bundleErrors.length) throw new ChunkError(bundle.bundleErrors[0]!);
  const total = bundle.units.length;
  let ok = 0;
  for (let from = 0; from < total; from += 40) {
    const { prepared } = await prepareUnits(db, bundle, ownerId, { from, to: from + 40 }, { math: false });
    const bad = prepared.find((x) => x.view.status === "error");
    if (bad && p.mode === "all") throw new ChunkError(firstError(bad.view));
    ok += prepared.filter((x) => x.view.status === "ok").length;
  }
  if (ok === 0) throw new ChunkError("Arxivda import qilsa bo'ladigan fayl yo'q");
  const [row] = await db
    .insert(importBatches)
    .values({
      ownerId,
      kind: "courses",
      filename: p.filename?.slice(0, 255) || null,
      mode: p.mode,
      status: "running",
      totalCount: total,
      processedCount: 0,
      nextRow: bundle.units[0]!.path,
      storageKey: p.storageKey,
      uploadPrefix: `courses/imported/${Date.now()}`,
      bundleSha: p.bundleSha,
    })
    .returning({ id: importBatches.id });
  return { batchId: row!.id, total };
}

/** Upload the unit's new images; unchanged ones keep their stored key. */
async function uploadImages(p: Prepared, prefix: string, upload: ImageUploader): Promise<Map<string, string>> {
  const keys = await knownImageKeys(p);
  const fresh = [...p.images.images].filter(([file]) => !keys.has(file));
  let failed: string | null = null;
  await runWithConcurrency(fresh, 6, async ([file, bytes]) => {
    try {
      keys.set(file, (await upload(bytes, prefix, await contentName(bytes))).storageKey);
    } catch (e) {
      console.error(`[course import] image upload failed: images/${file}`, e);
      failed = file;
    }
  });
  if (failed) throw new ChunkError(`images/${failed}: rasmni saqlab bo'lmadi`);
  return keys;
}

/**
 * Validate and write the file at `from`. A repeated call for a file
 * already written returns the current progress. A failure marks the run
 * "partial" and is thrown as ChunkError.
 */
export async function runCourseChunk(p: {
  ownerId: string;
  batchId: string;
  from: number;
  readZip: (storageKey: string) => Promise<Uint8Array>;
  upload?: ImageUploader;
}): Promise<ChunkProgress> {
  const { ownerId, batchId, from, upload = r2Uploader } = p;
  const batch = await loadRun(batchId, ownerId, "courses");
  if (batch.status === "done" || from < batch.processedCount) return progressOf(batch);
  if (from !== batch.processedCount) throw new ChunkError("Import tartibi buzildi, sahifani yangilang");

  let path = "";
  try {
    const bytes = await p.readZip(batch.storageKey!);
    if ((await sha256Hex(bytes)) !== batch.bundleSha) {
      throw new ChunkError("Yuklangan fayl o'zgargan — arxivni qaytadan yuklang");
    }
    const bundle = await parseCourseBundle(bytes);
    if (bundle.bundleErrors.length > 0) throw new ChunkError(bundle.bundleErrors[0]!);
    const total = batch.totalCount!;
    if (bundle.units.length !== total) throw new ChunkError("Arxivdagi fayllar soni o'zgargan");
    path = bundle.units[from]!.path;

    const { prepared } = await prepareUnits(db, bundle, ownerId, { from, to: from + 1 });
    const unit = prepared[0]!;
    const { view } = unit;
    if (view.status === "error" && batch.mode === "all") throw new ChunkError(firstError(view));
    const imageKeys = view.status === "ok" ? await uploadImages(unit, batch.uploadPrefix!, upload) : new Map<string, string>();

    const orphanKeys = await db.transaction(async (tx) => {
      await lockRun(tx, batchId, from);
      const skipped: ImportReportRow = { row: path, externalId: view.id, code: null, status: "skipped", error: view.errors.join("; ") };
      const res =
        view.status === "ok"
          ? await writeUnit(tx, unit, { ownerId, batchId, imageKeys })
          : { rows: [skipped], orphanKeys: [] };
      await advanceRun(tx, batchId, { to: from + 1, total, nextRow: bundle.units[from + 1]?.path ?? null, rows: res.rows });
      return res.orphanKeys;
    });
    if (orphanKeys.length > MAX_ORPHAN_DELETES) {
      console.warn(`[course import] ${orphanKeys.length - MAX_ORPHAN_DELETES} old image(s) left in R2:`, orphanKeys.slice(MAX_ORPHAN_DELETES));
    }
    await cleanupOrphans(orphanKeys.slice(0, MAX_ORPHAN_DELETES));
    return progressOf(await loadRun(batchId, ownerId, "courses"));
  } catch (e) {
    // A concurrent duplicate of this request already wrote it: not a failure.
    const fresh = await loadRun(batchId, ownerId, "courses").catch(() => null);
    if (fresh && fresh.processedCount > from) return progressOf(fresh);
    const rule = e instanceof TestRuleError || e instanceof ProblemRuleError;
    const known = rule || e instanceof ChunkError || e instanceof ImportWriteError;
    const msg = known ? (rule ? `${path}: ${e.message}` : e.message) : `${path || "Fayl"}: yozib bo'lmadi`;
    if (!known) console.error(`[course import] file ${from} of ${batchId} failed`, e);
    await markStopped(batchId, ownerId, msg).catch(() => {});
    throw new ChunkError(msg);
  }
}
