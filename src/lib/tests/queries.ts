import "server-only";

import { and, asc, desc, eq, exists, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  testQuestions,
  testOptions,
  testOpenAnswers,
  testQuestionTopics,
  testQuestionAgeCategories,
  topics,
  ageCategories,
  sources,
} from "@/db/schema";
import { withDescendants } from "@/lib/taxonomy/hierarchy";
import { courseUsage } from "@/lib/courses/usage";
import { likeEscape, stripMarkdownToPreview } from "@/lib/problems/queries";
import {
  checkAnswer,
  type QuestionForCheck,
  type StudentAnswer,
} from "./check-answer";

/** One of `ownerId`'s questions with options/answers/links, or null. */
export async function getTestByCode(ownerId: string, code: string) {
  const [q] = await db
    .select()
    .from(testQuestions)
    .where(and(eq(testQuestions.code, code), eq(testQuestions.ownerId, ownerId)))
    .limit(1);
  if (!q) return null;
  const [options, answers, topicRows, ageRows, sourceRows] = await Promise.all([
    db
      .select()
      .from(testOptions)
      .where(eq(testOptions.questionId, q.id))
      .orderBy(asc(testOptions.position)),
    db
      .select()
      .from(testOpenAnswers)
      .where(eq(testOpenAnswers.questionId, q.id))
      .orderBy(asc(testOpenAnswers.position)),
    db
      .select({ id: testQuestionTopics.topicId })
      .from(testQuestionTopics)
      .where(eq(testQuestionTopics.questionId, q.id)),
    db
      .select({ id: testQuestionAgeCategories.ageCategoryId })
      .from(testQuestionAgeCategories)
      .where(eq(testQuestionAgeCategories.questionId, q.id)),
    q.sourceId
      ? db.select({ code: sources.code, name: sources.name }).from(sources).where(eq(sources.id, q.sourceId))
      : Promise.resolve([]),
  ]);
  return {
    ...q,
    options,
    answers,
    topicIds: topicRows.map((r) => r.id),
    ageCategoryIds: ageRows.map((r) => r.id),
    source: sourceRows[0] ?? null,
  };
}

export type TestDetail = NonNullable<Awaited<ReturnType<typeof getTestByCode>>>;

/** Stored question → the pure checker's input. */
export function toCheckable(q: Pick<TestDetail, "kind" | "options" | "answers">): QuestionForCheck {
  return q.kind === "closed"
    ? { kind: "closed", options: q.options.map((o) => ({ id: o.id, isCorrect: o.isCorrect })) }
    : {
        kind: "open",
        answers: q.answers.map((a) => ({
          text: a.answerText,
          matchMode: a.matchMode,
          tolerance: a.tolerance,
        })),
      };
}

/**
 * "Sinab ko'rish": grade an answer against the saved question exactly
 * as a student's answer will be graded. Null when the code isn't the
 * owner's.
 */
export async function tryTestAnswer(
  ownerId: string,
  code: string,
  answer: StudentAnswer
): Promise<boolean | null> {
  const q = await getTestByCode(ownerId, code);
  return q ? checkAnswer(toCheckable(q), answer) : null;
}

// --- List page --------------------------------------------------------------

export interface TestListFilters {
  search?: string;
  kind?: "closed" | "open";
  /** T###### topic codes; expands to descendants. */
  topicCodes?: string[];
  /** A###### codes. */
  ageCategoryCodes?: string[];
  /** Difficulty 0–5. */
  level?: number;
  /** true = open to everyone in the Mini App, false = courses and exams only. */
  isPublic?: boolean;
}

export interface TestListRow {
  id: string;
  code: string;
  kind: "closed" | "open";
  bodyPreview: string;
  createdAt: Date;
  topics: { code: string; name: string }[];
  courseCount: number;
  isPublic: boolean;
}

/** The filters of `listTests` as one condition over `test_questions`. */
export async function testsWhere(ownerId: string, filters: TestListFilters): Promise<SQL> {
  const conds: SQL[] = [eq(testQuestions.ownerId, ownerId)];
  const search = filters.search?.trim();
  if (search) {
    // "T0000012" (or its prefix "T00000") finds the test by code; anything
    // else is full-text search over the question.
    // An outside-bank id (exact or prefix) matches too.
    const ext = sql`${testQuestions.externalId} LIKE ${`${likeEscape(search)}%`}`;
    conds.push(
      /^t\d+$/i.test(search)
        ? sql`(${testQuestions.code} LIKE ${`${search.toUpperCase()}%`} OR ${ext})`
        : sql`(to_tsvector('simple', ${testQuestions.bodyMd}) @@ websearch_to_tsquery('simple', ${search}) OR ${ext})`
    );
  }
  if (filters.isPublic !== undefined) conds.push(eq(testQuestions.isPublic, filters.isPublic));
  if (filters.kind) conds.push(eq(testQuestions.kind, filters.kind));
  if (filters.level !== undefined) conds.push(eq(testQuestions.level, filters.level));
  if (filters.ageCategoryCodes?.length) {
    conds.push(
      exists(
        db
          .select({ one: sql<number>`1` })
          .from(testQuestionAgeCategories)
          .innerJoin(
            ageCategories,
            eq(ageCategories.id, testQuestionAgeCategories.ageCategoryId)
          )
          .where(
            and(
              eq(testQuestionAgeCategories.questionId, testQuestions.id),
              eq(ageCategories.ownerId, ownerId),
              inArray(ageCategories.code, filters.ageCategoryCodes)
            )
          )
      )
    );
  }
  if (filters.topicCodes?.length) {
    const allTopics = await db
      .select({ id: topics.id, code: topics.code, parentId: topics.parentId })
      .from(topics)
      .where(eq(topics.ownerId, ownerId));
    const idByCode = new Map(allTopics.map((t) => [t.code, t.id]));
    const seedIds = filters.topicCodes
      .map((c) => idByCode.get(c))
      .filter((id): id is string => id != null);
    // An unknown code matches nothing rather than being ignored.
    const expanded = seedIds.length ? withDescendants(seedIds, allTopics) : [];
    conds.push(
      expanded.length
        ? exists(
            db
              .select({ one: sql<number>`1` })
              .from(testQuestionTopics)
              .where(
                and(
                  eq(testQuestionTopics.questionId, testQuestions.id),
                  inArray(testQuestionTopics.topicId, expanded)
                )
              )
          )
        : sql`false`
    );
  }
  return and(...conds)!;
}

/** Same shape as `listProblems`: owner filter, FTS, EXISTS filters, page. */
export async function listTests(
  ownerId: string,
  filters: TestListFilters,
  page: number,
  pageSize: number
): Promise<{ rows: TestListRow[]; total: number }> {
  const where = await testsWhere(ownerId, filters);

  const [countRows, rows] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(testQuestions).where(where),
    db
      .select({
        id: testQuestions.id,
        code: testQuestions.code,
        kind: testQuestions.kind,
        bodyMd: testQuestions.bodyMd,
        createdAt: testQuestions.createdAt,
        isPublic: testQuestions.isPublic,
      })
      .from(testQuestions)
      .where(where)
      .orderBy(desc(testQuestions.createdAt), desc(testQuestions.code))
      .limit(pageSize)
      .offset(Math.max(0, (page - 1) * pageSize)),
  ]);
  const total = countRows[0]?.count ?? 0;
  if (rows.length === 0) return { rows: [], total };

  const ids = rows.map((r) => r.id);
  const [topicRows, usage] = await Promise.all([
    db
      .select({
        questionId: testQuestionTopics.questionId,
        code: topics.code,
        name: topics.name,
      })
      .from(testQuestionTopics)
      .innerJoin(topics, eq(topics.id, testQuestionTopics.topicId))
      .where(inArray(testQuestionTopics.questionId, ids)),
    courseUsage(db, "test", ids),
  ]);

  return {
    rows: rows.map((r) => ({
      id: r.id,
      code: r.code,
      kind: r.kind,
      bodyPreview: stripMarkdownToPreview(r.bodyMd, 140),
      createdAt: r.createdAt,
      topics: topicRows
        .filter((t) => t.questionId === r.id)
        .map(({ code, name }) => ({ code, name })),
      courseCount: usage.get(r.id) ?? 0,
      isPublic: r.isPublic,
    })),
    total,
  };
}
