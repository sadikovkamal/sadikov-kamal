import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { examAttempts, examQuestions, exams, testQuestions, type Exam } from "@/db/schema";
import { audit } from "@/lib/audit";
import { stripMarkdownToPreview } from "@/lib/problems/queries";
import { rescore } from "./grading";
import { BEST_ATTEMPTS, closeOverdue } from "./student";

/** The admin's side of exams: build from the test bank, publish, read results. */

export class ExamRuleError extends Error {}

export const MAX_QUESTIONS = 200;

const optionalInt = (min: number, max: number, message: string) =>
  z.union([z.null(), z.number({ error: message }).int(message).min(min, message).max(max, message)]);

export const examSettings = z
  .object({
    kind: z.enum(["olympiad", "test"]),
    title: z.string().trim().min(1, "Nomini yozing").max(200, "Nomi juda uzun"),
    descriptionMd: z
      .string()
      .trim()
      .max(20_000, "Tavsif juda uzun")
      .transform((s) => s || null),
    audience: z.enum(["public", "link"]),
    startsAt: z.date().nullable(),
    endsAt: z.date().nullable(),
    durationMin: optionalInt(1, 600, "Davomiylik 1 dan 600 daqiqagacha"),
    maxAttempts: optionalInt(1, 100, "Urinishlar soni 1 dan 100 gacha"),
    shuffle: z.boolean(),
    wrongPenalty: z.number({ error: "Jarima: raqam kiriting" }).min(0, "Jarima manfiy bo'lmasin").max(100, "Jarima juda katta"),
    passPercent: optionalInt(1, 100, "O'tish chegarasi 1 dan 100 foizgacha"),
    review: z.enum(["submit", "end", "never"]),
    showRanking: z.boolean(),
  })
  .refine((s) => !s.startsAt || !s.endsAt || s.endsAt > s.startsAt, "Tugash vaqti boshlanishidan keyin bo'lsin");
export type ExamSettings = z.infer<typeof examSettings>;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The exam, locked; with whether anyone has started it. */
async function lock(tx: Tx, ownerId: string, id: string): Promise<{ exam: Exam; started: boolean }> {
  const [exam] = await tx
    .select()
    .from(exams)
    .where(and(eq(exams.id, id), eq(exams.ownerId, ownerId)))
    .for("update");
  if (!exam) throw new ExamRuleError("Topilmadi");
  const [a] = await tx.select({ id: examAttempts.id }).from(examAttempts).where(eq(examAttempts.examId, id)).limit(1);
  return { exam, started: !!a };
}

const lockedQuestions = () =>
  new ExamRuleError("O'quvchilar boshlagan: savollar va ballarni endi o'zgartirib bo'lmaydi");

export async function createExam(ownerId: string, kind: "olympiad" | "test"): Promise<string> {
  const [row] = await db
    .insert(exams)
    .values({
      ownerId,
      kind,
      title: kind === "olympiad" ? "Yangi olimpiada" : "Yangi test",
      durationMin: kind === "olympiad" ? 120 : 30,
      // A practice test shows its answers at once and may be repeated.
      ...(kind === "test" ? { review: "submit" as const, maxAttempts: null } : {}),
    })
    .returning({ id: exams.id });
  return row!.id;
}

/** `s`: already through `examSettings`. */
export async function updateExam(ownerId: string, id: string, s: ExamSettings): Promise<void> {
  await db.transaction(async (tx) => {
    const { exam, started } = await lock(tx, ownerId, id);
    if (exam.status === "published") requireWindow(s);
    if (started && s.shuffle !== exam.shuffle) {
      throw new ExamRuleError("O'quvchilar boshlagan: aralashtirishni endi o'zgartirib bo'lmaydi");
    }
    await tx.update(exams).set({ ...s, updatedAt: new Date() }).where(eq(exams.id, id));
    if (!started) return;
    // Running attempts follow the new times; finished ones the new penalty.
    await tx.execute(sql`
      UPDATE exam_attempts a
      SET deadline_at = least(a.started_at + make_interval(mins => e.duration_min), e.ends_at)
      FROM exams e WHERE e.id = a.exam_id AND e.id = ${id} AND a.submitted_at IS NULL
    `);
    if (s.wrongPenalty !== exam.wrongPenalty) {
      const done = await tx
        .select({ id: examAttempts.id })
        .from(examAttempts)
        .where(and(eq(examAttempts.examId, id), sql`${examAttempts.submittedAt} IS NOT NULL`));
      await rescore(tx, done.map((d) => d.id));
    }
  });
}

function requireWindow(s: Pick<ExamSettings, "kind" | "startsAt" | "endsAt">) {
  if (s.kind === "olympiad" && (!s.startsAt || !s.endsAt)) {
    throw new ExamRuleError("Olimpiadaning boshlanish va tugash vaqtini belgilang");
  }
}

export async function setExamStatus(ownerId: string, id: string, status: Exam["status"]): Promise<void> {
  await db.transaction(async (tx) => {
    const { exam, started } = await lock(tx, ownerId, id);
    if (exam.status === status) return;
    if (status === "draft" && started) {
      throw new ExamRuleError("O'quvchilar qatnashgan: qoralamaga qaytarib bo'lmaydi, arxivlash mumkin");
    }
    if (status === "published") {
      requireWindow(exam);
      const [q] = await tx.select({ id: examQuestions.questionId }).from(examQuestions).where(eq(examQuestions.examId, id)).limit(1);
      if (!q) throw new ExamRuleError("Avval kamida bitta savol qo'shing");
      if (exam.status === "draft" && exam.endsAt && exam.endsAt <= new Date()) {
        throw new ExamRuleError("Tugash vaqti o'tib ketgan");
      }
    }
    await tx.update(exams).set({ status, updatedAt: new Date() }).where(eq(exams.id, id));
    await audit(tx, { actorId: ownerId, action: `exam.${status}`, targetType: "exam", targetId: id, details: { title: exam.title } });
  });
}

export async function deleteExam(ownerId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { exam, started } = await lock(tx, ownerId, id);
    if (started) throw new ExamRuleError("O'quvchilar qatnashgan: o'chirib bo'lmaydi, arxivlang");
    await tx.delete(exams).where(eq(exams.id, id));
    await audit(tx, { actorId: ownerId, action: "exam.delete", targetType: "exam", targetId: id, details: { title: exam.title } });
  });
}

/** Append questions (known ones are skipped). Returns how many were added. */
async function append(tx: Tx, examId: string, ids: string[]): Promise<number> {
  const have = await tx
    .select({ id: examQuestions.questionId, position: examQuestions.position })
    .from(examQuestions)
    .where(eq(examQuestions.examId, examId));
  const known = new Set(have.map((h) => h.id));
  const fresh = [...new Set(ids)].filter((x) => !known.has(x));
  if (have.length + fresh.length > MAX_QUESTIONS) throw new ExamRuleError(`Ko'pi bilan ${MAX_QUESTIONS} ta savol`);
  if (fresh.length === 0) return 0;
  const start = Math.max(-1, ...have.map((h) => h.position)) + 1;
  await tx.insert(examQuestions).values(fresh.map((questionId, i) => ({ examId, questionId, position: start + i })));
  return fresh.length;
}

export async function addExamQuestions(ownerId: string, id: string, questionIds: string[]): Promise<number> {
  return db.transaction(async (tx) => {
    if ((await lock(tx, ownerId, id)).started) throw lockedQuestions();
    const own = questionIds.length
      ? await tx
          .select({ id: testQuestions.id })
          .from(testQuestions)
          .where(and(inArray(testQuestions.id, questionIds), eq(testQuestions.ownerId, ownerId)))
      : [];
    const mine = new Set(own.map((o) => o.id));
    return append(tx, id, questionIds.filter((q) => mine.has(q)));
  });
}

/** Random questions by topic (with everything under it) and level. */
export async function addRandomQuestions(
  ownerId: string,
  id: string,
  f: { count: number; topic: string | null; level: number | null }
): Promise<number> {
  return db.transaction(async (tx) => {
    if ((await lock(tx, ownerId, id)).started) throw lockedQuestions();
    const rows = (await tx.execute(sql`
      SELECT q.id FROM test_questions q
      WHERE q.owner_id = ${ownerId}
        AND NOT EXISTS (SELECT 1 FROM exam_questions eq WHERE eq.exam_id = ${id} AND eq.question_id = q.id)
        ${f.level === null ? sql`` : sql`AND q.level = ${f.level}`}
        ${
          f.topic === null
            ? sql``
            : sql`AND EXISTS (SELECT 1 FROM test_question_topics l WHERE l.question_id = q.id AND l.topic_id IN (
                WITH RECURSIVE sub AS (
                  SELECT t.id FROM topics t WHERE t.code = ${f.topic} AND t.owner_id = ${ownerId}
                  UNION SELECT c.id FROM topics c JOIN sub ON c.parent_id = sub.id)
                SELECT sub.id FROM sub))`
        }
      ORDER BY random() LIMIT ${f.count}
    `)) as unknown as Array<{ id: string }>;
    return append(tx, id, rows.map((r) => r.id));
  });
}

/** The list as the admin left it: order, points, and what was taken out. */
export async function saveExamQuestions(
  ownerId: string,
  id: string,
  list: { id: string; points: number }[]
): Promise<void> {
  await db.transaction(async (tx) => {
    if ((await lock(tx, ownerId, id)).started) throw lockedQuestions();
    const have = await tx.select({ id: examQuestions.questionId }).from(examQuestions).where(eq(examQuestions.examId, id));
    const known = new Set(have.map((h) => h.id));
    const keep = list.filter((q) => known.has(q.id));
    await tx.delete(examQuestions).where(eq(examQuestions.examId, id));
    if (keep.length) {
      await tx.insert(examQuestions).values(keep.map((q, position) => ({ examId: id, questionId: q.id, position, points: q.points })));
    }
    // A published exam must not run out of questions.
    else {
      const [e] = await tx.select({ status: exams.status }).from(exams).where(eq(exams.id, id));
      if (e!.status === "published") throw new ExamRuleError("Kamida bitta savol qolsin");
    }
  });
}

export async function listAdminExams(ownerId: string) {
  return (await db.execute(sql`
    SELECT e.id, e.kind, e.title, e.status, e.audience, e.starts_at AS "startsAt", e.ends_at AS "endsAt",
      e.duration_min AS "durationMin",
      (SELECT count(*)::int FROM exam_questions q WHERE q.exam_id = e.id) AS questions,
      (SELECT count(DISTINCT a.student_id)::int FROM exam_attempts a WHERE a.exam_id = e.id) AS people
    FROM exams e WHERE e.owner_id = ${ownerId}
    ORDER BY e.status = 'archived', coalesce(e.starts_at, e.created_at) DESC, e.id
  `)) as unknown as Array<{
    id: string;
    kind: Exam["kind"];
    title: string;
    status: Exam["status"];
    audience: Exam["audience"];
    startsAt: string | null;
    endsAt: string | null;
    durationMin: number | null;
    questions: number;
    people: number;
  }>;
}

export interface AdminExamQuestion {
  id: string;
  code: string;
  kind: "closed" | "open";
  /** Escaped, formulas rendered (stripMarkdownToPreview). */
  preview: string;
  level: number | null;
  isPublic: boolean;
  points: number;
}

export async function getAdminExam(ownerId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const [exam] = await db.select().from(exams).where(and(eq(exams.id, id), eq(exams.ownerId, ownerId)));
  if (!exam) return null;
  const [rows, [a]] = await Promise.all([
    db
      .select({
        id: testQuestions.id,
        code: testQuestions.code,
        kind: testQuestions.kind,
        bodyMd: testQuestions.bodyMd,
        level: testQuestions.level,
        isPublic: testQuestions.isPublic,
        points: examQuestions.points,
      })
      .from(examQuestions)
      .innerJoin(testQuestions, eq(testQuestions.id, examQuestions.questionId))
      .where(eq(examQuestions.examId, id))
      .orderBy(asc(examQuestions.position), asc(testQuestions.id)),
    db
      .select({ people: sql<number>`count(DISTINCT ${examAttempts.studentId})::int` })
      .from(examAttempts)
      .where(eq(examAttempts.examId, id)),
  ]);
  return {
    exam,
    people: a!.people,
    questions: rows.map(({ bodyMd, ...q }): AdminExamQuestion => ({ ...q, preview: stripMarkdownToPreview(bodyMd, 200) })),
  };
}

/** Everyone's best result, and how each question went. */
export async function examResults(ownerId: string, id: string) {
  const data = await getAdminExam(ownerId, id);
  if (!data) return null;
  await closeOverdue(id);
  const [people, perQuestion] = await Promise.all([
    db.execute(sql`
      WITH best AS (${BEST_ATTEMPTS(id)})
      SELECT b.*, rank() OVER (ORDER BY b.score DESC, b.seconds)::int AS place, s.telegram_id, s.tg_username,
        coalesce(ts.full_name, nullif(concat_ws(' ', s.first_name, s.last_name), ''), 'O''quvchi') AS name,
        (SELECT count(*)::int FROM exam_attempts x WHERE x.exam_id = ${id} AND x.student_id = s.id) AS attempts
      FROM best b JOIN students s ON s.id = b.student_id
      LEFT JOIN teacher_students ts ON ts.student_id = s.id AND ts.teacher_id = ${ownerId}
      ORDER BY place, name LIMIT 1000
    `) as unknown as Promise<
      Array<{
        id: string;
        place: number;
        name: string;
        tg_username: string | null;
        score: number;
        max_score: number;
        correct: number;
        wrong: number;
        seconds: number;
        attempts: number;
        submitted_at: string;
      }>
    >,
    db.execute(sql`
      SELECT eq.question_id AS id, count(x.*)::int AS answered, count(x.*) FILTER (WHERE x.is_correct)::int AS correct,
        (SELECT count(*)::int FROM exam_attempts a WHERE a.exam_id = ${id} AND a.submitted_at IS NOT NULL) AS total
      FROM exam_questions eq
      LEFT JOIN (exam_answers x JOIN exam_attempts a ON a.id = x.attempt_id AND a.submitted_at IS NOT NULL AND a.exam_id = ${id})
        ON x.question_id = eq.question_id
      WHERE eq.exam_id = ${id} GROUP BY eq.question_id
    `) as unknown as Promise<Array<{ id: string; answered: number; correct: number; total: number }>>,
  ]);
  const stats = new Map(perQuestion.map((q) => [q.id, q]));
  return {
    exam: data.exam,
    /** Everyone who began, handed in or not. */
    started: data.people,
    people,
    questions: data.questions.map((q) => {
      const s = stats.get(q.id);
      return { ...q, answered: s?.answered ?? 0, correct: s?.correct ?? 0, total: s?.total ?? 0 };
    }),
  };
}
