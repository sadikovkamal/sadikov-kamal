import "server-only";

import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  courseChapters,
  coursePoints,
  courseStages,
  courseSteps,
  problems,
  testOpenAnswers,
  testOptions,
  testQuestionAgeCategories,
  testQuestions,
  testQuestionTopics,
} from "@/db/schema";
import type { ChapterState, StepRow } from "./plan";

/** Reads work on `db` (preview) and inside the write transaction. */
export type Reader = Pick<typeof db, "select" | "execute">;

/** Stages, points and steps of the given chapters, keyed by chapter id. */
export async function loadChapterStates(tx: Reader, chapterIds: string[]): Promise<Map<string, ChapterState>> {
  const out = new Map<string, ChapterState>(chapterIds.map((id) => [id, { stages: [], points: [], steps: [] }]));
  if (chapterIds.length === 0) return out;
  const stages = await tx.select().from(courseStages).where(inArray(courseStages.chapterId, chapterIds));
  for (const s of stages) out.get(s.chapterId)!.stages.push(s);
  if (stages.length === 0) return out;
  const chapterOfStage = new Map(stages.map((s) => [s.id, s.chapterId]));
  const points = await tx
    .select()
    .from(coursePoints)
    .where(inArray(coursePoints.stageId, [...chapterOfStage.keys()]));
  const chapterOfPoint = new Map(points.map((p) => [p.id, chapterOfStage.get(p.stageId)!]));
  for (const p of points) out.get(chapterOfPoint.get(p.id)!)!.points.push(p);
  if (points.length === 0) return out;
  const steps = await tx
    .select({
      id: courseSteps.id,
      pointId: courseSteps.pointId,
      externalId: courseSteps.externalId,
      position: courseSteps.position,
      kind: courseSteps.kind,
      bodyMd: courseSteps.bodyMd,
      problemId: courseSteps.problemId,
      testQuestionId: courseSteps.testQuestionId,
      videoUrl: courseSteps.videoUrl,
      maxPoints: courseSteps.maxPoints,
      hidden: sql<boolean>`${courseSteps.hiddenAt} IS NOT NULL`,
      touched: sql<boolean>`(EXISTS (SELECT 1 FROM submissions x WHERE x.step_id = ${courseSteps.id})
        OR EXISTS (SELECT 1 FROM step_progress x WHERE x.step_id = ${courseSteps.id}))`,
    })
    .from(courseSteps)
    .where(inArray(courseSteps.pointId, [...chapterOfPoint.keys()]))
    .orderBy(asc(courseSteps.position), asc(courseSteps.id));
  for (const s of steps) out.get(chapterOfPoint.get(s.pointId)!)!.steps.push(s satisfies StepRow);
  return out;
}

/** The owner's chapters named `K1.2.1` in the given course. */
export async function findChapters(tx: Reader, courseIds: string[], externalIds: string[]) {
  if (courseIds.length === 0 || externalIds.length === 0) return [];
  return tx
    .select()
    .from(courseChapters)
    .where(and(inArray(courseChapters.courseId, courseIds), inArray(courseChapters.externalId, externalIds)));
}

export interface StoredTest {
  id: string;
  externalId: string;
  kind: "closed" | "open";
  bodyMd: string;
  explanationMd: string | null;
  level: number | null;
  options: { id: string; bodyMd: string; isCorrect: boolean; chosen: boolean }[];
  answers: { text: string; matchMode: "text" | "number"; tolerance: number | null }[];
  topicIds: string[];
  ageCategoryIds: string[];
  /** Students answered it somewhere: its kind can't change. */
  answered: boolean;
}

/** The owner's bank tests with these external ids, with their children. */
export async function loadTests(tx: Reader, ownerId: string, externalIds: string[]): Promise<Map<string, StoredTest>> {
  const out = new Map<string, StoredTest>();
  if (externalIds.length === 0) return out;
  const rows = await tx
    .select({
      id: testQuestions.id,
      externalId: testQuestions.externalId,
      kind: testQuestions.kind,
      bodyMd: testQuestions.bodyMd,
      explanationMd: testQuestions.explanationMd,
      level: testQuestions.level,
      answered: sql<boolean>`EXISTS (SELECT 1 FROM submissions sub JOIN course_steps s ON s.id = sub.step_id
        WHERE s.test_question_id = "test_questions"."id" AND sub.kind = 'test')`,
    })
    .from(testQuestions)
    .where(and(eq(testQuestions.ownerId, ownerId), inArray(testQuestions.externalId, externalIds)));
  if (rows.length === 0) return out;
  const ids = rows.map((r) => r.id);
  const byId = new Map<string, StoredTest>();
  for (const r of rows) {
    const t: StoredTest = {
      ...r,
      externalId: r.externalId!,
      options: [],
      answers: [],
      topicIds: [],
      ageCategoryIds: [],
    };
    byId.set(r.id, t);
    out.set(t.externalId, t);
  }
  const options = await tx
    .select({
      questionId: testOptions.questionId,
      id: testOptions.id,
      bodyMd: testOptions.bodyMd,
      isCorrect: testOptions.isCorrect,
      chosen: sql<boolean>`EXISTS (SELECT 1 FROM submissions x WHERE x.option_id = "test_options"."id")`,
    })
    .from(testOptions)
    .where(inArray(testOptions.questionId, ids))
    .orderBy(asc(testOptions.position));
  for (const { questionId, ...o } of options) byId.get(questionId)!.options.push(o);
  const answers = await tx
    .select()
    .from(testOpenAnswers)
    .where(inArray(testOpenAnswers.questionId, ids))
    .orderBy(asc(testOpenAnswers.position));
  for (const a of answers) {
    byId.get(a.questionId)!.answers.push({ text: a.answerText, matchMode: a.matchMode, tolerance: a.tolerance });
  }
  const topics = await tx.select().from(testQuestionTopics).where(inArray(testQuestionTopics.questionId, ids));
  for (const t of topics) byId.get(t.questionId)!.topicIds.push(t.topicId);
  const ages = await tx
    .select()
    .from(testQuestionAgeCategories)
    .where(inArray(testQuestionAgeCategories.questionId, ids));
  for (const a of ages) byId.get(a.questionId)!.ageCategoryIds.push(a.ageCategoryId);
  return out;
}

/** `ref=` values → bank ids of the owner: code first, then external id. */
export async function resolveRefs(
  tx: Reader,
  ownerId: string,
  kind: "problem" | "test",
  refs: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (refs.length === 0) return out;
  const rows =
    kind === "problem"
      ? await tx
          .select({ id: problems.id, code: problems.code, externalId: problems.externalId })
          .from(problems)
          .where(and(eq(problems.createdBy, ownerId), or(inArray(problems.code, refs), inArray(problems.externalId, refs))))
      : await tx
          .select({ id: testQuestions.id, code: testQuestions.code, externalId: testQuestions.externalId })
          .from(testQuestions)
          .where(
            and(
              eq(testQuestions.ownerId, ownerId),
              or(inArray(testQuestions.code, refs), inArray(testQuestions.externalId, refs))
            )
          );
  for (const r of rows) if (r.externalId) out.set(r.externalId, r.id);
  for (const r of rows) out.set(r.code, r.id);
  return out;
}
