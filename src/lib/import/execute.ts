import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  problems,
  problemTopics,
  problemAgeCategories,
  images,
  problemSolutions,
} from "@/db/schema";
import { uploadFile } from "@/lib/storage/r2";
import { toImageRef } from "@/lib/storage/image-ref";
import { formatProblemCode } from "@/lib/problems/codes";
import { unreferencedKeys } from "@/lib/problems/mutations";
import { cleanupOrphans } from "@/lib/problems/orphans";
import type { ParsedBundle } from "./parse";
import type { ValidationReport } from "./validate";
import { BUNDLE_LIMITS } from "./schema";

interface ExecuteErrorEntry {
  index: number;
  sourcePath: string;
  error: string;
}

/** One line of the import report (CSV): what happened to each problem. */
export interface ExecuteRow {
  index: number;
  sourcePath: string;
  externalId: string | null;
  /** P-code of the created/updated problem; null when skipped. */
  code: string | null;
  status: "created" | "updated" | "skipped";
  error: string | null;
}

export interface ExecuteResult {
  /** Created + updated. */
  successCount: number;
  totalCount: number;
  /** Codes of the newly created problems, in import order (e.g. ["P0000123", "P0000124"]). */
  createdCodes: string[];
  /** Codes of the problems rewritten through their `external_id`. */
  updatedCodes: string[];
  rows: ExecuteRow[];
  errorLog: ExecuteErrorEntry[];
}

interface UploadedImage {
  storageKey: string;
  sizeBytes: number;
  mimeType: string;
}

/**
 * Stores one image under `prefix`; R2 in production, a stub in smokes.
 * `name` (when given) is a stable per-image file name so a retried chunk
 * overwrites the same key instead of leaving a second copy.
 */
export type ImageUploader = (
  bytes: Uint8Array,
  prefix: string,
  name?: string
) => Promise<UploadedImage>;

export const r2Uploader: ImageUploader = (bytes, prefix, name) =>
  uploadFile({
    file: bytes,
    prefix,
    name,
    // Same per-image cap as the editor (the validator already
    // rejected anything larger): print embeds these in memory.
    maxBytes: BUNDLE_LIMITS.maxImageBytes,
    // SVG arrives already sanitized by parseBundle (v3).
    allowSvg: true,
  });

/** Every `r2:<key>` an markdown text references. */
function r2Keys(md: string | null | undefined): string[] {
  if (!md) return [];
  return [...md.matchAll(/\]\(\s*r2:([^)\s]+)/g)].map((m) => m[1]!);
}

/** Stable key name for an image of the bundle: hash of its ZIP path. */
async function imageKeyName(filename: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(filename));
  let bin = "";
  for (const b of new Uint8Array(digest).slice(0, 12)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Execute an already-validated import (or one chunk of it).
 *
 * Preconditions enforced by the caller:
 *  - `validation.bundleErrors` is empty.
 *  - in mode "all", every problem has `status === "ok"`; in mode "skip"
 *    the others are reported as skipped.
 *
 * With those in place, this function:
 *  1. Uploads each image the problems use to R2 once under `uploadPrefix`
 *     (a PERMANENT prefix under `problems/imported/` — NOT `imports/`,
 *     which the lifecycle rule auto-expires after a day). With
 *     `stableImageNames` every image gets a key derived from its ZIP
 *     path, so a retried chunk overwrites instead of duplicating.
 *  2. Writes every problem in ONE transaction with a fixed number of
 *     statements (multi-row inserts, one UPDATE … FROM for upserts): the
 *     cost no longer grows by ~8 database round trips per problem.
 *     Creates get consecutive `P#######` codes under the code lock;
 *     problems whose `external_id` the owner already has are rewritten in
 *     place (P-code kept). Image refs become the portable `r2:<key>` form.
 *  3. After the commit, deletes from R2 the old images updated problems
 *     no longer use (at most `maxOrphanDeletes`; the rest are logged).
 *
 * A problem whose images failed to upload is SKIPPED (reported) rather
 * than written with a broken reference. If the write transaction fails,
 * nothing of this call is written and the error is thrown.
 *
 * `inTx` runs inside the same transaction after the writes (the chunked
 * importer records its progress there, atomically with the rows).
 */
export async function executeImport(params: {
  bundle: ParsedBundle;
  validation: ValidationReport;
  uploadedBy: string;
  /** Injected in smokes; defaults to R2. */
  upload?: ImageUploader;
  /** Set on every problem this run creates (undo). */
  importBatchId?: string | null;
  /** R2 folder for the images; defaults to `problems/imported/<now>`. */
  uploadPrefix?: string;
  /** Key images by their ZIP path (idempotent retries). */
  stableImageNames?: boolean;
  /** Cap on R2 deletes after the commit (subrequest budget). */
  maxOrphanDeletes?: number;
  inTx?: (tx: Tx, rows: ExecuteRow[]) => Promise<void>;
}): Promise<ExecuteResult> {
  const {
    bundle,
    validation,
    uploadedBy,
    upload = r2Uploader,
    importBatchId = null,
    uploadPrefix = `problems/imported/${Date.now()}`,
    stableImageNames = false,
    maxOrphanDeletes = Infinity,
    inTx,
  } = params;
  const errorLog: ExecuteErrorEntry[] = [];
  const rows: ExecuteRow[] = [];
  const skip = (
    v: { index: number; sourcePath: string; externalId: string | null },
    error: string
  ) => {
    errorLog.push({ index: v.index, sourcePath: v.sourcePath, error });
    rows.push({
      index: v.index,
      sourcePath: v.sourcePath,
      externalId: v.externalId,
      code: null,
      status: "skipped",
      error,
    });
  };

  const parsedByIndex = new Map(bundle.problems.map((p) => [p.index, p]));
  const okProblems = validation.problems.filter((v) => v.status === "ok" && v.resolved);

  // 1. Upload the images these problems use, six at a time.
  //
  //    CRITICAL: these are the problem images themselves — they must live
  //    forever, so never under `imports/` (lifecycle-expired staging).
  const used = new Set<string>();
  for (const v of okProblems) {
    const p = parsedByIndex.get(v.index);
    if (!p) continue;
    for (const ref of [...p.imageRefs, ...p.solutionImageRefs, ...p.extraImageRefs]) {
      if (bundle.images.has(ref)) used.add(ref);
    }
  }
  const imageUrlByFilename = new Map<string, UploadedImage & { originalFilename: string }>();
  const UPLOAD_CONCURRENCY = 6;
  await runWithConcurrency([...used], UPLOAD_CONCURRENCY, async (filename) => {
    try {
      const name = stableImageNames ? await imageKeyName(filename) : undefined;
      const uploaded = await upload(bundle.images.get(filename)!, uploadPrefix, name);
      imageUrlByFilename.set(filename, { ...uploaded, originalFilename: filename });
    } catch (e) {
      // Storage errors carry bucket names / request ids — log them,
      // show the teacher a generic line.
      console.error(`[import] image upload failed: images/${filename}`, e);
      errorLog.push({ index: 0, sourcePath: `images/${filename}`, error: "Rasmni saqlab bo'lmadi" });
    }
  });

  // 2. Prepare every row in memory.
  interface Item {
    v: (typeof okProblems)[number];
    bodyMd: string;
    answerMd: string | null;
    originalMd: string | null;
    originalLang: string | null;
    level: number | null;
    sourceId: string | null;
    topicIds: string[];
    ageCategoryIds: string[];
    solutionRows: { bodyMd: string; position: number }[];
    imageRows: {
      storageKey: string;
      originalFilename: string;
      altText: null;
      sizeBytes: number;
      mimeType: string;
    }[];
  }
  const items: Item[] = [];
  for (const v of validation.problems) {
    if (v.status !== "ok" || !v.resolved) {
      skip(v, v.errors.join("; ") || "Tekshiruv xatosi");
      continue;
    }
    const parsed = parsedByIndex.get(v.index);
    if (!parsed) {
      skip(v, "Ichki xatolik: masala topilmadi");
      continue;
    }
    // An image that failed to upload would leave a permanently broken
    // `images/foo.png` ref with no `images` row: skip the problem instead.
    const missingImages = [
      ...parsed.imageRefs,
      ...parsed.solutionImageRefs,
      ...parsed.extraImageRefs,
    ].filter((ref) => !imageUrlByFilename.has(ref));
    if (missingImages.length > 0) {
      skip(
        v,
        `Rasm(lar) yuklanmadi, masala o'tkazib yuborildi: ${missingImages
          .map((r) => `images/${r}`)
          .join(", ")}`
      );
      continue;
    }
    // Relative `images/foo.png` refs → PORTABLE `r2:<storageKey>` (see
    // lib/storage/image-ref.ts); the URL is rebuilt at render time.
    const rewrite = (md: string): string =>
      md.replace(/!\[([^\]]*)\]\(images\/([^)]+)\)/g, (_, alt: string, ref: string) => {
        const img = imageUrlByFilename.get(ref);
        return img ? `![${alt}](${toImageRef(img.storageKey)})` : `![${alt}](images/${ref})`;
      });
    const originalMd = parsed.originalMd ? rewrite(parsed.originalMd) : null;
    items.push({
      v,
      bodyMd: rewrite(parsed.bodyMd),
      answerMd: parsed.answerMd ? rewrite(parsed.answerMd) : null,
      originalMd,
      originalLang: originalMd ? (v.frontmatter?.original_lang ?? null) : null,
      level: v.frontmatter?.level ?? null,
      sourceId: v.resolved.sourceId,
      topicIds: v.resolved.topicIds,
      ageCategoryIds: v.resolved.ageCategoryIds,
      solutionRows: parsed.solutionsMd.map((md, position) => ({ bodyMd: rewrite(md), position })),
      // Body images get an `images` row (what the editor and the R2
      // cleanup look at). Solution / `# Javob` / `# Asl matn` images are
      // tracked only through their `r2:` refs (unreferencedKeys scans them).
      imageRows: parsed.imageRefs.flatMap((ref) => {
        const img = imageUrlByFilename.get(ref)!;
        return [
          {
            storageKey: img.storageKey,
            originalFilename: img.originalFilename,
            altText: null,
            sizeBytes: img.sizeBytes,
            mimeType: img.mimeType,
          },
        ];
      }),
    });
  }

  // 3. One transaction, a fixed number of statements.
  let orphans: string[] = [];
  const written: ExecuteRow[] = [];
  try {
    orphans = await db.transaction(async (tx) => {
      const updates = items.filter((i) => i.v.action === "update" && i.v.existing);
      const creates = items.filter((i) => !(i.v.action === "update" && i.v.existing));
      const problemIdOf = new Map<Item, string>();
      let oldKeys: string[] = [];

      if (updates.length) {
        const ids = updates.map((u) => u.v.existing!.id);
        const current = await tx
          .select({
            id: problems.id,
            bodyMd: problems.bodyMd,
            answerMd: problems.answerMd,
            originalMd: problems.originalMd,
          })
          .from(problems)
          .where(and(inArray(problems.id, ids), eq(problems.createdBy, uploadedBy)))
          .for("update");
        if (current.length !== new Set(ids).size) throw new Error("update target vanished");
        const oldImages = await tx
          .select({ storageKey: images.storageKey })
          .from(images)
          .where(inArray(images.problemId, ids));
        const oldSolutions = await tx
          .select({ bodyMd: problemSolutions.bodyMd })
          .from(problemSolutions)
          .where(inArray(problemSolutions.problemId, ids));
        oldKeys = [
          ...oldImages.map((r) => r.storageKey),
          ...current.flatMap((r) => [...r2Keys(r.bodyMd), ...r2Keys(r.answerMd), ...r2Keys(r.originalMd)]),
          ...oldSolutions.flatMap((r) => r2Keys(r.bodyMd)),
        ];
        const values = updates.map((u) => ({
          id: u.v.existing!.id,
          body_md: u.bodyMd,
          answer_md: u.answerMd,
          original_md: u.originalMd,
          original_lang: u.originalLang,
          source_id: u.sourceId,
          level: u.level,
        }));
        await tx.execute(sql`
          UPDATE problems p SET
            body_md = v.body_md, answer_md = v.answer_md, original_md = v.original_md,
            original_lang = v.original_lang, source_id = v.source_id, level = v.level,
            updated_at = now()
          FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb)
            AS v(id uuid, body_md text, answer_md text, original_md text,
                 original_lang text, source_id uuid, level integer)
          WHERE p.id = v.id AND p.created_by = ${uploadedBy}
        `);
        // Links, solutions and images are replaced wholesale.
        await tx.delete(problemTopics).where(inArray(problemTopics.problemId, ids));
        await tx.delete(problemAgeCategories).where(inArray(problemAgeCategories.problemId, ids));
        await tx.delete(problemSolutions).where(inArray(problemSolutions.problemId, ids));
        await tx.delete(images).where(inArray(images.problemId, ids));
        for (const u of updates) problemIdOf.set(u, u.v.existing!.id);
      }

      const codeOf = new Map<Item, string>();
      if (creates.length) {
        // The advisory lock serializes code minting with concurrent
        // creators until this transaction ends.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('problems.code'))`);
        const [maxRow] = await tx
          .select({
            maxSeq: sql<number | null>`max(substr(${problems.code}, 2)::bigint)::float8`,
          })
          .from(problems)
          .where(sql`${problems.code} ~ '^P[0-9]+$'`);
        const first = (maxRow?.maxSeq ?? 0) + 1;
        creates.forEach((c, i) => codeOf.set(c, formatProblemCode(first + i)));
        const inserted = await tx
          .insert(problems)
          .values(
            creates.map((c) => ({
              code: codeOf.get(c)!,
              bodyMd: c.bodyMd,
              sourceId: c.sourceId,
              createdBy: uploadedBy,
              metadata: {},
              externalId: c.v.externalId,
              level: c.level,
              importBatchId,
              answerMd: c.answerMd,
              originalMd: c.originalMd,
              originalLang: c.originalLang,
            }))
          )
          .returning({ id: problems.id, code: problems.code });
        const idByCode = new Map(inserted.map((r) => [r.code, r.id]));
        for (const c of creates) {
          const id = idByCode.get(codeOf.get(c)!);
          if (!id) throw new Error("Problem insert returned no row");
          problemIdOf.set(c, id);
        }
      }

      const topicRows = items.flatMap((i) => i.topicIds.map((topicId) => ({ problemId: problemIdOf.get(i)!, topicId })));
      const ageRows = items.flatMap((i) =>
        i.ageCategoryIds.map((ageCategoryId) => ({ problemId: problemIdOf.get(i)!, ageCategoryId }))
      );
      const solutionRows = items.flatMap((i) => i.solutionRows.map((r) => ({ ...r, problemId: problemIdOf.get(i)! })));
      const imageRows = items.flatMap((i) => i.imageRows.map((r) => ({ ...r, problemId: problemIdOf.get(i)! })));
      if (topicRows.length) await tx.insert(problemTopics).values(topicRows);
      if (ageRows.length) await tx.insert(problemAgeCategories).values(ageRows);
      if (solutionRows.length) await tx.insert(problemSolutions).values(solutionRows);
      if (imageRows.length) await tx.insert(images).values(imageRows);

      for (const i of items) {
        const isUpdate = i.v.action === "update" && !!i.v.existing;
        written.push({
          index: i.v.index,
          sourcePath: i.v.sourcePath,
          externalId: i.v.externalId,
          code: isUpdate ? i.v.existing!.code : codeOf.get(i)!,
          status: isUpdate ? "updated" : "created",
          error: null,
        });
      }
      const all = [...rows, ...written].sort((a, b) => a.index - b.index);
      if (inTx) await inTx(tx, all);
      // Old images the new versions no longer use (and nothing else
      // references) go from R2 once the transaction commits.
      return unreferencedKeys(tx, oldKeys);
    });
  } catch (e) {
    // `inTx` refused the write with a message of its own.
    if (e instanceof ImportWriteError) throw e;
    // A parallel import may have taken the same external_id meanwhile.
    const unique = /23505|unique/i.test(e instanceof Error ? e.message : String(e));
    console.error("[import] write failed", e);
    throw new ImportWriteError(
      unique ? "external_id band (boshqa import bir vaqtda yozgan)" : "Masalalarni saqlab bo'lmadi"
    );
  }

  if (orphans.length > maxOrphanDeletes) {
    console.warn(`[import] ${orphans.length - maxOrphanDeletes} old image(s) left in R2:`, orphans.slice(maxOrphanDeletes));
  }
  await cleanupOrphans(orphans.slice(0, maxOrphanDeletes));

  rows.push(...written);
  rows.sort((a, b) => a.index - b.index);
  return {
    successCount: written.length,
    totalCount: validation.problems.length,
    createdCodes: written.filter((r) => r.status === "created").map((r) => r.code!),
    updatedCodes: written.filter((r) => r.status === "updated").map((r) => r.code!),
    rows,
    errorLog,
  };
}

/** The write transaction failed: nothing of the call was written. */
export class ImportWriteError extends Error {}

/**
 * Run `worker` over `items` with at most `limit` running in parallel.
 * Returns after every item has been visited (errors are swallowed by the
 * caller's try/catch inside `worker`). Order of completion is not
 * preserved, but the result is collected by side effect via `worker` so
 * that doesn't matter here.
 */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const workers: Promise<void>[] = [];
  const next = async (): Promise<void> => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      await worker(items[i]!);
    }
  };
  for (let w = 0; w < Math.min(limit, items.length); w++) {
    workers.push(next());
  }
  await Promise.all(workers);
}
