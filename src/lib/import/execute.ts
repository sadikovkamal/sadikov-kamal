import "server-only";

import { sql } from "drizzle-orm";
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
import type { ParsedBundle } from "./parse";
import type { ValidationReport } from "./validate";
import { BUNDLE_LIMITS } from "./schema";

export interface ExecuteErrorEntry {
  index: number;
  sourcePath: string;
  error: string;
}

export interface ExecuteResult {
  successCount: number;
  totalCount: number;
  /** Codes of the newly created problems, in import order (e.g. ["P0000123", "P0000124"]). */
  createdCodes: string[];
  errorLog: ExecuteErrorEntry[];
}

/**
 * Execute an already-validated v2 import.
 *
 * Preconditions enforced by the caller (`executeImportAction`):
 *  - `validation.bundleErrors` is empty.
 *  - `validation.errorCount === 0` (every problem has `status === "ok"`).
 *
 * With those in place, this function:
 *  1. Uploads each referenced image to R2 once under
 *     `problems/imported/{timestamp}/` (a PERMANENT prefix — NOT `imports/`,
 *     which the lifecycle rule auto-expires after a day).
 *  2. For each problem, runs a transaction that inserts the `problems`
 *     row (auto-assigning a `P#######` code), the topic/age junction
 *     rows, and the single image row. Image markdown refs in `body_md`
 *     are rewritten to the PORTABLE `r2:<storageKey>` form (resolved to an
 *     absolute URL at render time — see lib/storage/image-ref.ts).
 *
 * If any of a problem's images failed to upload in step 1, the problem is
 * SKIPPED (logged to `errorLog`) rather than inserted with a broken image
 * reference and no `images` row.
 *
 * No taxonomy auto-creation, no manifest, no dedup — those features
 * were removed when the format moved to explicit stable codes.
 */
export async function executeImport(params: {
  bundle: ParsedBundle;
  validation: ValidationReport;
  uploadedBy: string;
}): Promise<ExecuteResult> {
  const { bundle, validation, uploadedBy } = params;
  const errorLog: ExecuteErrorEntry[] = [];
  const createdCodes: string[] = [];
  let successCount = 0;

  // 1. Upload all images to a PERMANENT prefix under `problems/`.
  //
  //    CRITICAL: these are the problem images themselves — they must live
  //    forever. They must NOT go under `imports/`: that prefix is the
  //    browser-direct ZIP staging area, and the R2 lifecycle rule
  //    (docs/r2-setup.md) deletes everything under `imports/` one
  //    day after upload. Storing problem images there meant every imported
  //    image silently vanished ~24h later (broken `<img>`, DB row intact).
  //    `problems/imported/{timestamp}` keeps them with the rest of the
  //    permanent problem assets and clear of the expiring staging prefix.
  //
  //    The timestamp folder is random enough to avoid collisions and easy
  //    to spot in R2. Uploads run with bounded concurrency: pure-sequential
  //    burns the whole bundle's seconds in network RTT, but unbounded
  //    `Promise.all` can saturate the function's open-socket budget on
  //    200-problem bundles. Six in flight at once is the well-known sweet
  //    spot for S3-like APIs.
  const uploadPrefix = `problems/imported/${Date.now()}`;
  interface UploadedImage {
    storageKey: string;
    publicUrl: string;
    sizeBytes: number;
    mimeType: string;
    originalFilename: string;
  }
  const imageUrlByFilename = new Map<string, UploadedImage>();

  const UPLOAD_CONCURRENCY = 6;
  const entries = Array.from(bundle.images.entries());
  await runWithConcurrency(entries, UPLOAD_CONCURRENCY, async ([filename, bytes]) => {
    try {
      const uploaded = await uploadFile({
        file: bytes,
        prefix: uploadPrefix,
        // Same per-image cap as the editor (the validator already
        // rejected anything larger): print embeds these in memory.
        maxBytes: BUNDLE_LIMITS.maxImageBytes,
      });
      imageUrlByFilename.set(filename, {
        ...uploaded,
        originalFilename: filename,
      });
    } catch (e) {
      // Storage errors carry bucket names / request ids — log them,
      // show the teacher a generic line.
      console.error(`[import] image upload failed: images/${filename}`, e);
      errorLog.push({
        index: 0,
        sourcePath: `images/${filename}`,
        error: "Rasmni saqlab bo'lmadi",
      });
    }
  });

  // 2. Insert each problem in its own transaction. Validation already
  //    rejected anything that wasn't ok, so we skip non-ok entries
  //    defensively but they shouldn't appear.
  for (const v of validation.problems) {
    if (v.status !== "ok" || !v.resolved) {
      errorLog.push({
        index: v.index,
        sourcePath: v.sourcePath,
        error: v.errors.join("; ") || "Tekshiruv xatosi",
      });
      continue;
    }

    const parsed = bundle.problems.find((p) => p.index === v.index);
    if (!parsed) {
      errorLog.push({
        index: v.index,
        sourcePath: v.sourcePath,
        error: "Ichki xatolik: masala topilmadi",
      });
      continue;
    }

    const { sourceId, ageCategoryIds, topicIds } = v.resolved;

    // Guard: if any referenced image failed to upload in step 1, its
    // filename is absent from `imageUrlByFilename`. Inserting the problem
    // anyway would persist an unresolved `images/foo.png` body ref (a
    // permanently broken `<img>`) with no `images` row. Skip it and log
    // the failure so the admin sees it instead of a silently broken row.
    const missingImages = [...parsed.imageRefs, ...parsed.solutionImageRefs].filter(
      (ref) => !imageUrlByFilename.has(ref)
    );
    if (missingImages.length > 0) {
      errorLog.push({
        index: v.index,
        sourcePath: v.sourcePath,
        error: `Rasm(lar) yuklanmadi, masala o'tkazib yuborildi: ${missingImages
          .map((r) => `images/${r}`)
          .join(", ")}`,
      });
      continue;
    }

    // Rewrite relative `images/foo.png` refs to the PORTABLE `r2:<storageKey>`
    // form (not an absolute URL) so the body stays host-independent — see
    // lib/storage/image-ref.ts. The absolute URL is reconstructed at render
    // time from the current R2_PUBLIC_URL.
    const rewrite = (md: string): string =>
      md.replace(
        /!\[([^\]]*)\]\(images\/([^)]+)\)/g,
        (_, alt: string, ref: string) => {
          const img = imageUrlByFilename.get(ref);
          return img
            ? `![${alt}](${toImageRef(img.storageKey)})`
            : `![${alt}](images/${ref})`;
        }
      );

    try {
      const code = await db.transaction(async (tx) => {
        // Auto-assign P####### code inside the transaction. We compute
        // it per row so each insert sees the latest max even when many
        // problems land in a single batch. The advisory lock serializes
        // code minting with concurrent creators until this tx ends.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext('problems.code'))`
        );
        const [maxRow] = await tx
          .select({
            maxSeq: sql<number | null>`max(substr(${problems.code}, 2)::bigint)::float8`,
          })
          .from(problems)
          .where(sql`${problems.code} ~ '^P[0-9]+$'`);
        const code = formatProblemCode((maxRow?.maxSeq ?? 0) + 1);

        const [createdProblem] = await tx
          .insert(problems)
          .values({
            code,
            bodyMd: rewrite(parsed.bodyMd),
            sourceId,
            createdBy: uploadedBy,
            metadata: {},
          })
          .returning({ id: problems.id });

        if (!createdProblem) throw new Error("Problem insert returned no rows");

        await tx.insert(problemTopics).values(
          topicIds.map((topicId) => ({
            problemId: createdProblem.id,
            topicId,
          }))
        );
        await tx.insert(problemAgeCategories).values(
          ageCategoryIds.map((ageCategoryId) => ({
            problemId: createdProblem.id,
            ageCategoryId,
          }))
        );

        // `# Yechim` sections become solutions, in order. Their imported
        // images are not listed in solution_images: that table only
        // tracks `problems/<id>/` keys, and an untracked key is simply
        // never auto-deleted (a tracked one could be, on a later edit).
        if (parsed.solutionsMd.length) {
          await tx.insert(problemSolutions).values(
            parsed.solutionsMd.map((md, position) => ({
              problemId: createdProblem.id,
              bodyMd: rewrite(md),
              position,
            }))
          );
        }

        // At most one image per problem (validator enforces it).
        for (const ref of parsed.imageRefs) {
          const img = imageUrlByFilename.get(ref);
          if (!img) continue;
          await tx.insert(images).values({
            problemId: createdProblem.id,
            storageKey: img.storageKey,
            originalFilename: img.originalFilename,
            altText: null,
            sizeBytes: img.sizeBytes,
            mimeType: img.mimeType,
          });
        }

        return code;
      });

      createdCodes.push(code);
      successCount++;
    } catch (e) {
      errorLog.push({
        index: v.index,
        sourcePath: v.sourcePath,
        error: "Masalani saqlab bo'lmadi",
      });
      console.error(`[import] insert failed: ${v.sourcePath}`, e);
    }
  }

  return {
    successCount,
    totalCount: validation.problems.length,
    createdCodes,
    errorLog,
  };
}

/**
 * Run `worker` over `items` with at most `limit` running in parallel.
 * Returns after every item has been visited (errors are swallowed by the
 * caller's try/catch inside `worker`). Order of completion is not
 * preserved, but the result is collected by side effect via `worker` so
 * that doesn't matter here.
 */
async function runWithConcurrency<T>(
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
