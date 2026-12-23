import "server-only";

import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { courseChapters, coursePrograms, courses, type ImportBatch } from "@/db/schema";
import type { UndoLinkedRow } from "@/lib/imports/batches";
import { unreferencedKeys } from "@/lib/problems/mutations";
import { compareIds, r2Keys } from "./format";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = Pick<typeof db, "execute">;

export interface CourseUndoPlan {
  /** Rows the run created that still exist. */
  total: number;
  /** Stay, with the reason in `usedIn`. */
  kept: UndoLinkedRow[];
  chapterIds: string[];
  courseIds: string[];
  programIds: string[];
  testIds: string[];
}

/**
 * What undoing a course import deletes: chapters no student touched, then
 * courses left empty without students or orders, then programs left
 * without courses, and new tests no step uses any more. Rows the run only
 * updated are never touched.
 */
export async function planCourseUndo(tx: Exec, batch: ImportBatch): Promise<CourseUndoPlan> {
  const kept: UndoLinkedRow[] = [];
  const keep = (id: string, code: string, usedIn: string[], submissions = 0) =>
    kept.push({ id, code, usedIn, submissions, removable: false });

  const chapters = (await tx.execute(sql`
    SELECT ch.id, coalesce(ch.external_id, ch.title) AS code,
      count(DISTINCT sub.id)::int AS subs, count(DISTINCT sp.student_id)::int AS students,
      (bool_or(st.id IS NOT NULL AND st.external_id IS NULL)
        OR bool_or(p.id IS NOT NULL AND p.external_id IS NULL)
        OR bool_or(s.id IS NOT NULL AND s.external_id IS NULL AND s.hidden_at IS NULL)) AS manual
    FROM course_chapters ch
    LEFT JOIN course_stages st ON st.chapter_id = ch.id
    LEFT JOIN course_points p ON p.stage_id = st.id
    LEFT JOIN course_steps s ON s.point_id = p.id
    LEFT JOIN submissions sub ON sub.step_id = s.id
    LEFT JOIN step_progress sp ON sp.step_id = s.id
    WHERE ch.import_batch_id = ${batch.id}
    GROUP BY ch.id
  `)) as unknown as Array<{ id: string; code: string; subs: number; students: number; manual: boolean }>;
  const chapterIds: string[] = [];
  for (const c of chapters) {
    if (c.subs || c.students) keep(c.id, c.code, ["o'quvchilar ishlagan"], c.subs);
    else if (c.manual) keep(c.id, c.code, ["ichida panelda qo'lda qo'shilgan mazmun bor"]);
    else chapterIds.push(c.id);
  }

  /** `x NOT IN (…)` must be true for every row when the list is empty. */
  const listed = (ids: string[]) =>
    ids.length ? sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `) : sql`SELECT NULL::uuid WHERE false`;

  const courseRows = (await tx.execute(sql`
    SELECT c.id, coalesce(c.external_id, c.title) AS code,
      (SELECT count(*) FROM course_chapters ch WHERE ch.course_id = c.id AND ch.id NOT IN (${listed(chapterIds)}))::int AS chapters,
      (SELECT count(*) FROM course_enrollments e WHERE e.course_id = c.id)::int AS students,
      (SELECT count(*) FROM orders o WHERE o.course_id = c.id)::int AS orders,
      (SELECT count(*) FROM promo_codes pc WHERE pc.course_id = c.id)::int AS promos
    FROM courses c WHERE c.import_batch_id = ${batch.id}
  `)) as unknown as Array<{ id: string; code: string; chapters: number; students: number; orders: number; promos: number }>;
  const courseIds: string[] = [];
  for (const c of courseRows) {
    const why = [
      c.chapters ? `${c.chapters} ta kichik kurs qoladi` : "",
      c.students ? `${c.students} ta o'quvchisi bor` : "",
      c.orders ? `${c.orders} ta buyurtmasi bor` : "",
      c.promos ? `${c.promos} ta promokodi bor` : "",
    ].filter(Boolean);
    if (why.length) keep(c.id, c.code, why);
    else courseIds.push(c.id);
  }

  const programRows = (await tx.execute(sql`
    SELECT g.id, coalesce(g.external_id, g.title) AS code,
      (SELECT count(*) FROM courses c WHERE c.program_id = g.id AND c.id NOT IN (${listed(courseIds)}))::int AS courses
    FROM course_programs g WHERE g.import_batch_id = ${batch.id}
  `)) as unknown as Array<{ id: string; code: string; courses: number }>;
  const programIds: string[] = [];
  for (const g of programRows) {
    if (g.courses) keep(g.id, g.code, [`${g.courses} ta kursi bor`]);
    else programIds.push(g.id);
  }

  const testRows = (await tx.execute(sql`
    SELECT t.id, coalesce(t.external_id, t.code) AS code,
      (SELECT coalesce(json_agg(u.title), '[]'::json) FROM (
        SELECT c.title FROM course_steps s
        JOIN course_points p ON p.id = s.point_id
        JOIN course_stages st ON st.id = p.stage_id
        JOIN course_chapters ch ON ch.id = st.chapter_id
        JOIN courses c ON c.id = ch.course_id
        WHERE s.test_question_id = t.id AND ch.id NOT IN (${listed(chapterIds)})
        UNION SELECT e.title FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id WHERE eq.question_id = t.id) u) AS used
    FROM test_questions t WHERE t.import_batch_id = ${batch.id} AND t.owner_id = ${batch.ownerId}
  `)) as unknown as Array<{ id: string; code: string; used: string[] }>;
  const testIds: string[] = [];
  for (const t of testRows) {
    if (t.used.length) keep(t.id, t.code, t.used);
    else testIds.push(t.id);
  }

  kept.sort((a, b) => compareIds(a.code, b.code));
  return {
    total: chapters.length + courseRows.length + programRows.length + testRows.length,
    kept,
    chapterIds,
    courseIds,
    programIds,
    testIds,
  };
}

/** Delete what the plan names; returns image keys nothing uses any more. */
export async function runCourseUndo(
  tx: Tx,
  plan: CourseUndoPlan,
  deleteTests: (tx: Tx, ids: string[]) => Promise<string[]>
): Promise<string[]> {
  const keys: string[] = [];
  if (plan.chapterIds.length) {
    const bodies = (await tx.execute(sql`
      SELECT s.body_md FROM course_steps s
      JOIN course_points p ON p.id = s.point_id
      JOIN course_stages st ON st.id = p.stage_id
      WHERE st.chapter_id IN (${sql.join(plan.chapterIds.map((id) => sql`${id}::uuid`), sql`, `)})
        AND s.body_md LIKE '%r2:%'
    `)) as unknown as Array<{ body_md: string }>;
    keys.push(...bodies.flatMap((b) => r2Keys(b.body_md)));
    await tx.delete(courseChapters).where(inArray(courseChapters.id, plan.chapterIds));
  }
  if (plan.courseIds.length) {
    const gone = await tx
      .delete(courses)
      .where(inArray(courses.id, plan.courseIds))
      .returning({ md: courses.descriptionMd });
    keys.push(...gone.flatMap((g) => r2Keys(g.md)));
  }
  if (plan.programIds.length) await tx.delete(coursePrograms).where(inArray(coursePrograms.id, plan.programIds));
  const testKeys = plan.testIds.length ? await deleteTests(tx, plan.testIds) : [];
  return [...new Set([...testKeys, ...(await unreferencedKeys(tx, keys))])];
}
