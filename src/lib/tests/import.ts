import "server-only";

import { db } from "@/db";
import { insertTestsBulk, updateTestInTx } from "./mutations";
import { parseTestInput, TestRuleError } from "./validate";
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

/**
 * Write the ok rows of a validated sheet in one transaction: new rows in
 * one bulk insert, rows whose `external_id` the owner already has as an
 * in-place update (stored options are reused by position so students'
 * picks stay linked, and stored answers are re-graded).
 *
 * `skipFailed`: an update the rules refuse (e.g. changing the kind of an
 * answered test) is skipped and reported instead of rolling everything
 * back. Without it any failure throws and nothing is written.
 */
export async function executeTestsImport(
  items: TestImportItem[],
  ownerId: string,
  opts: { skipFailed?: boolean; importBatchId?: string | null } = {}
): Promise<TestImportRow[]> {
  return db.transaction(async (tx) => {
    const out: TestImportRow[] = [];
    const creates = items.filter((i) => !i.existing);
    const codes = await insertTestsBulk(
      tx,
      creates.map((i) => parseTestInput(i.input)),
      ownerId,
      creates.map((i) => ({ externalId: i.externalId, importBatchId: opts.importBatchId ?? null }))
    );
    creates.forEach((i, n) =>
      out.push({ excelRow: i.excelRow, externalId: i.externalId, code: codes[n]!, status: "created", error: null })
    );

    for (const item of items.filter((i) => i.existing)) {
      const target = item.existing!;
      const input = parseTestInput(item.input);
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
    return out.sort((a, b) => a.excelRow - b.excelRow);
  });
}
