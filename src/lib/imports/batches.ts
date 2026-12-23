import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  ageCategories,
  courseSteps,
  images,
  importBatches,
  problems,
  problemSolutions,
  solutionImages,
  sources,
  testOptions,
  testQuestions,
  topics,
  type ImportBatch,
  type ImportKind,
  type ImportReportRow,
} from "@/db/schema";
import { audit } from "@/lib/audit";
import { unreferencedKeys } from "@/lib/problems/mutations";
import { cleanupOrphans } from "@/lib/problems/orphans";
import { planCourseUndo, runCourseUndo } from "@/lib/courses/import/undo";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = Pick<typeof db, "execute" | "select">;

export const IMPORT_KIND_LABEL: Record<ImportKind, string> = {
  problems: "Masalalar (ZIP)",
  tests: "Testlar (XLSX)",
  topics: "Mavzular (XLSX)",
  sources: "Manbalar (XLSX)",
  age_categories: "Yosh toifalari (XLSX)",
  courses: "Kurslar (ZIP)",
};

export type ImportMode = "all" | "skip";

/** A chunked run that has not moved for this long is shown as stopped. */
export const STALE_RUN_MS = 3 * 60 * 1000;

export function parseImportMode(v: unknown): ImportMode {
  return v === "skip" ? "skip" : "all";
}

/** Open a batch before writing; its id goes on every created row. */
export async function startBatch(
  ownerId: string,
  kind: ImportKind,
  filename: string | null,
  mode: ImportMode
): Promise<string> {
  const [row] = await db
    .insert(importBatches)
    .values({ ownerId, kind, filename: filename?.slice(0, 255) || null, mode })
    .returning({ id: importBatches.id });
  return row!.id;
}

/** Store the per-row report and the counts. */
export async function finishBatch(id: string, rows: ImportReportRow[]): Promise<void> {
  const count = (s: ImportReportRow["status"]) => rows.filter((r) => r.status === s).length;
  await db
    .update(importBatches)
    .set({
      report: rows,
      createdCount: count("created"),
      updatedCount: count("updated"),
      skippedCount: count("skipped"),
    })
    .where(eq(importBatches.id, id));
}

/** The import wrote nothing (it threw): drop the empty batch. */
export async function discardBatch(id: string): Promise<void> {
  await db.delete(importBatches).where(eq(importBatches.id, id));
}

// ---------------------------------------------------------------- reading

/** Table of the rows a run creates (undo of `courses` has its own plan). */
const KIND_TABLE = {
  problems: { table: "problems", owner: "created_by" },
  tests: { table: "test_questions", owner: "owner_id" },
  topics: { table: "topics", owner: "owner_id" },
  sources: { table: "sources", owner: "owner_id" },
  age_categories: { table: "age_categories", owner: "owner_id" },
  courses: { table: "courses", owner: "owner_id" },
} as const satisfies Record<ImportKind, { table: string; owner: string }>;

export interface ImportBatchListRow {
  id: string;
  kind: ImportKind;
  filename: string | null;
  mode: ImportMode;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  createdAt: Date;
  undoneAt: Date | null;
  /** done / running / partial; a running run idle too long reads as partial. */
  status: "done" | "running" | "partial";
  totalCount: number | null;
  processedCount: number;
  /** File row the run stopped at (partial runs). */
  nextRow: string | null;
  lastError: string | null;
  /** A chunked (ZIP) import that can be continued from here. */
  resumable: boolean;
  /** Created rows still linked to the batch (not undone / deleted). */
  remaining: number;
  ownerName: string | null;
}

/** The owner's latest runs, newest first. */
export async function listBatches(ownerId: string, limit = 100): Promise<ImportBatchListRow[]> {
  const rows = (await db.execute(sql`
    SELECT b.id, b.kind, b.filename, b.mode, b.created_count, b.updated_count, b.skipped_count,
           b.created_at, b.undone_at, u.full_name AS owner_name,
           b.status, b.total_count, b.processed_count, b.next_row, b.last_error, b.updated_at,
           (b.storage_key IS NOT NULL) AS has_zip,
           CASE b.kind
             WHEN 'problems' THEN (SELECT count(*) FROM problems x WHERE x.import_batch_id = b.id)
             WHEN 'tests' THEN (SELECT count(*) FROM test_questions x WHERE x.import_batch_id = b.id)
             WHEN 'topics' THEN (SELECT count(*) FROM topics x WHERE x.import_batch_id = b.id)
             WHEN 'sources' THEN (SELECT count(*) FROM sources x WHERE x.import_batch_id = b.id)
             WHEN 'courses' THEN (SELECT count(*) FROM course_programs x WHERE x.import_batch_id = b.id)
               + (SELECT count(*) FROM courses x WHERE x.import_batch_id = b.id)
               + (SELECT count(*) FROM course_chapters x WHERE x.import_batch_id = b.id)
             ELSE (SELECT count(*) FROM age_categories x WHERE x.import_batch_id = b.id)
           END::int AS remaining
    FROM import_batches b
    LEFT JOIN users u ON u.id = b.owner_id
    WHERE b.owner_id = ${ownerId}
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT ${limit}
  `)) as unknown as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: r.id as string,
    kind: r.kind as ImportKind,
    filename: (r.filename as string | null) ?? null,
    mode: r.mode as ImportMode,
    createdCount: Number(r.created_count),
    updatedCount: Number(r.updated_count),
    skippedCount: Number(r.skipped_count),
    createdAt: new Date(r.created_at as string),
    undoneAt: r.undone_at ? new Date(r.undone_at as string) : null,
    status:
      r.status === "running" && Date.now() - new Date(r.updated_at as string).getTime() > STALE_RUN_MS
        ? "partial"
        : (r.status as ImportBatchListRow["status"]),
    totalCount: r.total_count === null ? null : Number(r.total_count),
    processedCount: Number(r.processed_count),
    nextRow: (r.next_row as string | null) ?? null,
    lastError: (r.last_error as string | null) ?? null,
    resumable: (r.kind === "problems" || r.kind === "courses") && Boolean(r.has_zip) && r.status !== "done" && !r.undone_at,
    remaining: Number(r.remaining),
    ownerName: (r.owner_name as string | null) ?? null,
  }));
}

export async function getBatch(id: string, ownerId: string): Promise<ImportBatch | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select()
    .from(importBatches)
    .where(and(eq(importBatches.id, id), eq(importBatches.ownerId, ownerId)))
    .limit(1);
  return row ?? null;
}

const STATUS_LABEL: Record<ImportReportRow["status"], string> = {
  created: "yaratildi",
  updated: "yangilandi",
  skipped: "o'tkazildi",
};

function csvCell(v: string | null): string {
  let s = v ?? "";
  // Formula injection: a cell starting with = + - @ runs in Excel.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV report (UTF-8 with BOM so Excel reads the apostrophes). */
export function reportCsv(rows: ImportReportRow[]): string {
  const lines = [["qator", "external_id", "kod", "holat", "xato"].join(",")];
  for (const r of rows) {
    lines.push(
      [r.row, r.externalId, r.code, STATUS_LABEL[r.status], r.error].map(csvCell).join(",")
    );
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

// ------------------------------------------------------------------- undo

/** A created row undo will not delete silently. */
export interface UndoLinkedRow {
  id: string;
  code: string;
  /** Course titles using it (problems/tests), or what hangs on it (taxonomy). */
  usedIn: string[];
  submissions: number;
  /**
   * true: only course steps without any student activity use it — with
   * confirmation those steps go and the row is deleted.
   * false: kept whatever happens (students worked on it, or problems /
   * tests / foreign children hang on a taxonomy node).
   */
  removable: boolean;
}

export interface UndoPlan {
  batch: ImportBatch;
  /** Created rows still linked to the batch. */
  total: number;
  /** Deleted without asking. */
  free: number;
  linked: UndoLinkedRow[];
  /** Rows the run updated: never reverted. */
  updatedNotReverted: number;
}

async function contentUsage(
  tx: Exec,
  kind: "problems" | "tests",
  ids: string[]
): Promise<Map<string, { steps: string[]; courses: string[]; submissions: number; progress: number }>> {
  const out = new Map<string, { steps: string[]; courses: string[]; submissions: number; progress: number }>();
  if (ids.length === 0) return out;
  const col = sql.raw(kind === "problems" ? "problem_id" : "test_question_id");
  const list = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = (await tx.execute(sql`
    SELECT s.${col} AS id, s.id AS step_id, c.title,
      (SELECT count(*) FROM submissions x WHERE x.step_id = s.id)::int AS subs,
      (SELECT count(*) FROM step_progress x WHERE x.step_id = s.id)::int AS progress
    FROM course_steps s
    JOIN course_points p ON p.id = s.point_id
    JOIN course_stages st ON st.id = p.stage_id
    JOIN course_chapters ch ON ch.id = st.chapter_id
    JOIN courses c ON c.id = ch.course_id
    WHERE s.${col} IN (${list})
  `)) as unknown as Array<{ id: string; step_id: string; title: string; subs: number; progress: number }>;
  for (const r of rows) {
    const e = out.get(r.id) ?? { steps: [], courses: [], submissions: 0, progress: 0 };
    e.steps.push(r.step_id);
    if (!e.courses.includes(r.title)) e.courses.push(r.title);
    e.submissions += Number(r.subs);
    e.progress += Number(r.progress);
    out.set(r.id, e);
  }
  if (kind === "tests") {
    // A question of an exam always stays; `progress` marks it as in use.
    const inExams = (await tx.execute(sql`
      SELECT eq.question_id AS id, e.title FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id
      WHERE eq.question_id IN (${list})
    `)) as unknown as Array<{ id: string; title: string }>;
    for (const r of inExams) {
      const e = out.get(r.id) ?? { steps: [], courses: [], submissions: 0, progress: 0 };
      if (!e.courses.includes(r.title)) e.courses.push(r.title);
      e.progress++;
      out.set(r.id, e);
    }
  }
  return out;
}

interface TaxNode {
  id: string;
  code: string;
}

/** Taxonomy rows of the batch that can go: nothing attached, no foreign children. */
async function taxonomyUsage(
  tx: Exec,
  kind: "topics" | "sources" | "age_categories",
  nodes: TaxNode[]
): Promise<Map<string, string[]>> {
  const blocked = new Map<string, string[]>();
  if (nodes.length === 0) return blocked;
  const list = sql.join(nodes.map((n) => sql`${n.id}::uuid`), sql`, `);
  const attach =
    kind === "topics"
      ? sql`SELECT t.id,
              (SELECT count(*) FROM problem_topics x WHERE x.topic_id = t.id)::int AS problems,
              (SELECT count(*) FROM test_question_topics x WHERE x.topic_id = t.id)::int AS tests
            FROM topics t WHERE t.id IN (${list})`
      : kind === "sources"
        ? sql`SELECT t.id,
                (SELECT count(*) FROM problems x WHERE x.source_id = t.id)::int AS problems,
                (SELECT count(*) FROM test_questions x WHERE x.source_id = t.id)::int AS tests
              FROM sources t WHERE t.id IN (${list})`
        : sql`SELECT t.id,
                (SELECT count(*) FROM problem_age_categories x WHERE x.age_category_id = t.id)::int AS problems,
                (SELECT count(*) FROM test_question_age_categories x WHERE x.age_category_id = t.id)::int AS tests
              FROM age_categories t WHERE t.id IN (${list})`;
  const rows = (await tx.execute(attach)) as unknown as Array<{ id: string; problems: number; tests: number }>;
  for (const r of rows) {
    const why: string[] = [];
    if (Number(r.problems)) why.push(`${r.problems} ta masala`);
    if (Number(r.tests)) why.push(`${r.tests} ta test`);
    if (why.length) blocked.set(r.id, why);
  }
  if (kind === "age_categories") return blocked;

  // Children: a node stays if any child stays (foreign child or kept child).
  const table = sql.raw(kind);
  const kids = (await tx.execute(sql`
    SELECT id, parent_id FROM ${table} WHERE parent_id IN (${list})
  `)) as unknown as Array<{ id: string; parent_id: string }>;
  const mine = new Set(nodes.map((n) => n.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const k of kids) {
      const keepsParent = !mine.has(k.id) || blocked.has(k.id);
      if (keepsParent && !blocked.has(k.parent_id)) {
        blocked.set(k.parent_id, [mine.has(k.id) ? "qoladigan ichki element" : "boshqa ichki element"]);
        changed = true;
      }
    }
  }
  return blocked;
}

async function batchRows(tx: Exec, batch: ImportBatch): Promise<TaxNode[]> {
  const { table, owner } = KIND_TABLE[batch.kind];
  const rows = (await tx.execute(sql`
    SELECT id, code FROM ${sql.raw(table)}
    WHERE import_batch_id = ${batch.id} AND ${sql.raw(owner)} = ${batch.ownerId}
  `)) as unknown as TaxNode[];
  return rows;
}

async function buildPlan(tx: Exec, batch: ImportBatch) {
  const rows = await batchRows(tx, batch);
  const linked: UndoLinkedRow[] = [];
  const steps = new Map<string, string[]>();
  if (batch.kind === "problems" || batch.kind === "tests") {
    const usage = await contentUsage(tx, batch.kind, rows.map((r) => r.id));
    for (const r of rows) {
      const u = usage.get(r.id);
      if (!u) continue;
      const removable = u.submissions === 0 && u.progress === 0;
      linked.push({ id: r.id, code: r.code, usedIn: u.courses, submissions: u.submissions, removable });
      if (removable) steps.set(r.id, u.steps);
    }
  } else if (batch.kind !== "courses") {
    const blocked = await taxonomyUsage(tx, batch.kind, rows);
    for (const r of rows) {
      const why = blocked.get(r.id);
      if (why) linked.push({ id: r.id, code: r.code, usedIn: why, submissions: 0, removable: false });
    }
  }
  linked.sort((a, b) => a.code.localeCompare(b.code));
  return { rows, linked, steps };
}

export async function planUndo(id: string, ownerId: string): Promise<UndoPlan | null> {
  const batch = await getBatch(id, ownerId);
  if (!batch) return null;
  if (batch.kind === "courses") {
    const { total, kept } = await planCourseUndo(db, batch);
    return { batch, total, free: total - kept.length, linked: kept, updatedNotReverted: batch.updatedCount };
  }
  const { rows, linked } = await buildPlan(db, batch);
  return {
    batch,
    total: rows.length,
    free: rows.length - linked.length,
    linked,
    updatedNotReverted: batch.updatedCount,
  };
}

export interface UndoResult {
  deleted: number;
  /** Course steps removed with confirmed rows. */
  stepsDeleted: number;
  kept: UndoLinkedRow[];
}

export class UndoError extends Error {}

/**
 * Delete what the batch created. Rows nothing uses go right away; rows
 * used only by course steps no student touched go too when
 * `confirmLinked` (those steps are removed first); rows with student
 * work, and taxonomy nodes something hangs on, always stay. Updated rows
 * are never reverted. One transaction; R2 cleanup after the commit.
 */
export async function undoBatch(
  id: string,
  ownerId: string,
  opts: { confirmLinked: boolean }
): Promise<UndoResult> {
  let orphanKeys: string[] = [];
  const result = await db.transaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(importBatches)
      .where(and(eq(importBatches.id, id), eq(importBatches.ownerId, ownerId)))
      .for("update");
    if (!batch) throw new UndoError("Import topilmadi");

    if (batch.kind === "courses") {
      const plan = await planCourseUndo(tx, batch);
      orphanKeys = await runCourseUndo(tx, plan, deleteTests);
      const deleted = plan.total - plan.kept.length;
      await closeUndo(tx, batch, ownerId, { deleted, kept: plan.kept.length, stepsDeleted: 0 });
      return { deleted, stepsDeleted: 0, kept: plan.kept };
    }

    const { rows, linked, steps } = await buildPlan(tx, batch);
    const removableLinked = opts.confirmLinked ? linked.filter((l) => l.removable) : [];
    const keepIds = new Set(linked.map((l) => l.id));
    for (const l of removableLinked) keepIds.delete(l.id);
    const ids = rows.map((r) => r.id).filter((x) => !keepIds.has(x));
    const kept = linked.filter((l) => keepIds.has(l.id));

    const stepIds = removableLinked.flatMap((l) => steps.get(l.id) ?? []);
    if (stepIds.length) await tx.delete(courseSteps).where(inArray(courseSteps.id, stepIds));

    if (ids.length) {
      switch (batch.kind) {
        case "problems":
          orphanKeys = await deleteProblems(tx, ids);
          break;
        case "tests":
          orphanKeys = await deleteTests(tx, ids);
          break;
        case "topics":
          await tx.delete(topics).where(inArray(topics.id, ids));
          break;
        case "sources":
          await tx.delete(sources).where(inArray(sources.id, ids));
          break;
        case "age_categories":
          await tx.delete(ageCategories).where(inArray(ageCategories.id, ids));
          break;
      }
    }

    await closeUndo(tx, batch, ownerId, { deleted: ids.length, kept: kept.length, stepsDeleted: stepIds.length });
    return { deleted: ids.length, stepsDeleted: stepIds.length, kept };
  });
  await cleanupOrphans(orphanKeys);
  return result;
}

/** Mark the run undone and write the audit row. */
async function closeUndo(
  tx: Tx,
  batch: ImportBatch,
  ownerId: string,
  counts: { deleted: number; kept: number; stepsDeleted: number }
): Promise<void> {
  await tx.update(importBatches).set({ undoneAt: new Date() }).where(eq(importBatches.id, batch.id));
  await audit(tx, {
    actorId: ownerId,
    action: "import.undo",
    targetType: "import_batch",
    targetId: batch.id,
    details: { kind: batch.kind, filename: batch.filename, ...counts },
  });
}

/** Delete test questions; returns imported-image keys nothing uses any more. */
async function deleteTests(tx: Tx, ids: string[]): Promise<string[]> {
  const qs = await tx
    .select({ b: testQuestions.bodyMd, e: testQuestions.explanationMd, o: testQuestions.originalMd })
    .from(testQuestions)
    .where(inArray(testQuestions.id, ids));
  const opts = await tx
    .select({ b: testOptions.bodyMd })
    .from(testOptions)
    .where(inArray(testOptions.questionId, ids));
  const keys = [...qs.flatMap((q) => [...r2Refs(q.b), ...r2Refs(q.e), ...r2Refs(q.o)]), ...opts.flatMap((o) => r2Refs(o.b))];
  await tx.delete(testQuestions).where(inArray(testQuestions.id, ids));
  return unreferencedKeys(tx, [...new Set(keys)]);
}

function r2Refs(md: string | null): string[] {
  if (!md) return [];
  return [...md.matchAll(/\]\(\s*r2:([^)\s]+)/g)].map((m) => m[1]!);
}

/** Delete problems; returns R2 keys nothing references any more. */
async function deleteProblems(tx: Tx, ids: string[]): Promise<string[]> {
  const bodies = await tx
    .select({ bodyMd: problems.bodyMd, answerMd: problems.answerMd, originalMd: problems.originalMd })
    .from(problems)
    .where(inArray(problems.id, ids));
  const imgs = await tx.select({ k: images.storageKey }).from(images).where(inArray(images.problemId, ids));
  const sols = await tx
    .select({ bodyMd: problemSolutions.bodyMd })
    .from(problemSolutions)
    .where(inArray(problemSolutions.problemId, ids));
  const solImgs = await tx
    .select({ k: solutionImages.storageKey })
    .from(solutionImages)
    .innerJoin(problemSolutions, eq(problemSolutions.id, solutionImages.solutionId))
    .where(inArray(problemSolutions.problemId, ids));
  const keys = [
    ...imgs.map((r) => r.k),
    ...solImgs.map((r) => r.k),
    ...bodies.flatMap((r) => [...r2Refs(r.bodyMd), ...r2Refs(r.answerMd), ...r2Refs(r.originalMd)]),
    ...sols.flatMap((r) => r2Refs(r.bodyMd)),
  ];
  await tx.delete(problems).where(inArray(problems.id, ids));
  return unreferencedKeys(tx, [...new Set(keys)]);
}

