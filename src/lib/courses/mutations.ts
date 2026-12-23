import "server-only";

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { audit } from "@/lib/audit";
import { notifyEnrolled } from "./notifications";
import {
  courses,
  courseChapters,
  courseEnrollments,
  courseSteps,
  problems,
  teacherStudents,
  testQuestions,
  type Course,
} from "@/db/schema";

/** Rule violation; the message is written for the teacher. */
export class CourseRuleError extends Error {}

type Exec = Pick<typeof db, "execute">;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type NodeLevel = "chapter" | "stage" | "point" | "step";
export type ParentLevel = "course" | "chapter" | "stage" | "point";

/** Table, parent column and parent level of each tree level. */
const LEVEL = {
  chapter: { table: "course_chapters", parent: "course_id", parentLevel: "course" },
  stage: { table: "course_stages", parent: "chapter_id", parentLevel: "chapter" },
  point: { table: "course_points", parent: "stage_id", parentLevel: "stage" },
  step: { table: "course_steps", parent: "point_id", parentLevel: "point" },
} as const;

const CHILD_LEVEL: Record<ParentLevel, NodeLevel> = {
  course: "chapter",
  chapter: "stage",
  stage: "point",
  point: "step",
};

// `x` is the node, `c` its course; the step chain ends at s/p/st/ch so
// descendantStepIds can filter on any ancestor alias.
const STEP_CHAIN = `course_steps s
  JOIN course_points p ON p.id = s.point_id
  JOIN course_stages st ON st.id = p.stage_id
  JOIN course_chapters ch ON ch.id = st.chapter_id`;
const NODE_FROM: Record<ParentLevel | NodeLevel, string> = {
  course: "courses x JOIN courses c ON c.id = x.id",
  chapter: "course_chapters x JOIN courses c ON c.id = x.course_id",
  stage: `course_stages x JOIN course_chapters ch ON ch.id = x.chapter_id
    JOIN courses c ON c.id = ch.course_id`,
  point: `course_points x JOIN course_stages st ON st.id = x.stage_id
    JOIN course_chapters ch ON ch.id = st.chapter_id JOIN courses c ON c.id = ch.course_id`,
  step: `course_steps x JOIN course_points p ON p.id = x.point_id
    JOIN course_stages st ON st.id = p.stage_id
    JOIN course_chapters ch ON ch.id = st.chapter_id JOIN courses c ON c.id = ch.course_id`,
};

/**
 * Course id of `ownerId`'s node; throws when the node doesn't exist or
 * belongs to another teacher (both look the same). Every write starts here.
 */
async function ownedCourseOf(
  tx: Exec,
  ownerId: string,
  level: ParentLevel | NodeLevel,
  id: string
): Promise<string> {
  const rows = (await tx.execute(sql`
    SELECT c.id FROM ${sql.raw(NODE_FROM[level])}
    WHERE x.id = ${id} AND c.owner_id = ${ownerId}
  `)) as unknown as Array<{ id: string }>;
  if (!rows[0]) throw new CourseRuleError("Topilmadi");
  return rows[0].id;
}

/** Step ids under a node (the step itself for "step"). */
async function descendantStepIds(tx: Exec, level: NodeLevel, id: string): Promise<string[]> {
  const alias = { chapter: "ch", stage: "st", point: "p", step: "s" }[level];
  const rows = (await tx.execute(sql`
    SELECT s.id FROM ${sql.raw(STEP_CHAIN)} WHERE ${sql.raw(alias)}.id = ${id}
  `)) as unknown as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

/** Steps that have student submissions — those are hidden, never deleted. */
async function stepsWithSubmissions(tx: Exec, stepIds: string[]): Promise<string[]> {
  if (stepIds.length === 0) return [];
  const list = sql.join(stepIds.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = (await tx.execute(sql`
    SELECT DISTINCT step_id FROM submissions WHERE step_id IN (${list})
  `)) as unknown as Array<{ step_id: string }>;
  return rows.map((r) => r.step_id);
}

/** `UPDATE … SET position = index` for `ids` in one statement. */
async function renumber(tx: Exec, table: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const values = sql.join(
    ids.map((id, i) => sql`(${id}::uuid, ${i}::int)`),
    sql`, `
  );
  await tx.execute(sql`
    UPDATE ${sql.raw(table)} AS t SET position = v.pos
    FROM (VALUES ${values}) AS v(id, pos) WHERE t.id = v.id
  `);
}

async function childIds(tx: Exec, level: NodeLevel, parentId: string): Promise<string[]> {
  const { table, parent } = LEVEL[level];
  const rows = (await tx.execute(sql`
    SELECT id FROM ${sql.raw(table)} WHERE ${sql.raw(parent)} = ${parentId}
    ORDER BY position, id
  `)) as unknown as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

// ---- courses ---------------------------------------------------------------

export async function createCourse(ownerId: string, title: string): Promise<string> {
  const [row] = await db.insert(courses).values({ ownerId, title }).returning({ id: courses.id });
  return row!.id;
}

export type CourseSettings = Pick<
  Course,
  | "title"
  | "descriptionMd"
  | "programId"
  | "outcome"
  | "requires"
  | "sequentialUnlock"
  | "solutionVisibility"
  | "completionRule"
  | "maxAttempts"
  | "priceUzs"
  | "priceStars"
>;

export async function updateCourse(
  ownerId: string,
  courseId: string,
  input: Partial<CourseSettings> & { status?: Course["status"] }
): Promise<void> {
  const published = await db.transaction(async (tx) => {
    const [before] = await tx
      .select({
        status: courses.status,
        title: courses.title,
        firstPublishedAt: courses.firstPublishedAt,
        completionRule: courses.completionRule,
        programId: courses.programId,
      })
      .from(courses)
      .where(and(eq(courses.id, courseId), eq(courses.ownerId, ownerId)))
      .for("update");
    if (!before) throw new CourseRuleError("Kurs topilmadi");
    let position: number | undefined;
    if (input.programId !== undefined && input.programId !== before.programId) {
      // In its new program (or among the courses without one) it goes last.
      const [target] = (await tx.execute(sql`
        SELECT (${input.programId}::uuid IS NULL
                OR EXISTS (SELECT 1 FROM course_programs WHERE id = ${input.programId}::uuid AND owner_id = ${ownerId})) AS ok,
               (SELECT coalesce(max(position) + 1, 0)::int FROM courses
                WHERE owner_id = ${ownerId} AND program_id IS NOT DISTINCT FROM ${input.programId}::uuid) AS position
      `)) as unknown as Array<{ ok: boolean; position: number }>;
      if (!target!.ok) throw new CourseRuleError("Katta kurs topilmadi");
      position = target!.position;
    }
    // Only the very first publication announces the course: draft →
    // published → draft → published must not message everyone again.
    const firstPublish = input.status === "published" && before.firstPublishedAt === null;
    await tx
      .update(courses)
      .set({
        ...input,
        ...(position === undefined ? {} : { position }),
        ...(firstPublish ? { firstPublishedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(courses.id, courseId), eq(courses.ownerId, ownerId)));
    // "passed" → "attempt": every test already answered now counts as done,
    // else a wrong answer given under the old rule would keep a sequential
    // course locked. ("attempt" → "passed" keeps
    // the progress students already have.)
    if (input.completionRule === "attempt" && before.completionRule !== "attempt") {
      await tx.execute(sql`
        INSERT INTO step_progress (student_id, step_id, opened_at, completed_at)
        SELECT DISTINCT sub.student_id, sub.step_id, now(), now()
        FROM submissions sub
        JOIN course_steps s ON s.id = sub.step_id
        JOIN course_points p ON p.id = s.point_id
        JOIN course_stages st ON st.id = p.stage_id
        JOIN course_chapters ch ON ch.id = st.chapter_id
        WHERE ch.course_id = ${courseId} AND sub.kind = 'test'
        ON CONFLICT (student_id, step_id)
        DO UPDATE SET completed_at = coalesce(step_progress.completed_at, excluded.completed_at)
      `);
    }
    // Roadmap 8.1.3: status changes (archive above all) go to the audit log.
    if (input.status && input.status !== before.status) {
      await audit(tx, {
        actorId: ownerId,
        action: input.status === "archived" ? "course.archive" : "course.status",
        targetType: "course",
        targetId: courseId,
        details: { title: input.title ?? before.title, from: before.status, to: input.status },
      });
    }
    return firstPublish;
  });
  // First publication: students enrolled while it was a draft hear about it now.
  if (published) await notifyEnrolled(courseId);
}

// ---- tree nodes ------------------------------------------------------------

/** Where a new or moved node goes: after a sibling, at the start, or (null) at the end. */
export type Place = string | "start" | null;

function placed(siblings: string[], ids: string[], after: Place): string[] {
  const at = after === null ? siblings.length : after === "start" ? 0 : siblings.indexOf(after) + 1;
  if (at === 0 && after !== "start" && after !== null) throw new CourseRuleError("Tartib eskirgan — sahifani yangilang");
  return [...siblings.slice(0, at), ...ids, ...siblings.slice(at)];
}

/**
 * Add a chapter / stage / point under its parent, last unless `after`
 * says otherwise. The editor names the new row's `id` itself, so a
 * repeated request finds the row and changes nothing.
 */
export async function addNode(
  ownerId: string,
  level: Exclude<NodeLevel, "step">,
  parentId: string,
  title: string,
  { id, after = null }: { id?: string; after?: Place } = {}
): Promise<string> {
  const { table, parent, parentLevel } = LEVEL[level];
  return db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, parentLevel, parentId);
    // Parallel adds under one parent must not read the same max(position).
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${parentId}, 0))`);
    const rows = (await tx.execute(sql`
      INSERT INTO ${sql.raw(table)} (id, ${sql.raw(parent)}, title, position)
      SELECT coalesce(${id ?? null}::uuid, gen_random_uuid()), ${parentId}::uuid, ${title}, coalesce(max(position) + 1, 0)
      FROM ${sql.raw(table)} WHERE ${sql.raw(parent)} = ${parentId}
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    `)) as unknown as Array<{ id: string }>;
    if (!rows[0]) {
      await ownedCourseOf(tx, ownerId, level, id!);
      return id!;
    }
    const added = rows[0].id;
    if (after !== null) {
      const siblings = (await childIds(tx, level, parentId)).filter((x) => x !== added);
      await renumber(tx, table, placed(siblings, [added], after));
    }
    return added;
  });
}

/**
 * Move a node to a place under `parentId` — its own parent or another one
 * of the same course. Steps keep their id, so students' results stay.
 */
export async function moveNode(
  ownerId: string,
  level: NodeLevel,
  id: string,
  parentId: string,
  after: Place
): Promise<void> {
  const { table, parent, parentLevel } = LEVEL[level];
  try {
    await db.transaction(async (tx) => {
      const from = await ownedCourseOf(tx, ownerId, level, id);
      if (from !== (await ownedCourseOf(tx, ownerId, parentLevel, parentId))) {
        throw new CourseRuleError("Boshqa kursga ko'chirib bo'lmaydi");
      }
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${parentId}, 0))`);
      const siblings = (await childIds(tx, level, parentId)).filter((x) => x !== id);
      await tx.execute(sql`UPDATE ${sql.raw(table)} SET ${sql.raw(parent)} = ${parentId} WHERE id = ${id}`);
      await renumber(tx, table, placed(siblings, [id], after));
    });
  } catch (e) {
    // Import IDs are unique under one parent.
    const code = (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
    if (code === "23505") throw new CourseRuleError("U yerda shu import ID'li element bor");
    throw e;
  }
}

/** What a chapter promises, and whether it is an extra one (progress-rule.ts). */
export async function updateChapter(
  ownerId: string,
  id: string,
  input: { outcome: string | null; optional: boolean }
): Promise<void> {
  await db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, "chapter", id);
    await tx.update(courseChapters).set(input).where(eq(courseChapters.id, id));
  });
}

export async function renameNode(
  ownerId: string,
  level: Exclude<NodeLevel, "step">,
  id: string,
  title: string
): Promise<void> {
  await db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, level, id);
    await tx.execute(sql`UPDATE ${sql.raw(LEVEL[level].table)} SET title = ${title} WHERE id = ${id}`);
  });
}

/**
 * Delete a node with everything under it. A step with submissions is
 * hidden instead ("hidden"); a container holding such a step is refused.
 */
export async function deleteNode(
  ownerId: string,
  level: NodeLevel,
  id: string
): Promise<"deleted" | "hidden"> {
  return db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, level, id);
    const withSubs = await stepsWithSubmissions(tx, await descendantStepIds(tx, level, id));
    if (withSubs.length > 0) {
      if (level !== "step") {
        throw new CourseRuleError(
          "Ichida o'quvchilar bajargan qadamlar bor. Avval ularni yashiring yoki boshqa joyga ko'chiring."
        );
      }
      await tx.update(courseSteps).set({ hiddenAt: new Date() }).where(eq(courseSteps.id, id));
      return "hidden";
    }
    await tx.execute(sql`DELETE FROM ${sql.raw(LEVEL[level].table)} WHERE id = ${id}`);
    return "deleted";
  });
}

/**
 * Set the order of a parent's children. `orderedIds` must be exactly the
 * current children (a stale list is refused); positions become 0..n-1
 * in one transaction.
 */
export async function reorderChildren(
  ownerId: string,
  parentLevel: ParentLevel,
  parentId: string,
  orderedIds: string[]
): Promise<void> {
  const level = CHILD_LEVEL[parentLevel];
  await db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, parentLevel, parentId);
    const current = new Set(await childIds(tx, level, parentId));
    if (
      orderedIds.length !== current.size ||
      new Set(orderedIds).size !== current.size ||
      !orderedIds.every((id) => current.has(id))
    ) {
      throw new CourseRuleError("Tartib eskirgan — sahifani yangilang");
    }
    await renumber(tx, LEVEL[level].table, orderedIds);
  });
}

// ---- steps -----------------------------------------------------------------

export type NewStep = { id?: string } & NewStepContent;
type NewStepContent =
  | { kind: "text"; bodyMd: string }
  | { kind: "video"; videoUrl: string }
  | { kind: "problem"; problemId: string }
  | { kind: "test"; testQuestionId: string };

/** Defaults: roadmap 5.2.4 (test = 1); problems start at 5, editable. */
const DEFAULT_POINTS = { problem: 5, test: 1 } as const;

/**
 * Insert steps into a point — last unless `after` says otherwise — and
 * renumber the point's steps. Linked problems and tests must be the
 * owner's. Steps whose id is already there (a repeated request) are skipped.
 */
export async function addSteps(
  ownerId: string,
  pointId: string,
  after: Place,
  items: NewStep[]
): Promise<string[]> {
  if (items.length === 0) return [];
  return db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, "point", pointId);
    await assertOwnBankItems(tx, ownerId, items);
    // Same lock as addNode: parallel adds must see each other's steps.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${pointId}, 0))`);
    const existing = await childIds(tx, "step", pointId);
    const inserted = await tx
      .insert(courseSteps)
      .values(
        items.map((item) => ({
          pointId,
          position: 0,
          ...item,
          maxPoints:
            item.kind === "problem" || item.kind === "test" ? DEFAULT_POINTS[item.kind] : null,
        }))
      )
      .onConflictDoNothing({ target: courseSteps.id })
      .returning({ id: courseSteps.id });
    const newIds = inserted.map((r) => r.id);
    if (newIds.length) await renumber(tx, "course_steps", placed(existing, newIds, after));
    return newIds;
  });
}

async function assertOwnBankItems(tx: Tx, ownerId: string, items: NewStep[]) {
  const problemIds = [
    ...new Set(items.flatMap((i) => (i.kind === "problem" ? [i.problemId] : []))),
  ];
  const testIds = [
    ...new Set(items.flatMap((i) => (i.kind === "test" ? [i.testQuestionId] : []))),
  ];
  if (problemIds.length) {
    const rows = await tx
      .select({ id: problems.id })
      .from(problems)
      .where(and(inArray(problems.id, problemIds), eq(problems.createdBy, ownerId)));
    if (rows.length !== problemIds.length) throw new CourseRuleError("Masala topilmadi");
  }
  if (testIds.length) {
    const rows = await tx
      .select({ id: testQuestions.id })
      .from(testQuestions)
      .where(and(inArray(testQuestions.id, testIds), eq(testQuestions.ownerId, ownerId)));
    if (rows.length !== testIds.length) throw new CourseRuleError("Test topilmadi");
  }
}

export interface StepPatch {
  bodyMd?: string;
  videoUrl?: string;
  maxPoints?: number;
  dueAt?: Date | null;
}

/** Update the fields that belong to the step's kind; others are ignored. */
export async function updateStep(ownerId: string, stepId: string, patch: StepPatch): Promise<void> {
  await db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, "step", stepId);
    const [step] = await tx
      .select({ kind: courseSteps.kind, maxPoints: courseSteps.maxPoints })
      .from(courseSteps)
      .where(eq(courseSteps.id, stepId))
      .for("update");
    const set =
      step!.kind === "text"
        ? { bodyMd: patch.bodyMd }
        : step!.kind === "video"
          ? { videoUrl: patch.videoUrl }
          : { maxPoints: patch.maxPoints, dueAt: patch.dueAt };
    await tx
      .update(courseSteps)
      .set({ ...set, updatedAt: new Date() })
      .where(eq(courseSteps.id, stepId));
    // Stored scores were frozen at answer time: keep them in line with the
    // new maximum (tests: all-or-nothing; problems: capped, never raised).
    const max = patch.maxPoints;
    if (max !== undefined && max !== step!.maxPoints) {
      if (step!.kind === "test") {
        await tx.execute(sql`
          UPDATE submissions SET score = CASE WHEN is_correct THEN ${max}::int ELSE 0 END,
            updated_at = now()
          WHERE step_id = ${stepId} AND kind = 'test'
        `);
      } else if (step!.kind === "problem") {
        await tx.execute(sql`
          UPDATE submissions SET score = ${max}::int, updated_at = now()
          WHERE step_id = ${stepId} AND kind = 'problem' AND score > ${max}::int
        `);
      }
    }
  });
}

export async function setStepHidden(ownerId: string, stepId: string, hidden: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, "step", stepId);
    await tx
      .update(courseSteps)
      .set({ hiddenAt: hidden ? new Date() : null })
      .where(eq(courseSteps.id, stepId));
  });
}

/** 5.3.2: one deadline for every graded (problem/test) step of a point. */
export async function setPointDueDate(
  ownerId: string,
  pointId: string,
  dueAt: Date | null
): Promise<number> {
  return db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, "point", pointId);
    const rows = await tx
      .update(courseSteps)
      .set({ dueAt, updatedAt: new Date() })
      .where(
        and(eq(courseSteps.pointId, pointId), inArray(courseSteps.kind, ["problem", "test"]))
      )
      .returning({ id: courseSteps.id });
    return rows.length;
  });
}

// ---- enrollments -----------------------------------------------------------

/**
 * Enroll (or re-enroll after removal). Idempotent. Returns the students
 * who were actually (re-)enrolled — already active ones are left out.
 */
export async function upsertEnrollment(
  tx: Pick<typeof db, "insert">,
  courseId: string,
  studentIds: string | string[]
): Promise<string[]> {
  const ids = typeof studentIds === "string" ? [studentIds] : studentIds;
  if (ids.length === 0) return [];
  const rows = await tx
    .insert(courseEnrollments)
    .values(ids.map((studentId) => ({ courseId, studentId })))
    .onConflictDoUpdate({
      target: [courseEnrollments.courseId, courseEnrollments.studentId],
      set: { removedAt: null, enrolledAt: new Date() },
      setWhere: isNotNull(courseEnrollments.removedAt),
    })
    .returning({ studentId: courseEnrollments.studentId });
  return rows.map((r) => r.studentId);
}

/**
 * Enroll students of the owner's current group into the owner's course.
 * The newly enrolled get a bot message (published courses only; a draft
 * announces itself when it is published). Returns their ids.
 */
export async function enrollStudents(
  ownerId: string,
  courseId: string,
  studentIds: string[]
): Promise<string[]> {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return [];
  const added = await db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, "course", courseId);
    const own = await tx
      .select({ id: teacherStudents.studentId })
      .from(teacherStudents)
      .where(
        and(
          eq(teacherStudents.teacherId, ownerId),
          inArray(teacherStudents.studentId, ids),
          isNull(teacherStudents.removedAt)
        )
      );
    if (own.length !== ids.length) throw new CourseRuleError("O'quvchi topilmadi");
    return upsertEnrollment(tx, courseId, ids);
  });
  await notifyEnrolled(courseId, added);
  return added;
}

/** Remove from the course; the row stays (removed_at) for history. */
export async function unenrollStudent(
  ownerId: string,
  courseId: string,
  studentId: string
): Promise<void> {
  await db.transaction(async (tx) => {
    await ownedCourseOf(tx, ownerId, "course", courseId);
    const rows = await tx
      .update(courseEnrollments)
      .set({ removedAt: new Date() })
      .where(
        and(
          eq(courseEnrollments.courseId, courseId),
          eq(courseEnrollments.studentId, studentId),
          isNull(courseEnrollments.removedAt)
        )
      )
      .returning({ studentId: courseEnrollments.studentId });
    if (rows.length === 0) throw new CourseRuleError("O'quvchi kursda emas");
  });
}

// ---- copy (roadmap 5.1.2) ----------------------------------------------------

/**
 * Copy `ownerId`'s course: settings and the whole tree (chapters → stages →
 * points → visible steps), as a new draft titled "… (nusxa)". Not copied:
 * students, enrollments, invites, submissions, progress and step deadlines
 * (a new group gets new dates), nor the import ids (`external_id`,
 * `import_batch_id`: they name the original). Bank problems/tests are
 * referenced, as in the original; text-step images keep pointing at the same files.
 */
export async function copyCourse(ownerId: string, courseId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [src] = await tx
      .select()
      .from(courses)
      .where(and(eq(courses.id, courseId), eq(courses.ownerId, ownerId)));
    if (!src) throw new CourseRuleError("Kurs topilmadi");
    const [copy] = await tx
      .insert(courses)
      .values({
        ownerId,
        title: `${src.title} (nusxa)`,
        descriptionMd: src.descriptionMd,
        sequentialUnlock: src.sequentialUnlock,
        solutionVisibility: src.solutionVisibility,
        completionRule: src.completionRule,
        maxAttempts: src.maxAttempts,
        programId: src.programId,
        position: src.position,
        outcome: src.outcome,
        requires: src.requires,
      })
      .returning({ id: courses.id });
    const newId = copy!.id;

    // Each level: one read, one multi-row insert; ids are minted here so
    // the old id → new id map needs no RETURNING round trip per row.
    const copyLevel = async (level: Exclude<NodeLevel, "step">, parentMap: Map<string, string>) => {
      const { table, parent } = LEVEL[level];
      const extra = sql.raw(level === "chapter" ? ", outcome, optional" : "");
      const map = new Map<string, string>();
      if (parentMap.size === 0) return map;
      const olds = sql.join([...parentMap.keys()].map((id) => sql`${id}::uuid`), sql`, `);
      const rows = (await tx.execute(sql`
        SELECT id, ${sql.raw(parent)} AS parent_id, title, position${extra} FROM ${sql.raw(table)}
        WHERE ${sql.raw(parent)} IN (${olds}) ORDER BY position, id
      `)) as unknown as Array<{
        id: string;
        parent_id: string;
        title: string;
        position: number;
        outcome?: string | null;
        optional?: boolean;
      }>;
      if (rows.length === 0) return map;
      for (const r of rows) map.set(r.id, crypto.randomUUID());
      const values = sql.join(
        rows.map(
          (r) =>
            sql`(${map.get(r.id)!}::uuid, ${parentMap.get(r.parent_id)!}::uuid, ${r.title}, ${r.position}::int${
              level === "chapter" ? sql`, ${r.outcome ?? null}::text, ${r.optional ?? false}::boolean` : sql``
            })`
        ),
        sql`, `
      );
      await tx.execute(sql`
        INSERT INTO ${sql.raw(table)} (id, ${sql.raw(parent)}, title, position${extra}) VALUES ${values}
      `);
      return map;
    };
    const chapters = await copyLevel("chapter", new Map([[courseId, newId]]));
    const stages = await copyLevel("stage", chapters);
    const points = await copyLevel("point", stages);
    if (points.size) {
      const steps = await tx
        .select()
        .from(courseSteps)
        .where(and(inArray(courseSteps.pointId, [...points.keys()]), isNull(courseSteps.hiddenAt)));
      if (steps.length) {
        await tx.insert(courseSteps).values(
          steps.map((s) => ({
            pointId: points.get(s.pointId)!,
            position: s.position,
            kind: s.kind,
            bodyMd: s.bodyMd,
            problemId: s.problemId,
            testQuestionId: s.testQuestionId,
            videoUrl: s.videoUrl,
            maxPoints: s.maxPoints,
          }))
        );
      }
    }
    return newId;
  });
}
