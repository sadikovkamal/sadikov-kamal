import "server-only";

import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { StudentStepError } from "@/lib/courses/student";
import { likeEscape, stripMarkdownToPreview } from "@/lib/problems/queries";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { checkAnswer, parseNumber } from "@/lib/tests/check-answer";
import { loadKeys } from "@/lib/exams/grading";
import { PUBLIC_NAME } from "@/lib/exams/student";

/**
 * The public side of the bank in the Mini App: problems and test questions
 * marked "ochiq". Private ones answer 404 here, whoever asks.
 *
 * Two leaks are closed on purpose: an item a course uses keeps its answer
 * and solution to itself (there they are for the mentor only), and a
 * question of an exam that hasn't ended is left out until it has.
 */

const md = (s: string) => resolveImageRefs(s, getR2PublicUrlOrEmpty());
const notFound = () => new StudentStepError(404, "Topilmadi");

export type BankKind = "problem" | "test";

const LIVE_EXAM = (id: SQL) => sql`EXISTS (
  SELECT 1 FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id
  WHERE eq.question_id = ${id} AND e.status = 'published' AND e.ends_at > now())`;
const PUBLIC_QUESTION = sql`x.is_public AND NOT ${LIVE_EXAM(sql`x.id`)}`;

const IN_COURSE = (kind: BankKind) =>
  sql`EXISTS (SELECT 1 FROM course_steps cs WHERE cs.${sql.raw(kind === "problem" ? "problem_id" : "test_question_id")} = x.id)`;

/** "Points" of an item: its level, at least 1. */
const WORTH = sql`greatest(1, coalesce(x.level, 1))`;

/** The table, its topic links and what this student did with a row. */
const PARTS = {
  problem: {
    table: sql`problems`,
    links: sql`problem_topics l`,
    linkId: sql`l.problem_id`,
    mine: sql`problem_practice p`,
    mineId: sql`p.problem_id`,
    solved: sql`p.solved_at IS NOT NULL`,
    tried: sql`p.solved_at IS NULL AND (p.tries > 0 OR p.revealed_at IS NOT NULL)`,
    visible: sql`x.is_public`,
  },
  test: {
    table: sql`test_questions`,
    links: sql`test_question_topics l`,
    linkId: sql`l.question_id`,
    mine: sql`question_practice p`,
    mineId: sql`p.question_id`,
    solved: sql`coalesce(p.is_correct, false)`,
    tried: sql`p.is_correct = false`,
    visible: PUBLIC_QUESTION,
  },
} as const;

export interface BankFilters {
  kind: BankKind;
  q?: string;
  topic?: string;
  level?: number;
  status?: "new" | "solved" | "tried";
}

export interface BankRow {
  code: string;
  /** Escaped, formulas rendered (stripMarkdownToPreview). */
  preview: string;
  level: number | null;
  topic: string | null;
  /** Students who solved it. */
  solvedBy: number;
  state: "solved" | "tried" | null;
}

const PAGE = 20;

function conditions(f: BankFilters): SQL {
  const t = PARTS[f.kind];
  const conds: SQL[] = [t.visible];
  const q = f.q?.trim().slice(0, 100);
  if (q) {
    conds.push(sql`(to_tsvector('simple', x.body_md) @@ websearch_to_tsquery('simple', ${q})
      OR x.body_md ILIKE ${`%${likeEscape(q)}%`} OR x.code = ${q.toUpperCase()})`);
  }
  if (f.level !== undefined) conds.push(sql`x.level = ${f.level}`);
  if (f.topic) {
    // The topic with everything under it.
    conds.push(sql`EXISTS (
      SELECT 1 FROM ${t.links} WHERE ${t.linkId} = x.id AND l.topic_id IN (
        WITH RECURSIVE sub AS (
          SELECT id FROM topics WHERE code = ${f.topic}
          UNION SELECT c.id FROM topics c JOIN sub ON c.parent_id = sub.id)
        SELECT id FROM sub))`);
  }
  if (f.status === "solved") conds.push(t.solved);
  if (f.status === "tried") conds.push(t.tried);
  if (f.status === "new") conds.push(sql`p.student_id IS NULL`);
  return sql.join(conds, sql` AND `);
}

export async function listBank(studentId: string, f: BankFilters, page: number) {
  const t = PARTS[f.kind];
  const from = sql`FROM ${t.table} x LEFT JOIN ${t.mine} ON ${t.mineId} = x.id AND p.student_id = ${studentId}
    WHERE ${conditions(f)}`;
  const [rows, [count]] = await Promise.all([
    db.execute(sql`
      SELECT x.code, x.body_md, x.level, ${t.solved} AS solved, ${t.tried} AS tried,
        (SELECT tp.name FROM ${t.links} JOIN topics tp ON tp.id = l.topic_id
          WHERE ${t.linkId} = x.id ORDER BY tp.code LIMIT 1) AS topic,
        ${
          f.kind === "problem"
            ? sql`(SELECT count(*)::int FROM problem_practice o WHERE o.problem_id = x.id AND o.solved_at IS NOT NULL)`
            : sql`(SELECT count(*)::int FROM question_practice o WHERE o.question_id = x.id AND o.is_correct)`
        } AS solved_by
      ${from} ORDER BY x.created_at DESC, x.id DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}
    `) as unknown as Promise<
      Array<{
        code: string;
        body_md: string;
        level: number | null;
        topic: string | null;
        solved: boolean | null;
        tried: boolean | null;
        solved_by: number;
      }>
    >,
    db.execute(sql`SELECT count(*)::int AS n ${from}`) as unknown as Promise<Array<{ n: number }>>,
  ]);
  return {
    total: count!.n,
    pages: Math.max(1, Math.ceil(count!.n / PAGE)),
    rows: rows.map(
      (r): BankRow => ({
        code: r.code,
        preview: stripMarkdownToPreview(r.body_md, 180),
        level: r.level,
        topic: r.topic,
        solvedBy: r.solved_by,
        state: r.solved ? "solved" : r.tried ? "tried" : null,
      })
    ),
  };
}

export interface BankTopic {
  code: string;
  name: string;
  count: number;
  solved: number;
}

/**
 * Top-level topics with how many public items lie under each (and how many
 * of them this student solved). One root for everything ("Matematika")
 * would be a useless filter, so then its children are listed instead.
 */
export async function bankTopics(studentId: string, kind: BankKind): Promise<BankTopic[]> {
  const t = PARTS[kind];
  const rows = (await db.execute(sql`
    WITH RECURSIVE up AS (
      SELECT x.id AS item, coalesce(${t.solved}, false) AS solved, l.topic_id AS node
      FROM ${t.table} x JOIN ${t.links} ON ${t.linkId} = x.id
      LEFT JOIN ${t.mine} ON ${t.mineId} = x.id AND p.student_id = ${studentId}
      WHERE ${t.visible}
      UNION
      SELECT up.item, up.solved, tp.parent_id FROM up JOIN topics tp ON tp.id = up.node
      WHERE tp.parent_id IS NOT NULL
    )
    SELECT tp.id, tp.code, tp.name, tp.parent_id, count(DISTINCT up.item)::int AS count,
      count(DISTINCT up.item) FILTER (WHERE up.solved)::int AS solved
    FROM up JOIN topics tp ON tp.id = up.node GROUP BY tp.id ORDER BY tp.code
  `)) as unknown as Array<BankTopic & { id: string; parent_id: string | null }>;
  let level = rows.filter((r) => r.parent_id === null);
  for (;;) {
    const children = level.length === 1 ? rows.filter((r) => r.parent_id === level[0]!.id) : [];
    if (children.length < 2) break;
    level = children;
  }
  return level.map(({ code, name, count, solved }) => ({ code, name, count, solved }));
}

/**
 * The number a typed answer is compared with, or null when the stored
 * answer is anything more than one plain number (a pair, a formula, text).
 */
export function numericAnswer(answerMd: string | null): string | null {
  if (!answerMd) return null;
  const s = answerMd
    .replace(/\\[dt]?frac\{([+-]?\d+)\}\{(\d+)\}/g, "$1/$2")
    .replace(/\$|\\\(|\\\)|\*\*|\\,/g, "")
    .replace(/\{,\}/g, ",")
    .trim()
    .replace(/^[a-zA-Z]\s*=\s*/, "")
    .replace(/\.$/, "")
    .trim();
  // "1, 2" is two answers, not 1.2.
  if (/[,;]\s/.test(s)) return null;
  return parseNumber(s) === null ? null : s;
}

interface ProblemRow {
  id: string;
  code: string;
  body_md: string;
  answer_md: string | null;
  original_md: string | null;
  original_lang: string | null;
  level: number | null;
  source: string | null;
  in_course: boolean;
  tries: number | null;
  verified: boolean | null;
  solved_at: Date | string | null;
  revealed_at: Date | string | null;
}

async function publicProblem(studentId: string, code: string): Promise<ProblemRow> {
  const [p] = /^P\d{1,12}$/.test(code)
    ? ((await db.execute(sql`
        SELECT x.id, x.code, x.body_md, x.answer_md, x.original_md, x.original_lang, x.level, s.name AS source,
          ${IN_COURSE("problem")} AS in_course, p.tries, p.verified, p.solved_at, p.revealed_at
        FROM problems x LEFT JOIN sources s ON s.id = x.source_id
        LEFT JOIN problem_practice p ON p.problem_id = x.id AND p.student_id = ${studentId}
        WHERE x.code = ${code} AND x.is_public
      `)) as unknown as ProblemRow[])
    : [];
  if (!p) throw notFound();
  return p;
}

/** The next / previous public item in list order (newest first). */
async function neighbours(kind: BankKind, id: string) {
  const t = PARTS[kind];
  const side = (next: boolean) => sql`(
    SELECT x.code FROM ${t.table} x, ${t.table} me
    WHERE me.id = ${id} AND ${t.visible}
      AND (x.created_at, x.id) ${next ? sql`<` : sql`>`} (me.created_at, me.id)
    ORDER BY x.created_at ${next ? sql`DESC` : sql`ASC`}, x.id ${next ? sql`DESC` : sql`ASC`} LIMIT 1)`;
  const [r] = (await db.execute(sql`SELECT ${side(false)} AS prev, ${side(true)} AS next`)) as unknown as Array<{
    prev: string | null;
    next: string | null;
  }>;
  return r!;
}

const topicNames = async (kind: BankKind, id: string) => {
  const t = PARTS[kind];
  const rows = (await db.execute(sql`
    SELECT tp.name FROM ${t.links} JOIN topics tp ON tp.id = l.topic_id WHERE ${t.linkId} = ${id} ORDER BY tp.code
  `)) as unknown as Array<{ name: string }>;
  return rows.map((r) => r.name);
};

export async function getPublicProblem(studentId: string, code: string) {
  const p = await publicProblem(studentId, code);
  const open = !!(p.solved_at || p.revealed_at) && !p.in_course;
  const [topics, near, images, solutions, [stats]] = await Promise.all([
    topicNames("problem", p.id),
    neighbours("problem", p.id),
    db.execute(sql`SELECT storage_key, alt_text FROM images WHERE problem_id = ${p.id} ORDER BY created_at`) as unknown as Promise<
      Array<{ storage_key: string; alt_text: string | null }>
    >,
    open
      ? (db.execute(sql`
          SELECT body_md FROM problem_solutions WHERE problem_id = ${p.id} ORDER BY position, created_at
        `) as unknown as Promise<Array<{ body_md: string }>>)
      : Promise.resolve([]),
    db.execute(sql`
      SELECT count(*) FILTER (WHERE solved_at IS NOT NULL)::int AS solved,
        (SELECT count(*)::int FROM problem_solutions WHERE problem_id = ${p.id}) AS solutions
      FROM problem_practice WHERE problem_id = ${p.id}
    `) as unknown as Promise<Array<{ solved: number; solutions: number }>>,
  ]);
  const base = getR2PublicUrlOrEmpty();
  // Uploaded pictures that the text doesn't place itself go under it.
  const loose = images.filter((i) => !p.body_md.includes(i.storage_key));
  const numeric = numericAnswer(p.answer_md) !== null;
  return {
    code: p.code,
    bodyMd: [md(p.body_md), ...loose.map((i) => `![${i.alt_text ?? ""}](${base}/${i.storage_key})`)].join("\n\n"),
    original: p.original_md ? { md: md(p.original_md), lang: p.original_lang } : null,
    level: p.level,
    source: p.source,
    topics,
    solvedBy: stats!.solved,
    prev: near.prev,
    next: near.next,
    /** The typed answer can be checked by the machine. */
    numeric,
    /** There is something to open. */
    hasAnswer: !p.in_course && (!!p.answer_md || stats!.solutions > 0),
    inCourse: p.in_course,
    tries: p.tries ?? 0,
    solved: !!p.solved_at,
    verified: !!p.verified,
    revealed: !!p.revealed_at,
    answerMd: open && p.answer_md ? md(p.answer_md) : null,
    solutions: solutions.map((s) => md(s.body_md)),
  };
}

/** Check a typed answer, mark solved by hand, or open the answer. */
export async function actOnProblem(
  studentId: string,
  code: string,
  raw: { action?: unknown; answer?: unknown }
): Promise<{ correct?: boolean }> {
  const p = await publicProblem(studentId, code);
  const expected = numericAnswer(p.answer_md);
  const save = (set: { tries?: boolean; solved?: boolean; verified?: boolean; revealed?: boolean }) =>
    db.execute(sql`
      INSERT INTO problem_practice (student_id, problem_id, tries, solved_at, verified, revealed_at)
      VALUES (${studentId}, ${p.id}, ${set.tries ? 1 : 0}, CASE WHEN ${!!set.solved} THEN now() END,
        ${!!set.verified}, CASE WHEN ${!!set.revealed} THEN now() END)
      ON CONFLICT (student_id, problem_id) DO UPDATE SET
        tries = problem_practice.tries + excluded.tries,
        -- Counts for the ranking only when nothing was opened or marked before.
        verified = problem_practice.verified OR (excluded.verified
          AND problem_practice.revealed_at IS NULL AND problem_practice.solved_at IS NULL),
        solved_at = coalesce(problem_practice.solved_at, excluded.solved_at),
        revealed_at = coalesce(problem_practice.revealed_at, excluded.revealed_at),
        updated_at = now()
    `);
  if (raw.action === "check") {
    if (expected === null) throw new StudentStepError(400, "Bu masalaning javobi avtomatik tekshirilmaydi");
    const answer = typeof raw.answer === "string" ? raw.answer.trim().slice(0, 100) : "";
    if (parseNumber(answer) === null) throw new StudentStepError(400, "Javobni son bilan yozing: 12, 0,5 yoki 3/4");
    const correct = checkAnswer(
      { kind: "open", answers: [{ text: expected, matchMode: "number", tolerance: null }] },
      { text: answer }
    );
    await save({ tries: true, solved: correct, verified: correct });
    return { correct };
  }
  if (raw.action === "solved") {
    // A checkable problem is solved by its answer, not by a button.
    if (expected !== null && !p.revealed_at) throw new StudentStepError(400, "Javobingizni yozib tekshiring");
    await save({ solved: true });
    return {};
  }
  if (raw.action === "reveal") {
    if (p.in_course) throw new StudentStepError(403, "Bu masala kursda ham bor: yechimini ustozdan so'rang");
    await save({ revealed: true });
    return {};
  }
  throw new StudentStepError(400, "Noto'g'ri so'rov");
}

interface QuestionRow {
  id: string;
  code: string;
  kind: "closed" | "open";
  body_md: string;
  explanation_md: string | null;
  level: number | null;
  in_course: boolean;
  option_id: string | null;
  answer_text: string | null;
  is_correct: boolean | null;
}

async function publicQuestion(studentId: string, code: string): Promise<QuestionRow> {
  const [q] = /^T\d{1,12}$/.test(code)
    ? ((await db.execute(sql`
        SELECT x.id, x.code, x.kind, x.body_md, x.explanation_md, x.level, ${IN_COURSE("test")} AS in_course,
          p.option_id, p.answer_text, p.is_correct
        FROM test_questions x
        LEFT JOIN question_practice p ON p.question_id = x.id AND p.student_id = ${studentId}
        WHERE x.code = ${code} AND ${PUBLIC_QUESTION}
      `)) as unknown as QuestionRow[])
    : [];
  if (!q) throw notFound();
  return q;
}

export async function getPublicQuestion(studentId: string, code: string) {
  const q = await publicQuestion(studentId, code);
  const answered = q.is_correct !== null;
  const [topics, near, options, keys] = await Promise.all([
    topicNames("test", q.id),
    neighbours("test", q.id),
    db.execute(sql`SELECT id, body_md FROM test_options WHERE question_id = ${q.id} ORDER BY position`) as unknown as Promise<
      Array<{ id: string; body_md: string }>
    >,
    loadKeys(db, [q.id]),
  ]);
  const key = keys.get(q.id)!;
  const open = answered && !q.in_course;
  return {
    code: q.code,
    kind: q.kind,
    numeric: key.kind === "open" && key.answers.every((a) => a.matchMode === "number"),
    bodyMd: md(q.body_md),
    level: q.level,
    topics,
    options: options.map((o) => ({ id: o.id, bodyMd: md(o.body_md) })),
    prev: near.prev,
    next: near.next,
    answer: answered ? { optionId: q.option_id, text: q.answer_text, isCorrect: q.is_correct! } : null,
    solution: open
      ? {
          correctOptionId: key.kind === "closed" ? (key.options.find((o) => o.isCorrect)?.id ?? null) : null,
          answers: key.kind === "open" ? key.answers.map((a) => a.text) : [],
          explanationMd: q.explanation_md ? md(q.explanation_md) : null,
        }
      : null,
  };
}

/** One answer per question: the right one is shown after it. */
export async function answerQuestion(
  studentId: string,
  code: string,
  raw: { optionId?: unknown; text?: unknown }
): Promise<{ isCorrect: boolean }> {
  const q = await publicQuestion(studentId, code);
  if (q.is_correct !== null) throw new StudentStepError(409, "Bu savolga javob bergansiz");
  const key = (await loadKeys(db, [q.id])).get(q.id)!;
  const optionId = key.kind === "closed" && typeof raw.optionId === "string" ? raw.optionId : null;
  const text = key.kind === "open" && typeof raw.text === "string" ? raw.text.trim() : "";
  if (key.kind === "closed" && !key.options.some((o) => o.id === optionId)) {
    throw new StudentStepError(400, "Variantni tanlang");
  }
  if (key.kind === "open" && (!text || text.length > 200)) {
    throw new StudentStepError(400, "Javobni kiriting (200 belgigacha)");
  }
  const isCorrect = checkAnswer(key, { optionId, text });
  const made = (await db.execute(sql`
    INSERT INTO question_practice (student_id, question_id, option_id, answer_text, is_correct)
    VALUES (${studentId}, ${q.id}, ${optionId}, ${key.kind === "open" ? text : null}, ${isCorrect})
    ON CONFLICT DO NOTHING RETURNING 1
  `)) as unknown as unknown[];
  if (!made.length) throw new StudentStepError(409, "Bu savolga javob bergansiz");
  return { isCorrect };
}

// --- Home, profile, ranking -------------------------------------------------

/**
 * Points of every student: each problem answered right before its answer
 * was opened, and each test answered right, gives its level (at least 1).
 */
const POINTS = sql`
  SELECT student_id, sum(points)::int AS points, count(*)::int AS solved FROM (
    SELECT p.student_id, ${WORTH} AS points FROM problem_practice p
      JOIN problems x ON x.id = p.problem_id WHERE p.verified
    UNION ALL
    SELECT p.student_id, ${WORTH} FROM question_practice p
      JOIN test_questions x ON x.id = p.question_id WHERE p.is_correct
  ) t GROUP BY student_id`;

export async function practiceRanking(studentId: string) {
  const rows = (await db.execute(sql`
    WITH ranked AS (
      SELECT *, rank() OVER (ORDER BY points DESC)::int AS place, count(*) OVER ()::int AS total FROM (${POINTS}) q)
    SELECT r.place, r.total, r.points, r.solved, ${PUBLIC_NAME} AS name, r.student_id = ${studentId} AS me
    FROM ranked r JOIN students s ON s.id = r.student_id
    WHERE r.place <= 50 OR r.student_id = ${studentId}
    ORDER BY r.place, r.solved DESC, r.student_id LIMIT 60
  `)) as unknown as Array<{ place: number; total: number; points: number; solved: number; name: string; me: boolean }>;
  return {
    total: rows[0]?.total ?? 0,
    rows: rows.map((r) => ({ place: r.place, points: r.points, solved: r.solved, name: r.name, me: r.me })),
  };
}

/** My points, place and how much I solved. */
export async function practiceStats(studentId: string) {
  const [r] = (await db.execute(sql`
    WITH q AS (${POINTS}), me AS (SELECT points FROM q WHERE student_id = ${studentId})
    SELECT coalesce((SELECT points FROM me), 0) AS points,
      CASE WHEN EXISTS (SELECT 1 FROM me)
        THEN (SELECT count(*)::int + 1 FROM q WHERE q.points > (SELECT points FROM me)) END AS place,
      (SELECT count(*)::int FROM problem_practice WHERE student_id = ${studentId} AND solved_at IS NOT NULL) AS problems,
      (SELECT count(*)::int FROM question_practice WHERE student_id = ${studentId}) AS answered,
      (SELECT count(*)::int FROM question_practice WHERE student_id = ${studentId} AND is_correct) AS tests,
      (SELECT count(DISTINCT exam_id)::int FROM exam_attempts
        WHERE student_id = ${studentId} AND submitted_at IS NOT NULL) AS exams
  `)) as unknown as Array<{
    points: number;
    place: number | null;
    problems: number;
    answered: number;
    tests: number;
    exams: number;
  }>;
  return r!;
}

/** One public problem a day, the same for everyone (Tashkent date). */
export async function problemOfDay(studentId?: string): Promise<{ code: string; preview: string; level: number | null; solved: boolean; text: string | null } | null> {
  const [p] = (await db.execute(sql`
    SELECT x.code, x.body_md, x.level, ${
      studentId
        ? sql`EXISTS (SELECT 1 FROM problem_practice p
            WHERE p.problem_id = x.id AND p.student_id = ${studentId} AND p.solved_at IS NOT NULL)`
        : sql`false`
    } AS solved
    FROM problems x WHERE x.is_public
    ORDER BY md5(x.id::text || to_char(now() AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD')) LIMIT 1
  `)) as unknown as Array<{ code: string; body_md: string; level: number | null; solved: boolean }>;
  if (!p) return null;
  // A chat message can't show formulas or pictures.
  const plain = /[$\\|]|!\[|```/.test(p.body_md) ? null : p.body_md.replace(/[*_`#>]/g, "").trim().slice(0, 1500);
  return { code: p.code, preview: stripMarkdownToPreview(p.body_md, 220), level: p.level, solved: p.solved, text: plain };
}

/** How many public items there are (home tiles). */
export async function bankCounts() {
  const [r] = (await db.execute(sql`
    SELECT (SELECT count(*)::int FROM problems x WHERE x.is_public) AS problems,
      (SELECT count(*)::int FROM test_questions x WHERE ${PUBLIC_QUESTION}) AS tests
  `)) as unknown as Array<{ problems: number; tests: number }>;
  return r!;
}

/** Finished exams of this student, newest first. */
export async function examHistory(studentId: string) {
  const rows = (await db.execute(sql`
    SELECT a.id, e.title, a.score, a.max_score, a.submitted_at
    FROM exam_attempts a JOIN exams e ON e.id = a.exam_id AND e.status = 'published'
    WHERE a.student_id = ${studentId} AND a.submitted_at IS NOT NULL
    ORDER BY a.submitted_at DESC LIMIT 20
  `)) as unknown as Array<{ id: string; title: string; score: number; max_score: number; submitted_at: Date | string }>;
  return rows.map((r) => ({
    attemptId: r.id,
    title: r.title,
    score: r.score,
    maxScore: r.max_score,
    at: new Date(r.submitted_at).toISOString(),
  }));
}
