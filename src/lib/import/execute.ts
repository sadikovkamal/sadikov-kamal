import "server-only";

import { and, eq, sql } from "drizzle-orm";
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

/** Stores one image under `prefix`; R2 in production, a stub in smokes. */
export type ImageUploader = (bytes: Uint8Array, prefix: string) => Promise<UploadedImage>;

const r2Uploader: ImageUploader = (bytes, prefix) =>
  uploadFile({
    file: bytes,
    prefix,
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
 * A problem whose `external_id` is already the owner's (validation set
 * `action: "update"`) is rewritten in place instead: body, source, level,
 * topics, age categories, solutions and images are replaced, the P-code
 * stays, and images the old version used but the new one doesn't are
 * removed from R2 after the commit.
 *
 * No taxonomy auto-creation and no manifest.
 */
export async function executeImport(params: {
  bundle: ParsedBundle;
  validation: ValidationReport;
  uploadedBy: string;
  /** Injected in smokes; defaults to R2. */
  upload?: ImageUploader;
  /** Set on every problem this run creates (undo). */
  importBatchId?: string | null;
}): Promise<ExecuteResult> {
  const { bundle, validation, uploadedBy, upload = r2Uploader, importBatchId = null } = params;
  const errorLog: ExecuteErrorEntry[] = [];
  const createdCodes: string[] = [];
  const updatedCodes: string[] = [];
  const rows: ExecuteRow[] = [];
  let successCount = 0;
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
  const imageUrlByFilename = new Map<
    string,
    UploadedImage & { originalFilename: string }
  >();

  const UPLOAD_CONCURRENCY = 6;
  const entries = Array.from(bundle.images.entries());
  await runWithConcurrency(entries, UPLOAD_CONCURRENCY, async ([filename, bytes]) => {
    try {
      const uploaded = await upload(bytes, uploadPrefix);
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
      skip(v, v.errors.join("; ") || "Tekshiruv xatosi");
      continue;
    }

    const parsed = bundle.problems.find((p) => p.index === v.index);
    if (!parsed) {
      skip(v, "Ichki xatolik: masala topilmadi");
      continue;
    }

    const { sourceId, ageCategoryIds, topicIds } = v.resolved;

    // Guard: if any referenced image failed to upload in step 1, its
    // filename is absent from `imageUrlByFilename`. Inserting the problem
    // anyway would persist an unresolved `images/foo.png` body ref (a
    // permanently broken `<img>`) with no `images` row. Skip it and log
    // the failure so the admin sees it instead of a silently broken row.
    const missingImages = [
      ...parsed.imageRefs,
      ...parsed.solutionImageRefs,
      ...parsed.extraImageRefs,
    ].filter(
      (ref) => !imageUrlByFilename.has(ref)
    );
    if (missingImages.length > 0) {
      skip(
        v,
        `Rasm(lar) yuklanmadi, masala o'tkazib yuborildi: ${missingImages
          .map((r) => `images/${r}`)
          .join(", ")}`
      );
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

    const level = v.frontmatter?.level ?? null;
    const bodyMd = rewrite(parsed.bodyMd);
    const answerMd = parsed.answerMd ? rewrite(parsed.answerMd) : null;
    const originalMd = parsed.originalMd ? rewrite(parsed.originalMd) : null;
    const originalLang = originalMd ? (v.frontmatter?.original_lang ?? null) : null;
    const solutionRows = parsed.solutionsMd.map((md, position) => ({
      bodyMd: rewrite(md),
      position,
    }));
    // Body images get an `images` row (what the editor and the R2
    // cleanup look at). Solution images are not listed in
    // solution_images: that table only tracks `problems/<id>/` keys, and
    // an untracked key is never auto-deleted while some body uses it.
    // `# Javob` / `# Asl matn` images, like solution images, are tracked
    // only through their `r2:` refs (unreferencedKeys scans those columns).
    const imageRows = parsed.imageRefs.flatMap((ref) => {
      const img = imageUrlByFilename.get(ref);
      return img
        ? [
            {
              storageKey: img.storageKey,
              originalFilename: img.originalFilename,
              altText: null,
              sizeBytes: img.sizeBytes,
              mimeType: img.mimeType,
            },
          ]
        : [];
    });

    try {
      if (v.action === "update" && v.existing) {
        const target = v.existing;
        const orphans = await db.transaction(async (tx) => {
          const [current] = await tx
            .select({
              bodyMd: problems.bodyMd,
              answerMd: problems.answerMd,
              originalMd: problems.originalMd,
            })
            .from(problems)
            .where(and(eq(problems.id, target.id), eq(problems.createdBy, uploadedBy)))
            .for("update");
          if (!current) throw new Error("update target vanished");
          const oldImages = await tx
            .select({ storageKey: images.storageKey })
            .from(images)
            .where(eq(images.problemId, target.id));
          const oldSolutions = await tx
            .select({ bodyMd: problemSolutions.bodyMd })
            .from(problemSolutions)
            .where(eq(problemSolutions.problemId, target.id));
          const oldKeys = [
            ...oldImages.map((r) => r.storageKey),
            ...r2Keys(current.bodyMd),
            ...r2Keys(current.answerMd),
            ...r2Keys(current.originalMd),
            ...oldSolutions.flatMap((r) => r2Keys(r.bodyMd)),
          ];

          await tx
            .update(problems)
            .set({
              bodyMd,
              answerMd,
              originalMd,
              originalLang,
              sourceId,
              level,
              updatedAt: new Date(),
            })
            .where(eq(problems.id, target.id));
          await tx.delete(problemTopics).where(eq(problemTopics.problemId, target.id));
          await tx
            .delete(problemAgeCategories)
            .where(eq(problemAgeCategories.problemId, target.id));
          await tx.insert(problemTopics).values(
            topicIds.map((topicId) => ({ problemId: target.id, topicId }))
          );
          await tx.insert(problemAgeCategories).values(
            ageCategoryIds.map((ageCategoryId) => ({
              problemId: target.id,
              ageCategoryId,
            }))
          );
          // Solutions are replaced wholesale (their solution_images rows
          // cascade); nothing else points at a solution row.
          await tx
            .delete(problemSolutions)
            .where(eq(problemSolutions.problemId, target.id));
          if (solutionRows.length) {
            await tx
              .insert(problemSolutions)
              .values(solutionRows.map((r) => ({ ...r, problemId: target.id })));
          }
          await tx.delete(images).where(eq(images.problemId, target.id));
          if (imageRows.length) {
            await tx
              .insert(images)
              .values(imageRows.map((r) => ({ ...r, problemId: target.id })));
          }
          // Old images the new version no longer uses (and nothing else
          // references) go from R2 once the transaction commits.
          return unreferencedKeys(tx, oldKeys);
        });
        await cleanupOrphans(orphans);
        updatedCodes.push(target.code);
        rows.push({
          index: v.index,
          sourcePath: v.sourcePath,
          externalId: v.externalId,
          code: target.code,
          status: "updated",
          error: null,
        });
        successCount++;
        continue;
      }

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
            bodyMd,
            sourceId,
            createdBy: uploadedBy,
            metadata: {},
            externalId: v.externalId,
            level,
            importBatchId,
            answerMd,
            originalMd,
            originalLang,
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
        if (solutionRows.length) {
          await tx
            .insert(problemSolutions)
            .values(solutionRows.map((r) => ({ ...r, problemId: createdProblem.id })));
        }
        if (imageRows.length) {
          await tx
            .insert(images)
            .values(imageRows.map((r) => ({ ...r, problemId: createdProblem.id })));
        }

        return code;
      });

      createdCodes.push(code);
      rows.push({
        index: v.index,
        sourcePath: v.sourcePath,
        externalId: v.externalId,
        code,
        status: "created",
        error: null,
      });
      successCount++;
    } catch (e) {
      // A parallel import may have taken the same external_id meanwhile.
      const unique = /23505|unique/i.test(e instanceof Error ? e.message : String(e));
      skip(
        v,
        unique && v.externalId
          ? `external_id band: ${v.externalId}`
          : "Masalani saqlab bo'lmadi"
      );
      console.error(`[import] write failed: ${v.sourcePath}`, e);
    }
  }

  return {
    successCount,
    totalCount: validation.problems.length,
    createdCodes,
    updatedCodes,
    rows,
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
