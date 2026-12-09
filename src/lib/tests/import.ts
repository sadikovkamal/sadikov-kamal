import "server-only";

import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { testOptions, testQuestions } from "@/db/schema";
import type { ImageUploader } from "@/lib/import/execute";
import { BUNDLE_LIMITS } from "@/lib/import/schema";
import { unreferencedKeys } from "@/lib/problems/mutations";
import { cleanupOrphans } from "@/lib/problems/orphans";
import { uploadFile } from "@/lib/storage/r2";
import { toImageRef } from "@/lib/storage/image-ref";
import { insertTestsBulk, updateTestInTx } from "./mutations";
import { parseTestInput, TestRuleError, type TestInputRaw } from "./validate";
import type { TestImportItem } from "./tests-xlsx";

/** One line of the import report: what happened to each sheet row. */
export interface TestImportRow {
  excelRow: number;
  externalId: string | null;
  /** Test code (T#######) created or updated; null when skipped. */
  code: string | null;
  status: "created" | "updated" | "skipped";
  error: string | null;
}

const r2Uploader: ImageUploader = (bytes, prefix) =>
  uploadFile({ file: bytes, prefix, maxBytes: BUNDLE_LIMITS.maxImageBytes, allowSvg: true });

function r2Keys(md: string | null | undefined): string[] {
  if (!md) return [];
  return [...md.matchAll(/\]\(\s*r2:([^)\s]+)/g)].map((m) => m[1]!);
}

/** `images/x.png` → `r2:<key>` in every text of a question. */
function rewriteInput(raw: TestInputRaw, keyOf: Map<string, string>): TestInputRaw {
  const rw = (md: string) =>
    md.replace(/!\[([^\]]*)\]\(images\/([^)\s]+)\)/g, (whole, alt: string, ref: string) => {
      const key = keyOf.get(ref);
      return key ? `![${alt}](${toImageRef(key)})` : whole;
    });
  const base = {
    ...raw,
    bodyMd: rw(raw.bodyMd),
    explanationMd: raw.explanationMd ? rw(raw.explanationMd) : raw.explanationMd,
    originalMd: raw.originalMd ? rw(raw.originalMd) : raw.originalMd,
  };
  return base.kind === "closed"
    ? { ...base, options: base.options.map((o) => ({ ...o, bodyMd: rw(o.bodyMd) })) }
    : base;
}

/**
 * Write the ok rows of a validated sheet in one transaction: new rows in
 * one bulk insert, rows whose `external_id` the owner already has as an
 * in-place update (stored options are reused by position so students'
 * picks stay linked, and stored answers are re-graded).
 *
 * ZIP input: the rows' images are uploaded first (under
 * `tests/imported/<ts>/`) and their `images/…` refs rewritten to `r2:`.
 * An update drops images its new texts no longer use (after the commit).
 *
 * `skipFailed`: an update the rules refuse (e.g. changing the kind of an
 * answered test) or a row whose image didn't upload is skipped and
 * reported instead of rolling everything back. Without it any failure
 * throws and nothing is written.
 */
export async function executeTestsImport(
  items: TestImportItem[],
  ownerId: string,
  opts: {
    skipFailed?: boolean;
    importBatchId?: string | null;
    images?: Map<string, Uint8Array>;
    upload?: ImageUploader;
  } = {}
): Promise<TestImportRow[]> {
  const out: TestImportRow[] = [];
  const upload = opts.upload ?? r2Uploader;

  // 1. Images, before the transaction (network I/O).
  const wanted = [...new Set(items.flatMap((i) => i.imageRefs ?? []))];
  const keyOf = new Map<string, string>();
  const failed = new Set<string>();
  const prefix = `tests/imported/${Date.now()}`;
  for (let i = 0; i < wanted.length; i += 6) {
    await Promise.all(
      wanted.slice(i, i + 6).map(async (name) => {
        const bytes = opts.images?.get(name);
        try {
          if (!bytes) throw new Error("missing");
          keyOf.set(name, (await upload(bytes, prefix)).storageKey);
        } catch (e) {
          console.error(`[tests import] image upload failed: images/${name}`, e);
          failed.add(name);
        }
      })
    );
  }
  const uploadedKeys = [...keyOf.values()];
  let usable = items;
  if (failed.size) {
    if (!opts.skipFailed) {
      await cleanupOrphans(uploadedKeys);
      throw new TestRuleError(`Rasmni saqlab bo'lmadi: ${[...failed].map((f) => `images/${f}`).join(", ")}`);
    }
    usable = [];
    for (const item of items) {
      const bad = (item.imageRefs ?? []).filter((r) => failed.has(r));
      if (bad.length) {
        out.push({
          excelRow: item.excelRow,
          externalId: item.externalId,
          code: null,
          status: "skipped",
          error: `Rasmni saqlab bo'lmadi: ${bad.map((b) => `images/${b}`).join(", ")}`,
        });
      } else usable.push(item);
    }
  }

  // 2. Rows, in one transaction.
  let orphans: string[] = [];
  try {
    await db.transaction(async (tx) => {
      const creates = usable.filter((i) => !i.existing);
      const codes = await insertTestsBulk(
        tx,
        creates.map((i) => parseTestInput(rewriteInput(i.input, keyOf))),
        ownerId,
        creates.map((i) => ({ externalId: i.externalId, importBatchId: opts.importBatchId ?? null }))
      );
      creates.forEach((i, n) =>
        out.push({ excelRow: i.excelRow, externalId: i.externalId, code: codes[n]!, status: "created", error: null })
      );

      const updates = usable.filter((i) => i.existing);
      const oldKeys: string[] = [];
      if (updates.length) {
        const ids = updates.map((u) => u.existing!.id);
        const qs = await tx
          .select({ b: testQuestions.bodyMd, e: testQuestions.explanationMd, o: testQuestions.originalMd })
          .from(testQuestions)
          .where(inArray(testQuestions.id, ids));
        const os = await tx.select({ b: testOptions.bodyMd }).from(testOptions).where(inArray(testOptions.questionId, ids));
        oldKeys.push(...qs.flatMap((q) => [...r2Keys(q.b), ...r2Keys(q.e), ...r2Keys(q.o)]), ...os.flatMap((o) => r2Keys(o.b)));
      }
      for (const item of updates) {
        const target = item.existing!;
        const input = parseTestInput(rewriteInput(item.input, keyOf));
        try {
          if (opts.skipFailed) {
            // Savepoint: one refused row must not abort the others.
            await tx.transaction((sp) =>
              updateTestInTx(sp, target.id, input, ownerId, { keepOptionsByPosition: true })
            );
          } else {
            await updateTestInTx(tx, target.id, input, ownerId, { keepOptionsByPosition: true });
          }
          out.push({ excelRow: item.excelRow, externalId: item.externalId, code: target.code, status: "updated", error: null });
        } catch (e) {
          if (!opts.skipFailed) throw e;
          out.push({
            excelRow: item.excelRow,
            externalId: item.externalId,
            code: null,
            status: "skipped",
            error: e instanceof TestRuleError ? e.message : "Saqlab bo'lmadi",
          });
          if (!(e instanceof TestRuleError)) console.error("[tests import] update failed", e);
        }
      }
      // Images the updated rows no longer use (and nothing else does).
      orphans = await unreferencedKeys(tx, [...new Set(oldKeys)]);
    });
  } catch (e) {
    // Nothing was written: the fresh uploads are orphans now.
    await cleanupOrphans(uploadedKeys);
    throw e;
  }
  await cleanupOrphans(orphans);
  // Uploaded images whose rows were skipped are unused.
  const used = await unreferencedKeys(db, uploadedKeys);
  await cleanupOrphans(used);
  return out.sort((a, b) => a.excelRow - b.excelRow);
}
