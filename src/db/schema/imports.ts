import { pgTable, uuid, text, integer, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";

export const IMPORT_KINDS = ["problems", "tests", "topics", "sources", "age_categories", "courses"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const IMPORT_STATUSES = ["running", "done", "partial"] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

/** One CSV report line, stored with the batch. */
export interface ImportReportRow {
  /** Sheet row number, or the ZIP path (`problems/003.md`) for problems. */
  row: string;
  externalId: string | null;
  code: string | null;
  status: "created" | "updated" | "skipped";
  error: string | null;
}

/**
 * One import run (import v3, migration 0035). Rows the run CREATED carry
 * `import_batch_id`, so the run can be undone; updated rows are only
 * counted. CHECKs on kind/mode live in the migration.
 */
export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    kind: text("kind", { enum: IMPORT_KINDS }).notNull(),
    filename: text("filename"),
    mode: text("mode", { enum: ["all", "skip"] }).notNull().default("all"),
    createdCount: integer("created_count").notNull().default(0),
    updatedCount: integer("updated_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    report: jsonb("report").$type<ImportReportRow[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    // Chunked problem import (migration 0038).
    /** running: chunks still coming; partial: stopped before the end. */
    status: text("status", { enum: IMPORT_STATUSES }).notNull().default("done"),
    totalCount: integer("total_count"),
    /** Problems (course import: files) handled so far, a prefix of the ZIP. */
    processedCount: integer("processed_count").notNull().default(0),
    /** File row the next chunk starts at (where a stopped run stopped). */
    nextRow: text("next_row"),
    lastError: text("last_error"),
    /** Staged ZIP the chunks read (`imports/…`). */
    storageKey: text("storage_key"),
    /** R2 folder for this run's images. */
    uploadPrefix: text("upload_prefix"),
    /** SHA-256 of the ZIP: a chunk refuses a replaced file. */
    bundleSha: text("bundle_sha"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("import_batches_owner_created_idx").on(t.ownerId, t.createdAt.desc())]
);

export type ImportBatch = typeof importBatches.$inferSelect;
