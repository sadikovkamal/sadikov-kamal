import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { problems, testOpenAnswers, testOptions, testQuestions } from "@/db/schema";
import { UNTITLED, type BankView, type CourseDocData } from "./doc";
import {
  addNode,
  addSteps,
  CourseRuleError,
  deleteNode,
  moveNode,
  renameNode,
  setPointDueDate,
  setStepHidden,
  updateChapter,
  updateStep,
} from "./mutations";
import { getCourseTree } from "./queries";
import { parseYouTubeId, youTubeWatchUrl } from "./youtube";

/** The one-page course editor's reads and writes (shapes: doc.ts). */

const id = z.uuid();
/** Blank titles are fine while writing; the database wants some text. */
const title = z
  .string()
  .trim()
  .max(200, "Nomi juda uzun")
  .transform((s) => s || UNTITLED);
const container = z.enum(["chapter", "stage", "point"]);
const level = z.enum(["chapter", "stage", "point", "step"]);
const place = z.union([id, z.literal("start"), z.null()]);
const bodyMd = z.string().max(100_000, "Matn juda uzun");
const dueAt = z
  .union([z.iso.datetime(), z.null()], { error: "Muddat noto'g'ri" })
  .transform((s) => (s === null ? null : new Date(s)));
const videoUrl = z.string().transform((s, ctx) => {
  const video = parseYouTubeId(s);
  if (video) return youTubeWatchUrl(video);
  ctx.addIssue({ code: "custom", message: "YouTube havolasi noto'g'ri" });
  return z.NEVER;
});

const step = z
  .object({
    id,
    kind: z.enum(["text", "video", "problem", "test"]),
    bodyMd,
    videoUrl: videoUrl.nullable(),
    bank: z.object({ id }).nullable(),
  })
  .transform((s, ctx) => {
    if (s.kind === "text") return { id: s.id, kind: s.kind, bodyMd: s.bodyMd };
    if (s.kind === "video" && s.videoUrl) return { id: s.id, kind: s.kind, videoUrl: s.videoUrl };
    if (s.kind === "problem" && s.bank) return { id: s.id, kind: s.kind, problemId: s.bank.id };
    if (s.kind === "test" && s.bank) return { id: s.id, kind: s.kind, testQuestionId: s.bank.id };
    ctx.addIssue({ code: "custom", message: "Qadam noto'g'ri" });
    return z.NEVER;
  });

export const docOpSchema = z.discriminatedUnion("type", [
      z.object({ type: z.literal("add"), level: container, id, parentId: id, after: place, title }),
      z.object({ type: z.literal("addSteps"), pointId: id, after: place, steps: z.array(step).min(1).max(100) }),
      z.object({ type: z.literal("rename"), level: container, id, title }),
      z.object({
        type: z.literal("chapter"),
        id,
        outcome: z
          .string()
          .trim()
          .max(1000, "Natija juda uzun")
          .nullable()
          .transform((s) => s || null),
        optional: z.boolean(),
      }),
      z.object({
        type: z.literal("step"),
        id,
        bodyMd: bodyMd.optional(),
        videoUrl: videoUrl.optional(),
        maxPoints: z.int("Ball butun son bo'lsin").min(0, "Ball manfiy bo'lmaydi").max(1000, "Ball juda katta").optional(),
        dueAt: dueAt.optional(),
      }),
      z.object({ type: z.literal("hide"), id, hidden: z.boolean() }),
      z.object({ type: z.literal("due"), pointId: id, dueAt }),
      z.object({ type: z.literal("move"), level, id, parentId: id, after: place }),
      z.object({ type: z.literal("delete"), level, id }),
]);

type ParsedOp = z.output<typeof docOpSchema>;

/**
 * Apply one edit. Safe to repeat after a lost answer: added rows bring
 * their ids, the rest sets a final state. Returns true when the database
 * did something else than the editor shows, which must then reload.
 */
export async function applyDocOp(ownerId: string, op: ParsedOp): Promise<boolean> {
  switch (op.type) {
    case "add":
      await addNode(ownerId, op.level, op.parentId, op.title, { id: op.id, after: op.after });
      return false;
    case "addSteps":
      await addSteps(ownerId, op.pointId, op.after, op.steps);
      return false;
    case "rename":
      await renameNode(ownerId, op.level, op.id, op.title);
      return false;
    case "chapter":
      await updateChapter(ownerId, op.id, { outcome: op.outcome, optional: op.optional });
      return false;
    case "step": {
      const { bodyMd, videoUrl, maxPoints, dueAt } = op;
      await updateStep(ownerId, op.id, { bodyMd, videoUrl, maxPoints, dueAt });
      return false;
    }
    case "hide":
      await setStepHidden(ownerId, op.id, op.hidden);
      return false;
    case "due":
      await setPointDueDate(ownerId, op.pointId, op.dueAt);
      return false;
    case "move":
      await moveNode(ownerId, op.level, op.id, op.parentId, op.after);
      return false;
    case "delete":
      try {
        // A step with students' results is hidden instead.
        return (await deleteNode(ownerId, op.level, op.id)) === "hidden";
      } catch (e) {
        // Already gone: that is what was asked.
        if (e instanceof CourseRuleError && e.message === "Topilmadi") return false;
        throw e;
      }
  }
}

/** The owner's bank items with what the editor shows of them, by id. */
export async function loadBankViews(
  ownerId: string,
  refs: { problemIds?: string[]; testIds?: string[] }
): Promise<Map<string, BankView>> {
  const problemIds = [...new Set(refs.problemIds ?? [])];
  const testIds = [...new Set(refs.testIds ?? [])];
  const [ps, ts, options, answers] = await Promise.all([
    problemIds.length
      ? db
          .select({ id: problems.id, code: problems.code, bodyMd: problems.bodyMd })
          .from(problems)
          .where(and(inArray(problems.id, problemIds), eq(problems.createdBy, ownerId)))
      : [],
    testIds.length
      ? db
          .select({
            id: testQuestions.id,
            code: testQuestions.code,
            kind: testQuestions.kind,
            bodyMd: testQuestions.bodyMd,
            explanationMd: testQuestions.explanationMd,
          })
          .from(testQuestions)
          .where(and(inArray(testQuestions.id, testIds), eq(testQuestions.ownerId, ownerId)))
      : [],
    testIds.length
      ? db
          .select()
          .from(testOptions)
          .where(inArray(testOptions.questionId, testIds))
          .orderBy(asc(testOptions.position))
      : [],
    testIds.length
      ? db
          .select()
          .from(testOpenAnswers)
          .where(inArray(testOpenAnswers.questionId, testIds))
          .orderBy(asc(testOpenAnswers.position))
      : [],
  ]);
  const views = new Map<string, BankView>();
  for (const p of ps) views.set(p.id, { kind: "problem", ...p });
  for (const { kind, explanationMd, ...t } of ts) {
    views.set(t.id, { kind: "test", ...t, test: { kind, explanationMd, options: [], answers: [] } });
  }
  for (const o of options) {
    views.get(o.questionId)?.test!.options.push({ id: o.id, bodyMd: o.bodyMd, isCorrect: o.isCorrect });
  }
  for (const a of answers) {
    views.get(a.questionId)?.test!.answers.push({ text: a.answerText, matchMode: a.matchMode, tolerance: a.tolerance });
  }
  return views;
}

/** The whole course for the editor, or null. */
export async function getCourseDoc(ownerId: string, courseId: string): Promise<CourseDocData | null> {
  const tree = await getCourseTree(ownerId, courseId);
  if (!tree) return null;
  const steps = tree.chapters.flatMap((c) => c.stages.flatMap((s) => s.points.flatMap((p) => p.steps)));
  const views = await loadBankViews(ownerId, {
    problemIds: steps.flatMap((s) => s.problemId ?? []),
    testIds: steps.flatMap((s) => s.testQuestionId ?? []),
  });
  const named = (t: string) => (t === UNTITLED ? "" : t);
  return {
    id: courseId,
    chapters: tree.chapters.map((c) => ({
      ...c,
      title: named(c.title),
      stages: c.stages.map((st) => ({
        ...st,
        title: named(st.title),
        points: st.points.map((p) => ({
          ...p,
          title: named(p.title),
          steps: p.steps.map((s) => ({
            id: s.id,
            kind: s.kind,
            bodyMd: s.bodyMd ?? "",
            videoUrl: s.videoUrl,
            bank: views.get(s.problemId ?? s.testQuestionId ?? "") ?? null,
            maxPoints: s.maxPoints,
            dueAt: s.dueAt?.toISOString() ?? null,
            hidden: s.hiddenAt !== null,
          })),
        })),
      })),
    })),
  };
}
