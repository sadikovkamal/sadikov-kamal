import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { StudentStepError } from "@/lib/courses/student";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { gradeAttempts, loadKeys } from "./grading";
import { canReview, deadlineOf, examPhase, percentOf, shuffled, type ExamPhase } from "./rules";

/**
 * Taking an exam in the Mini App. The clock is the server's: a deadline is
 * fixed when the attempt starts, answers are refused after it, and an
 * attempt nobody handed in is handed in by the next read or by the cron.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An answer sent in the last second may arrive a moment late. */
const GRACE_MS = 3000;
const notFound = () => new StudentStepError(404, "Topilmadi");
const md = (s: string) => resolveImageRefs(s, getR2PublicUrlOrEmpty());
const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

interface ExamRow {
  id: string;
  kind: "olympiad" | "test";
  title: string;
  description_md: string | null;
  audience: "public" | "link";
  starts_at: Date | string | null;
  ends_at: Date | string | null;
  duration_min: number | null;
  max_attempts: number | null;
  shuffle: boolean;
  wrong_penalty: number;
  pass_percent: number | null;
  review: "submit" | "end" | "never";
  show_ranking: boolean;
}

export interface ExamCard {
  id: string;
  kind: "olympiad" | "test";
  title: string;
  phase: ExamPhase;
  startsAt: string | null;
  endsAt: string | null;
  durationMin: number | null;
  questions: number;
  maxScore: number;
  /** Students who took part. */
  people: number;
  /** An attempt of mine is running. */
  running: boolean;
  /** My best finished result. */
  best: { score: number; maxScore: number; percent: number } | null;
}

/** Public exams, plus link-only ones this student already took. */
export async function listExams(studentId: string, limit = 100): Promise<ExamCard[]> {
  const rows = (await db.execute(sql`
    SELECT e.id, e.kind, e.title, e.starts_at, e.ends_at, e.duration_min,
      q.n AS questions, q.points AS max_score, p.people, m.running, m.score, m.my_max
    FROM exams e
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS n, coalesce(sum(points), 0) AS points FROM exam_questions WHERE exam_id = e.id) q
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT student_id)::int AS people FROM exam_attempts WHERE exam_id = e.id) p
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS n,
        coalesce(bool_or(submitted_at IS NULL AND (deadline_at IS NULL OR deadline_at > now())), false) AS running,
        max(score) AS score, max(max_score) AS my_max
      FROM exam_attempts WHERE exam_id = e.id AND student_id = ${studentId}) m
    WHERE e.status = 'published' AND (e.audience = 'public' OR m.n > 0)
    ORDER BY e.ends_at IS NOT NULL AND e.ends_at <= now(),
      CASE WHEN e.ends_at > now() OR e.ends_at IS NULL THEN e.starts_at END NULLS LAST,
      e.ends_at DESC NULLS LAST, e.created_at DESC
    LIMIT ${limit}
  `)) as unknown as Array<
    Pick<ExamRow, "id" | "kind" | "title" | "starts_at" | "ends_at" | "duration_min"> & {
      questions: number;
      max_score: number;
      people: number;
      running: boolean;
      score: number | null;
      my_max: number | null;
    }
  >;
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    phase: examPhase({ startsAt: r.starts_at, endsAt: r.ends_at }),
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    durationMin: r.duration_min,
    questions: r.questions,
    maxScore: Number(r.max_score),
    people: r.people,
    running: r.running,
    best:
      r.score === null
        ? null
        : { score: r.score, maxScore: r.my_max ?? 0, percent: percentOf(r.score, r.my_max ?? 0) },
  }));
}

async function publishedExam(examId: string): Promise<ExamRow> {
  if (!UUID.test(examId)) throw notFound();
  const [e] = (await db.execute(sql`
    SELECT * FROM exams WHERE id = ${examId} AND status = 'published'
  `)) as unknown as ExamRow[];
  if (!e) throw notFound();
  return e;
}

/** Hand in every attempt whose time is over (of one exam, or all). */
export async function closeOverdue(examId?: string): Promise<number> {
  const rows = (await db.execute(sql`
    SELECT id FROM exam_attempts
    WHERE submitted_at IS NULL AND deadline_at < now() - interval '5 seconds'
      ${examId ? sql`AND exam_id = ${examId}` : sql``}
    LIMIT 500
  `)) as unknown as Array<{ id: string }>;
  for (const r of rows) await finish(r.id);
  return rows.length;
}

/** Hand an attempt in: judged once, whoever comes first. */
async function finish(attemptId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // The guard and the row lock are one statement: a second call finds nothing.
    const done = (await tx.execute(sql`
      UPDATE exam_attempts SET submitted_at = least(now(), coalesce(deadline_at, now()))
      WHERE id = ${attemptId} AND submitted_at IS NULL RETURNING id
    `)) as unknown as unknown[];
    if (done.length) await gradeAttempts(tx, [attemptId]);
  });
}

interface AttemptRow {
  id: string;
  exam_id: string;
  attempt_no: number;
  started_at: Date | string;
  deadline_at: Date | string | null;
  submitted_at: Date | string | null;
  score: number | null;
  max_score: number | null;
  correct: number | null;
  wrong: number | null;
}

const isOver = (a: AttemptRow) => !!a.deadline_at && new Date(a.deadline_at).getTime() + GRACE_MS < Date.now();

const attemptView = (a: AttemptRow) => ({
  id: a.id,
  no: a.attempt_no,
  startedAt: iso(a.started_at),
  submittedAt: iso(a.submitted_at),
  score: a.score ?? 0,
  maxScore: a.max_score ?? 0,
  percent: percentOf(a.score ?? 0, a.max_score ?? 0),
  correct: a.correct ?? 0,
  wrong: a.wrong ?? 0,
});

async function myAttempts(studentId: string, examId: string): Promise<AttemptRow[]> {
  const load = async () =>
    (await db.execute(sql`
      SELECT * FROM exam_attempts WHERE exam_id = ${examId} AND student_id = ${studentId} ORDER BY attempt_no DESC
    `)) as unknown as AttemptRow[];
  const rows = await load();
  const over = rows.find((a) => !a.submitted_at && isOver(a));
  if (!over) return rows;
  await finish(over.id);
  return load();
}

/** The exam's own page: rules, my attempts, what I may do now. */
export async function getExam(studentId: string, examId: string) {
  const e = await publishedExam(examId);
  const [attempts, [info]] = await Promise.all([
    myAttempts(studentId, examId),
    db.execute(sql`
      SELECT (SELECT count(*)::int FROM exam_questions WHERE exam_id = ${examId}) AS questions,
        (SELECT coalesce(sum(points), 0) FROM exam_questions WHERE exam_id = ${examId}) AS max_score,
        (SELECT count(DISTINCT student_id)::int FROM exam_attempts WHERE exam_id = ${examId}) AS people,
        EXISTS (SELECT 1 FROM exam_reminders WHERE exam_id = ${examId} AND student_id = ${studentId}) AS reminded
    `) as unknown as Promise<Array<{ questions: number; max_score: number; people: number; reminded: boolean }>>,
  ]);
  const phase = examPhase({ startsAt: e.starts_at, endsAt: e.ends_at });
  const running = attempts.find((a) => !a.submitted_at) ?? null;
  const left = e.max_attempts === null ? null : Math.max(0, e.max_attempts - attempts.length);
  return {
    id: e.id,
    kind: e.kind,
    title: e.title,
    descriptionMd: e.description_md ? md(e.description_md) : null,
    phase,
    startsAt: iso(e.starts_at),
    endsAt: iso(e.ends_at),
    durationMin: e.duration_min,
    maxAttempts: e.max_attempts,
    attemptsLeft: left,
    wrongPenalty: e.wrong_penalty,
    passPercent: e.pass_percent,
    review: e.review,
    showRanking: e.show_ranking,
    questions: info!.questions,
    maxScore: Number(info!.max_score),
    people: info!.people,
    reminded: info!.reminded,
    runningId: running?.id ?? null,
    canStart: !running && phase === "open" && left !== 0,
    attempts: attempts.filter((a) => a.submitted_at).map(attemptView),
  };
}

/** Start an attempt, or go on with the running one. */
export async function startExam(studentId: string, examId: string): Promise<{ attemptId: string }> {
  const e = await publishedExam(examId);
  const attempts = await myAttempts(studentId, examId);
  const running = attempts.find((a) => !a.submitted_at);
  if (running) return { attemptId: running.id };
  const phase = examPhase({ startsAt: e.starts_at, endsAt: e.ends_at });
  if (phase === "soon") throw new StudentStepError(409, "Hali boshlanmagan");
  if (phase === "ended") throw new StudentStepError(409, "Vaqti tugagan");
  if (e.max_attempts !== null && attempts.length >= e.max_attempts) {
    throw new StudentStepError(409, "Urinishlar tugagan");
  }
  const now = new Date();
  const deadline = deadlineOf({ durationMin: e.duration_min, endsAt: e.ends_at ? new Date(e.ends_at) : null }, now);
  // The next number is unique per student: a double tap inserts once.
  const [made] = (await db.execute(sql`
    INSERT INTO exam_attempts (exam_id, student_id, attempt_no, started_at, deadline_at)
    VALUES (${examId}, ${studentId}, ${(attempts[0]?.attempt_no ?? 0) + 1}, ${now.toISOString()}::timestamptz,
      ${deadline?.toISOString() ?? null}::timestamptz)
    ON CONFLICT DO NOTHING RETURNING id
  `)) as unknown as Array<{ id: string }>;
  if (made) return { attemptId: made.id };
  const again = (await myAttempts(studentId, examId)).find((a) => !a.submitted_at);
  if (!again) throw new StudentStepError(409, "Boshlab bo'lmadi. Qayta urinib ko'ring.");
  return { attemptId: again.id };
}

async function ownAttempt(studentId: string, attemptId: string): Promise<{ a: AttemptRow; e: ExamRow }> {
  if (!UUID.test(attemptId)) throw notFound();
  const load = async () =>
    (
      (await db.execute(sql`
        SELECT * FROM exam_attempts WHERE id = ${attemptId} AND student_id = ${studentId}
      `)) as unknown as AttemptRow[]
    )[0];
  let a = await load();
  if (!a) throw notFound();
  const e = await publishedExam(a.exam_id);
  if (!a.submitted_at && isOver(a)) {
    await finish(a.id);
    a = (await load())!;
  }
  return { a, e };
}

export interface AttemptQuestion {
  id: string;
  points: number;
  kind: "closed" | "open";
  numeric: boolean;
  bodyMd: string;
  options: { id: string; bodyMd: string }[];
  answer: { optionId: string | null; text: string | null } | null;
}

/** A running attempt's questions, or a finished one's result and review. */
export async function getAttempt(studentId: string, attemptId: string) {
  const { a, e } = await ownAttempt(studentId, attemptId);
  const finished = !!a.submitted_at;
  const review = finished && canReview({ review: e.review, endsAt: e.ends_at });
  const base = {
    exam: {
      id: e.id,
      title: e.title,
      kind: e.kind,
      endsAt: iso(e.ends_at),
      review: e.review,
      passPercent: e.pass_percent,
      showRanking: e.show_ranking,
    },
    /** Seconds left by the server's clock; null = no limit. */
    secondsLeft: a.deadline_at ? Math.max(0, (new Date(a.deadline_at).getTime() - Date.now()) / 1000) : null,
    result: finished ? attemptView(a) : null,
  };
  if (finished && !review) return { ...base, questions: null, review: null };

  const rows = (await db.execute(sql`
    SELECT q.id, eq.points, q.kind, q.body_md, q.explanation_md,
      (SELECT coalesce(json_agg(json_build_object('id', o.id, 'bodyMd', o.body_md) ORDER BY o.position), '[]')
        FROM test_options o WHERE o.question_id = q.id) AS options,
      (SELECT coalesce(bool_and(x.match_mode = 'number'), false)
        FROM test_open_answers x WHERE x.question_id = q.id) AS numeric,
      x.option_id, x.answer_text, x.is_correct, x.attempt_id IS NOT NULL AS answered
    FROM exam_questions eq
    JOIN test_questions q ON q.id = eq.question_id
    LEFT JOIN exam_answers x ON x.question_id = q.id AND x.attempt_id = ${a.id}
    WHERE eq.exam_id = ${e.id}
    ORDER BY eq.position, q.id
  `)) as unknown as Array<{
    id: string;
    points: number;
    kind: "closed" | "open";
    body_md: string;
    explanation_md: string | null;
    options: { id: string; bodyMd: string }[];
    numeric: boolean;
    option_id: string | null;
    answer_text: string | null;
    is_correct: boolean | null;
    answered: boolean;
  }>;
  const ordered = e.shuffle ? shuffled(rows, a.id) : rows;
  const questions: AttemptQuestion[] = ordered.map((q) => ({
    id: q.id,
    points: q.points,
    kind: q.kind,
    numeric: q.numeric,
    bodyMd: md(q.body_md),
    options: (e.shuffle ? shuffled(q.options, a.id) : q.options).map((o) => ({ id: o.id, bodyMd: md(o.bodyMd) })),
    answer: q.answered ? { optionId: q.option_id, text: q.answer_text } : null,
  }));
  if (!review) return { ...base, questions, review: null };
  const keys = await loadKeys(db, rows.map((r) => r.id));
  return {
    ...base,
    questions,
    review: Object.fromEntries(
      rows.map((r) => {
        const key = keys.get(r.id);
        return [
          r.id,
          {
            isCorrect: r.answered ? !!r.is_correct : null,
            correctOptionId: key?.kind === "closed" ? (key.options.find((o) => o.isCorrect)?.id ?? null) : null,
            answers: key?.kind === "open" ? key.answers.map((x) => x.text) : [],
            explanationMd: r.explanation_md ? md(r.explanation_md) : null,
          },
        ];
      })
    ),
  };
}

/** Save one answer of a running attempt; an empty one takes it back. */
export async function saveAnswer(
  studentId: string,
  attemptId: string,
  raw: { questionId?: unknown; optionId?: unknown; text?: unknown }
): Promise<{ ok: true }> {
  const questionId = typeof raw.questionId === "string" && UUID.test(raw.questionId) ? raw.questionId : null;
  if (!questionId || !UUID.test(attemptId)) throw notFound();
  const optionId = typeof raw.optionId === "string" && UUID.test(raw.optionId) ? raw.optionId : null;
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (text.length > 200) throw new StudentStepError(400, "Javob juda uzun (200 belgigacha)");
  await db.transaction(async (tx) => {
    // FOR SHARE: handing in waits for this answer, or this answer is refused.
    const [q] = (await tx.execute(sql`
      SELECT a.submitted_at, a.deadline_at, q.kind,
        EXISTS (SELECT 1 FROM test_options o WHERE o.id = ${optionId}::uuid AND o.question_id = q.id) AS own_option
      FROM exam_attempts a
      JOIN exams e ON e.id = a.exam_id AND e.status = 'published'
      JOIN exam_questions eq ON eq.exam_id = a.exam_id AND eq.question_id = ${questionId}
      JOIN test_questions q ON q.id = eq.question_id
      WHERE a.id = ${attemptId} AND a.student_id = ${studentId}
      FOR SHARE OF a
    `)) as unknown as Array<{
      submitted_at: Date | string | null;
      deadline_at: Date | string | null;
      kind: "closed" | "open";
      own_option: boolean;
    }>;
    if (!q) throw notFound();
    if (q.submitted_at || (q.deadline_at && new Date(q.deadline_at).getTime() + GRACE_MS < Date.now())) {
      throw new StudentStepError(409, "Vaqt tugagan yoki ish topshirilgan");
    }
    if (q.kind === "closed" ? !optionId : !text) {
      await tx.execute(sql`DELETE FROM exam_answers WHERE attempt_id = ${attemptId} AND question_id = ${questionId}`);
      return;
    }
    if (q.kind === "closed" && !q.own_option) throw new StudentStepError(400, "Variant topilmadi");
    await tx.execute(sql`
      INSERT INTO exam_answers (attempt_id, question_id, option_id, answer_text)
      VALUES (${attemptId}, ${questionId}, ${q.kind === "closed" ? optionId : null}, ${q.kind === "open" ? text : null})
      ON CONFLICT (attempt_id, question_id)
      DO UPDATE SET option_id = excluded.option_id, answer_text = excluded.answer_text, updated_at = now()
    `);
  });
  return { ok: true };
}

export async function submitAttempt(studentId: string, attemptId: string): Promise<{ ok: true }> {
  const { a } = await ownAttempt(studentId, attemptId);
  if (!a.submitted_at) await finish(a.id);
  return { ok: true };
}

export async function setReminder(studentId: string, examId: string, on: boolean): Promise<{ reminded: boolean }> {
  const e = await publishedExam(examId);
  if (on && examPhase({ startsAt: e.starts_at, endsAt: e.ends_at }) !== "soon") {
    throw new StudentStepError(409, "Allaqachon boshlangan");
  }
  await db.execute(
    on
      ? sql`INSERT INTO exam_reminders (exam_id, student_id) VALUES (${examId}, ${studentId}) ON CONFLICT DO NOTHING`
      : sql`DELETE FROM exam_reminders WHERE exam_id = ${examId} AND student_id = ${studentId}`
  );
  return { reminded: on };
}

/** What other students see: "Ali V." — never a username or an id. */
export const PUBLIC_NAME = sql`trim(coalesce(nullif(trim(s.first_name), ''), 'O''quvchi')
  || coalesce(' ' || nullif(left(trim(s.last_name), 1), '') || '.', ''))`;

/** Best attempt per student: more points first, then less time. */
export const BEST_ATTEMPTS = (examId: string) => sql`
  SELECT DISTINCT ON (student_id) id, student_id, score, max_score, correct, wrong, attempt_no, submitted_at,
    extract(epoch FROM submitted_at - started_at)::int AS seconds
  FROM exam_attempts WHERE exam_id = ${examId} AND submitted_at IS NOT NULL
  ORDER BY student_id, score DESC, submitted_at - started_at`;

export async function examRanking(studentId: string, examId: string) {
  const e = await publishedExam(examId);
  if (!e.show_ranking) throw new StudentStepError(403, "Bu yerda reyting ko'rsatilmaydi");
  await closeOverdue(examId);
  const rows = (await db.execute(sql`
    WITH best AS (${BEST_ATTEMPTS(examId)}), ranked AS (
      SELECT *, rank() OVER (ORDER BY score DESC, seconds)::int AS place, count(*) OVER ()::int AS total FROM best)
    SELECT r.place, r.total, r.score, r.max_score, r.seconds, ${PUBLIC_NAME} AS name, r.student_id = ${studentId} AS me
    FROM ranked r JOIN students s ON s.id = r.student_id
    WHERE r.place <= 100 OR r.student_id = ${studentId}
    ORDER BY r.place, r.student_id LIMIT 101
  `)) as unknown as Array<{
    place: number;
    total: number;
    score: number;
    max_score: number;
    seconds: number;
    name: string;
    me: boolean;
  }>;
  return {
    title: e.title,
    phase: examPhase({ startsAt: e.starts_at, endsAt: e.ends_at }),
    total: rows[0]?.total ?? 0,
    rows: rows.map((r) => ({ place: r.place, name: r.name, score: r.score, maxScore: r.max_score, seconds: r.seconds, me: r.me })),
  };
}
