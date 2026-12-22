import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courseChapters,
  coursePoints,
  coursePrograms,
  courses,
  courseStages,
  courseSteps,
  testQuestions,
  type ImportReportRow,
} from "@/db/schema";
import { unreferencedKeys } from "@/lib/problems/mutations";
import { insertTestsBulk, updateTestInTx } from "@/lib/tests/mutations";
import { r2Keys } from "./format";
import type { ChapterUnit, CourseUnit, ProgramsUnit } from "./bundle";
import { planChapter, planIsEmpty, type ChapterPlan, type StepWrite } from "./plan";
import { loadChapterStates } from "./state";
import {
  mapTestTexts,
  positionOf,
  sameChapter,
  sameCourse,
  sameProgram,
  sameTest,
  wantedStages,
  withImages,
  type Prepared,
} from "./validate";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface WriteParams {
  ownerId: string;
  batchId: string;
  /** ZIP image name → storage key, for every image of the unit. */
  imageKeys: Map<string, string>;
}

export interface WriteResult {
  rows: ImportReportRow[];
  /** Images nothing references any more. */
  orphanKeys: string[];
}

const uuids = (ids: string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

/** Write one valid unit. Everything happens in the caller's transaction. */
export async function writeUnit(tx: Tx, p: Prepared, w: WriteParams): Promise<WriteResult> {
  if (p.unit.kind === "programs") return writePrograms(tx, p as Extract<Prepared, { unit: ProgramsUnit }>, w);
  if (p.unit.kind === "course") return writeCourse(tx, p as Extract<Prepared, { unit: CourseUnit }>, w);
  return writeChapter(tx, p as Extract<Prepared, { unit: ChapterUnit }>, w);
}

const row = (path: string, externalId: string, created: boolean): ImportReportRow => ({
  row: path,
  externalId,
  code: null,
  status: created ? "created" : "updated",
  error: null,
});

async function writePrograms(tx: Tx, p: Extract<Prepared, { unit: ProgramsUnit }>, w: WriteParams): Promise<WriteResult> {
  const data = p.unit.data!;
  const values = data.map((d) => ({
    ownerId: w.ownerId,
    externalId: d.id,
    title: d.title,
    grade: d.grade,
    requires: d.requires,
    outcome: d.outcome,
    position: positionOf(d.order),
    importBatchId: w.batchId,
  }));
  const write = values.filter((_, i) => !sameProgram(p.stored.get(data[i]!.id), data[i]!));
  if (write.length) {
    await tx
      .insert(coursePrograms)
      .values(write)
      .onConflictDoUpdate({
        target: [coursePrograms.ownerId, coursePrograms.externalId],
        targetWhere: sql`${coursePrograms.externalId} IS NOT NULL`,
        // import_batch_id stays: the run that created it owns the undo.
        set: {
          title: sql`excluded.title`,
          grade: sql`excluded.grade`,
          requires: sql`excluded.requires`,
          outcome: sql`excluded.outcome`,
          position: sql`excluded.position`,
          updatedAt: new Date(),
        },
      });
  }
  return { rows: data.map((d) => row(p.unit.path, d.id, !p.stored.has(d.id))), orphanKeys: [] };
}

async function writeCourse(tx: Tx, p: Extract<Prepared, { unit: CourseUnit }>, w: WriteParams): Promise<WriteResult> {
  const d = p.unit.data!;
  const descriptionMd = withImages(p.unit.description.text, w.imageKeys);
  const content = {
    title: d.title,
    descriptionMd,
    outcome: d.outcome,
    requires: d.requires,
    position: positionOf(d.order),
    programId: p.programId,
  };
  if (!p.stored) {
    // Always a draft without a price: the admin publishes and prices it.
    await tx.insert(courses).values({
      ...content,
      ownerId: w.ownerId,
      externalId: d.id,
      sequentialUnlock: true,
      importBatchId: w.batchId,
    });
    return { rows: [row(p.unit.path, d.id, true)], orphanKeys: [] };
  }
  let orphanKeys: string[] = [];
  if (!sameCourse(p.stored, p.unit, p.programId, descriptionMd)) {
    // Price, status, attempts and the other settings are not in the file
    // and stay as the admin set them.
    await tx
      .update(courses)
      .set({ ...content, updatedAt: new Date() })
      .where(and(eq(courses.id, p.stored.id), eq(courses.ownerId, w.ownerId)));
    orphanKeys = await dropped(tx, p.knownKeys, [descriptionMd]);
  }
  return { rows: [row(p.unit.path, d.id, false)], orphanKeys };
}

/** Of the keys used before, the ones no text anywhere uses now. */
async function dropped(tx: Tx, before: string[], now: string[]): Promise<string[]> {
  const used = new Set(now.flatMap(r2Keys));
  const gone = [...new Set(before)].filter((k) => !used.has(k));
  return gone.length ? unreferencedKeys(tx, gone) : [];
}

async function writeChapter(tx: Tx, p: Extract<Prepared, { unit: ChapterUnit }>, w: WriteParams): Promise<WriteResult> {
  const d = p.unit.data!;
  const courseId = p.courseId!;
  const text = (md: string) => withImages(md, w.imageKeys);
  const content = { title: d.title, outcome: d.outcome, optional: d.optional, position: positionOf(d.order) };
  let changed = false;

  // 1. The chapter row; its lock keeps panel edits of the tree out.
  let chapterId: string;
  if (p.chapter) {
    const [locked] = await tx
      .select()
      .from(courseChapters)
      .where(eq(courseChapters.id, p.chapter.id))
      .for("update");
    if (!locked) throw new Error(`chapter ${p.unit.id} disappeared`);
    chapterId = locked.id;
    if (!sameChapter(locked, p.unit)) {
      await tx.update(courseChapters).set(content).where(eq(courseChapters.id, chapterId));
      changed = true;
    }
    // Step locks hold back answers sent right now: "nobody touched it"
    // must stay true until the delete.
    await tx.execute(sql`
      SELECT s.id FROM course_steps s
      JOIN course_points pt ON pt.id = s.point_id
      JOIN course_stages st ON st.id = pt.stage_id
      WHERE st.chapter_id = ${chapterId} FOR UPDATE OF s
    `);
  } else {
    const [created] = await tx
      .insert(courseChapters)
      .values({ ...content, courseId, externalId: d.id, importBatchId: w.batchId })
      .returning({ id: courseChapters.id });
    chapterId = created!.id;
    changed = true;
  }
  const state = (await loadChapterStates(tx, [chapterId])).get(chapterId)!;

  // 2. Bank tests: new ones in bulk, changed ones in place.
  const testIds = new Map(p.tests.flatMap((t) => (t.stored ? [[t.externalId, t.stored.id] as const] : [])));
  const inputs = p.tests.map((t) => ({ ...t, input: mapTestTexts(t.input, text) }));
  const fresh = inputs.filter((t) => !t.stored);
  if (fresh.length) {
    await insertTestsBulk(
      tx,
      fresh.map((t) => t.input),
      w.ownerId,
      fresh.map((t) => ({ externalId: t.externalId, importBatchId: w.batchId }))
    );
    const rows = await tx
      .select({ id: testQuestions.id, externalId: testQuestions.externalId })
      .from(testQuestions)
      .where(and(eq(testQuestions.ownerId, w.ownerId), inArray(testQuestions.externalId, fresh.map((t) => t.externalId))));
    for (const r of rows) testIds.set(r.externalId!, r.id);
  }
  for (const t of inputs) {
    if (!t.stored || sameTest(t.stored, t.input)) continue;
    await updateTestInTx(tx, t.stored.id, t.input, w.ownerId, { keepOptionsByPosition: true });
    changed = true;
  }

  // 3. The tree.
  const plan = planChapter(p.unit.id, wantedStages(p, (ext) => testIds.get(ext)!, text), state);
  await applyPlan(tx, chapterId, plan);
  if (!planIsEmpty(plan)) changed = true;
  if (changed) await tx.update(courses).set({ updatedAt: new Date() }).where(eq(courses.id, courseId));

  const nowTexts = [
    ...p.unit.stages.flatMap((st) =>
      st.points.flatMap((pt) => pt.steps.flatMap((s) => (s.kind === "text" ? [text(s.body.text)] : [])))
    ),
    ...inputs.flatMap((t) => [
      t.input.bodyMd,
      t.input.explanationMd ?? "",
      ...(t.input.kind === "closed" ? t.input.options.map((o) => o.bodyMd) : []),
    ]),
  ];
  return {
    rows: [row(p.unit.path, d.id, !p.chapter)],
    orphanKeys: await dropped(tx, p.knownKeys, nowTexts),
  };
}

/** Run a plan with one statement per table and kind of change. */
async function applyPlan(tx: Tx, chapterId: string, plan: ChapterPlan): Promise<void> {
  // Hides first: a replaced step frees its external id for the new one.
  const release = plan.stepHides.filter((h) => h.release).map((h) => h.id);
  if (plan.stepHides.length) {
    await tx.execute(sql`
      UPDATE course_steps SET hidden_at = coalesce(hidden_at, now()), updated_at = now(),
        external_id = ${release.length ? sql`CASE WHEN id IN (${uuids(release)}) THEN NULL ELSE external_id END` : sql`external_id`}
      WHERE id IN (${uuids(plan.stepHides.map((h) => h.id))})
    `);
  }
  if (plan.stageInserts.length) {
    await tx.insert(courseStages).values(plan.stageInserts.map((s) => ({ ...s, chapterId })));
  }
  if (plan.pointInserts.length) await tx.insert(coursePoints).values(plan.pointInserts);
  for (const [table, list] of [
    ["course_stages", plan.stageUpdates],
    ["course_points", plan.pointUpdates],
  ] as const) {
    if (!list.length) continue;
    await tx.execute(sql`
      UPDATE ${sql.raw(table)} t SET title = v.title, position = v.position
      FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS v(id uuid, title text, position int)
      WHERE t.id = v.id
    `);
  }
  if (plan.stepUpdates.length) {
    await tx.execute(sql`
      UPDATE course_steps s SET point_id = v."pointId", position = v.position, kind = v.kind,
        body_md = v."bodyMd", problem_id = v."problemId", test_question_id = v."testQuestionId",
        video_url = v."videoUrl", max_points = v."maxPoints", hidden_at = NULL, updated_at = now()
      FROM jsonb_to_recordset(${JSON.stringify(plan.stepUpdates)}::jsonb) AS v(
        id uuid, "pointId" uuid, position int, kind text, "bodyMd" text, "problemId" uuid,
        "testQuestionId" uuid, "videoUrl" text, "maxPoints" int)
      WHERE s.id = v.id
    `);
    const rescore = plan.stepUpdates.filter((s) => s.rescore).map((s) => s.id);
    if (rescore.length) {
      // The rule of updateStep(): tests all or nothing, problems capped.
      await tx.execute(sql`
        UPDATE submissions sub SET updated_at = now(), score = CASE
            WHEN sub.kind = 'problem' THEN least(sub.score, s.max_points)
            WHEN sub.is_correct THEN s.max_points ELSE 0 END
        FROM course_steps s
        WHERE s.id = sub.step_id AND s.id IN (${uuids(rescore)})
          AND (sub.kind = 'test' OR sub.score > s.max_points)
      `);
    }
  }
  if (plan.stepMoves.length) {
    await tx.execute(sql`
      UPDATE course_steps s SET position = v.position
      FROM jsonb_to_recordset(${JSON.stringify(plan.stepMoves)}::jsonb) AS v(id uuid, position int)
      WHERE s.id = v.id
    `);
  }
  if (plan.stepInserts.length) {
    await tx.insert(courseSteps).values(plan.stepInserts satisfies StepWrite[]);
  }
  if (plan.stepDeletes.length) await tx.delete(courseSteps).where(inArray(courseSteps.id, plan.stepDeletes));
  if (plan.pointDeletes.length) await tx.delete(coursePoints).where(inArray(coursePoints.id, plan.pointDeletes));
  if (plan.stageDeletes.length) await tx.delete(courseStages).where(inArray(courseStages.id, plan.stageDeletes));
}
