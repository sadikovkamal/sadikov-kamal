import "server-only";

import { sql } from "drizzle-orm";
import type { db } from "@/db";
import { checkAnswer, type QuestionForCheck } from "@/lib/tests/check-answer";

type Exec = Pick<typeof db, "execute">;
const uuids = (ids: string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

/** Answer keys of questions, as the checker reads them. */
export async function loadKeys(tx: Exec, questionIds: string[]): Promise<Map<string, QuestionForCheck>> {
  if (questionIds.length === 0) return new Map();
  const rows = (await tx.execute(sql`
    SELECT q.id, q.kind,
      (SELECT coalesce(json_agg(json_build_object('id', o.id, 'isCorrect', o.is_correct)), '[]')
        FROM test_options o WHERE o.question_id = q.id) AS options,
      (SELECT coalesce(json_agg(json_build_object(
          'text', a.answer_text, 'matchMode', a.match_mode, 'tolerance', a.tolerance)), '[]')
        FROM test_open_answers a WHERE a.question_id = q.id) AS answers
    FROM test_questions q WHERE q.id IN (${uuids(questionIds)})
  `)) as unknown as Array<{ id: string; kind: "closed" | "open"; options: never[]; answers: never[] }>;
  return new Map(
    rows.map((r) => [r.id, r.kind === "closed" ? { kind: r.kind, options: r.options } : { kind: r.kind, answers: r.answers }])
  );
}

/** Set right / wrong on the answers of `attemptIds` (one question or all). */
async function judge(tx: Exec, attemptIds: string[], questionId?: string): Promise<void> {
  const answers = (await tx.execute(sql`
    SELECT attempt_id, question_id, option_id, answer_text, is_correct FROM exam_answers
    WHERE attempt_id IN (${uuids(attemptIds)})
    ${questionId ? sql`AND question_id = ${questionId}` : sql``}
  `)) as unknown as Array<{
    attempt_id: string;
    question_id: string;
    option_id: string | null;
    answer_text: string | null;
    is_correct: boolean | null;
  }>;
  const keys = await loadKeys(tx, [...new Set(answers.map((a) => a.question_id))]);
  const changed = answers.flatMap((a) => {
    const key = keys.get(a.question_id);
    const ok = !!key && checkAnswer(key, { optionId: a.option_id, text: a.answer_text });
    return ok === a.is_correct ? [] : [sql`(${a.attempt_id}::uuid, ${a.question_id}::uuid, ${ok}::boolean)`];
  });
  if (changed.length === 0) return;
  await tx.execute(sql`
    UPDATE exam_answers x SET is_correct = v.ok
    FROM (VALUES ${sql.join(changed, sql`, `)}) AS v(attempt_id, question_id, ok)
    WHERE x.attempt_id = v.attempt_id AND x.question_id = v.question_id
  `);
}

/** Totals from the judged answers: points for right ones, minus the penalty, never below 0. */
export async function rescore(tx: Exec, attemptIds: string[]): Promise<void> {
  if (attemptIds.length === 0) return;
  await tx.execute(sql`
    UPDATE exam_attempts a SET
      correct = t.correct, wrong = t.wrong, max_score = t.max_score,
      score = greatest(0, round((t.points - e.wrong_penalty * t.wrong)::numeric, 2))::double precision
    FROM exams e, (
      SELECT m.id,
        count(*) FILTER (WHERE x.is_correct)::int AS correct,
        count(*) FILTER (WHERE x.is_correct = false)::int AS wrong,
        coalesce(sum(eq.points), 0) AS max_score,
        coalesce(sum(eq.points) FILTER (WHERE x.is_correct), 0) AS points
      FROM exam_attempts m
      JOIN exam_questions eq ON eq.exam_id = m.exam_id
      LEFT JOIN exam_answers x ON x.question_id = eq.question_id AND x.attempt_id = m.id
      WHERE m.id IN (${uuids(attemptIds)}) GROUP BY m.id
    ) t
    WHERE e.id = a.exam_id AND a.id = t.id
  `);
}

/** Judge and total whole attempts (they are being handed in). */
export async function gradeAttempts(tx: Exec, attemptIds: string[]): Promise<void> {
  if (attemptIds.length === 0) return;
  await judge(tx, attemptIds);
  await rescore(tx, attemptIds);
}

/**
 * The key of a question changed: finished exams and public practice
 * follow it, like course submissions do.
 */
export async function regradeQuestion(tx: Exec, questionId: string): Promise<void> {
  const rows = (await tx.execute(sql`
    SELECT a.id FROM exam_attempts a JOIN exam_answers x ON x.attempt_id = a.id
    WHERE x.question_id = ${questionId} AND a.submitted_at IS NOT NULL
  `)) as unknown as Array<{ id: string }>;
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    await judge(tx, ids, questionId);
    await rescore(tx, ids);
  }
  const key = (await loadKeys(tx, [questionId])).get(questionId);
  if (!key) return;
  const practice = (await tx.execute(sql`
    SELECT student_id, option_id, answer_text, is_correct FROM question_practice WHERE question_id = ${questionId}
  `)) as unknown as Array<{ student_id: string; option_id: string | null; answer_text: string | null; is_correct: boolean }>;
  const flipped = practice.filter(
    (p) => checkAnswer(key, { optionId: p.option_id, text: p.answer_text }) !== p.is_correct
  );
  if (flipped.length) {
    await tx.execute(sql`
      UPDATE question_practice SET is_correct = NOT is_correct
      WHERE question_id = ${questionId} AND student_id IN (${uuids(flipped.map((p) => p.student_id))})
    `);
  }
}

/** Teacher-facing refusal when exams use any of the questions, or null. */
export async function usedInExamsMessage(tx: Exec, questionIds: string[]): Promise<string | null> {
  if (questionIds.length === 0) return null;
  const rows = (await tx.execute(sql`
    SELECT DISTINCT e.title FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id
    WHERE eq.question_id IN (${uuids(questionIds)}) LIMIT 3
  `)) as unknown as Array<{ title: string }>;
  return rows.length
    ? `Bu test «${rows.map((r) => r.title).join("», «")}» olimpiadasida ishlatilgan. Avval uni o'sha yerdan olib tashlang.`
    : null;
}
