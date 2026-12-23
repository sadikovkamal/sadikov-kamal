"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOwnerScope, requireWriteOwner } from "@/lib/auth/scope";
import {
  addNode,
  addSteps,
  copyCourse,
  createCourse,
  CourseRuleError,
  deleteNode,
  enrollStudents,
  renameNode,
  reorderChildren,
  setPointDueDate,
  setStepHidden,
  unenrollStudent,
  updateChapter,
  updateCourse,
  updateStep,
  type NewStep,
} from "@/lib/courses/mutations";
import { COURSE_ID } from "@/lib/courses/import/format";
import { MentorError, removeMentor } from "@/lib/courses/mentor";
import { parseYouTubeId, youTubeWatchUrl } from "@/lib/courses/youtube";
import { fromDueInput } from "@/lib/courses/due";
import { listProblems } from "@/lib/problems/queries";
import { listTests } from "@/lib/tests/queries";

export type ActionResult = { error: string } | { success: true };

const id = z.string().uuid();
const title = z.string().trim().min(1, "Nomini kiriting").max(200, "Nomi juda uzun");
const containerLevel = z.enum(["chapter", "stage", "point"]);
const nodeLevel = z.enum(["chapter", "stage", "point", "step"]);
const parentLevel = z.enum(["course", "chapter", "stage", "point"]);

/** Parse with zod, run the write with the owner id, map errors, revalidate. */
async function write<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  fn: (ownerId: string, input: T) => Promise<unknown>,
  fallback = "Saqlash muvaffaqiyatsiz tugadi"
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  try {
    await fn(ownerId, parsed.data);
  } catch (e) {
    if (e instanceof CourseRuleError || e instanceof MentorError) return { error: e.message };
    console.error("[courses]", e);
    return { error: fallback };
  }
  revalidatePath("/admin/courses", "layout");
  return { success: true };
}

export async function createCourseAction(raw: unknown): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = title.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  const courseId = await createCourse(ownerId, parsed.data);
  revalidatePath("/admin/courses");
  redirect(`/admin/courses/${courseId}`);
}

/** 5.1.2: copy the course (tree + settings) as a draft and open it. */
export async function copyCourseAction(courseId: unknown): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = id.safeParse(courseId);
  if (!parsed.success) return { error: "Kurs topilmadi" };
  let copyId: string;
  try {
    copyId = await copyCourse(ownerId, parsed.data);
  } catch (e) {
    if (e instanceof CourseRuleError) return { error: e.message };
    console.error("[courses] copy", e);
    return { error: "Nusxa olib bo'lmadi" };
  }
  revalidatePath("/admin/courses");
  redirect(`/admin/courses/${copyId}`);
}

const outcome = z
  .string()
  .trim()
  .max(1000, "Natija juda uzun")
  .transform((s) => s || null);

const settingsSchema = z.object({
  courseId: id,
  title,
  descriptionMd: z.string().max(20000),
  // "" = without a program
  programId: z.union([z.literal("").transform(() => null), id]),
  outcome,
  requires: z.array(z.string().regex(COURSE_ID, "Kurs ID'si noto'g'ri")).max(20, "Ko'pi bilan 20 ta kurs"),
  sequentialUnlock: z.boolean(),
  solutionVisibility: z.enum(["never", "after_submit", "after_graded", "always"]),
  completionRule: z.enum(["attempt", "passed"]),
  // "" = unlimited
  maxAttempts: z.union([
    z.literal("").transform(() => null),
    z.coerce.number().int().min(1, "Kamida 1 urinish").max(100, "Ko'pi bilan 100"),
  ]),
});

export async function updateCourseSettingsAction(raw: unknown) {
  return write(settingsSchema, raw, (ownerId, { courseId, ...input }) =>
    updateCourse(ownerId, courseId, input)
  );
}

const price = (max: number, label: string) =>
  // "" = no price in this currency
  z.union([
    z.literal("").transform(() => null),
    z.coerce
      .number({ error: `${label}: raqam kiriting` })
      .int(`${label}: butun son kiriting`)
      .min(0, `${label}: manfiy bo'lmasin`)
      .max(max, `${label}: juda katta`),
  ]);

const salesSchema = z
  .object({
    courseId: id,
    priceUzs: price(100_000_000, "So'm narxi"),
    // Telegram's cap for one Stars invoice.
    priceStars: price(10_000, "Stars narxi").transform((n) => n || null),
  })
  .refine((v) => v.priceStars === null || v.priceUzs !== null, "Stars narxi uchun so'm narxini ham kiriting");

export async function updateCourseSalesAction(raw: unknown) {
  return write(salesSchema, raw, (ownerId, { courseId, ...input }) => updateCourse(ownerId, courseId, input));
}

/** The admin takes the mentor's right to see answers away. */
export async function removeMentorAction(raw: unknown) {
  return write(z.object({ courseId: id, studentId: id }), raw, (ownerId, i) =>
    removeMentor(i.studentId, i.courseId, { ownerId })
  );
}

export async function setCourseStatusAction(raw: unknown) {
  return write(
    z.object({ courseId: id, status: z.enum(["draft", "published", "archived"]) }),
    raw,
    (ownerId, { courseId, status }) => updateCourse(ownerId, courseId, { status })
  );
}

export async function addNodeAction(raw: unknown) {
  return write(
    z.object({ level: containerLevel, parentId: id, title }),
    raw,
    (ownerId, i) => addNode(ownerId, i.level, i.parentId, i.title)
  );
}

export async function updateChapterAction(raw: unknown) {
  return write(z.object({ id, outcome, optional: z.boolean() }), raw, (ownerId, { id: chapterId, ...input }) =>
    updateChapter(ownerId, chapterId, input)
  );
}

export async function renameNodeAction(raw: unknown) {
  return write(
    z.object({ level: containerLevel, id, title }),
    raw,
    (ownerId, i) => renameNode(ownerId, i.level, i.id, i.title)
  );
}

export async function deleteNodeAction(raw: unknown) {
  return write(
    z.object({ level: nodeLevel, id }),
    raw,
    (ownerId, i) => deleteNode(ownerId, i.level, i.id),
    "O'chirib bo'lmadi"
  );
}

export async function reorderAction(raw: unknown) {
  return write(
    z.object({ parentLevel, parentId: id, ids: z.array(id).max(500) }),
    raw,
    (ownerId, i) => reorderChildren(ownerId, i.parentLevel, i.parentId, i.ids)
  );
}

const videoUrl = z
  .string()
  .trim()
  .transform((s, ctx) => {
    const vid = parseYouTubeId(s);
    if (!vid) {
      ctx.addIssue({ code: "custom", message: "YouTube havolasi noto'g'ri" });
      return z.NEVER;
    }
    return youTubeWatchUrl(vid);
  });

const newStep = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), bodyMd: z.string().max(100000).default("") }),
  z.object({ kind: z.literal("video"), videoUrl }),
  z.object({ kind: z.literal("problem"), problemId: id }),
  z.object({ kind: z.literal("test"), testQuestionId: id }),
]);

export async function addStepsAction(raw: unknown) {
  return write(
    z.object({
      pointId: id,
      afterStepId: id.nullable().default(null),
      items: z.array(newStep).min(1, "Hech narsa tanlanmagan").max(100),
    }),
    raw,
    (ownerId, i) => addSteps(ownerId, i.pointId, i.afterStepId, i.items as NewStep[])
  );
}

const dueAt = z.string().transform((s, ctx) => {
  const d = fromDueInput(s);
  if (d === undefined) {
    ctx.addIssue({ code: "custom", message: "Muddat noto'g'ri" });
    return z.NEVER;
  }
  return d;
});

export async function updateStepAction(raw: unknown) {
  return write(
    z.object({
      stepId: id,
      bodyMd: z.string().max(100000).optional(),
      videoUrl: videoUrl.optional(),
      maxPoints: z.coerce.number().int().min(0, "Ball manfiy bo'lmaydi").max(1000).optional(),
      dueAt: dueAt.optional(),
    }),
    raw,
    (ownerId, { stepId, ...patch }) => updateStep(ownerId, stepId, patch)
  );
}

export async function setStepHiddenAction(raw: unknown) {
  return write(z.object({ stepId: id, hidden: z.boolean() }), raw, (ownerId, i) =>
    setStepHidden(ownerId, i.stepId, i.hidden)
  );
}

export async function setPointDueDateAction(raw: unknown) {
  return write(z.object({ pointId: id, dueAt }), raw, (ownerId, i) =>
    setPointDueDate(ownerId, i.pointId, i.dueAt)
  );
}

export async function enrollStudentsAction(raw: unknown) {
  return write(
    z.object({ courseId: id, studentIds: z.array(id).min(1, "O'quvchi tanlanmagan").max(500) }),
    raw,
    (ownerId, i) => enrollStudents(ownerId, i.courseId, i.studentIds)
  );
}

export async function unenrollStudentAction(raw: unknown) {
  return write(z.object({ courseId: id, studentId: id }), raw, (ownerId, i) =>
    unenrollStudent(ownerId, i.courseId, i.studentId)
  );
}

export interface BankItem {
  kind: "problem" | "test";
  id: string;
  code: string;
  /** Escaped + KaTeX-rendered HTML (stripMarkdownToPreview). */
  preview: string;
  courseCount: number;
}

/** Bank picker search (read-only, so view mode may use it too). */
export async function searchBankAction(raw: unknown): Promise<{ items: BankItem[] } | { error: string }> {
  const { ownerId } = await getOwnerScope();
  const parsed = z
    .object({
      q: z.string().max(200).default(""),
      kind: z.enum(["all", "problem", "test"]).default("all"),
      topic: z.string().max(20).default(""),
      age: z.string().max(20).default(""),
    })
    .safeParse(raw);
  if (!parsed.success) return { error: "Noto'g'ri so'rov" };
  const { q, kind, topic, age } = parsed.data;
  const filters = {
    search: q || undefined,
    topicCodes: topic ? [topic] : [],
    ageCategoryCodes: age ? [age] : [],
  };
  const LIMIT = 30;
  const [p, t] = await Promise.all([
    kind === "test"
      ? null
      : listProblems(ownerId, filters, { field: "createdAt", direction: "desc" }, 1, LIMIT),
    kind === "problem" ? null : listTests(ownerId, filters, 1, LIMIT),
  ]);
  return {
    items: [
      ...(p?.rows ?? []).map((r) => ({
        kind: "problem" as const,
        id: r.id,
        code: r.code,
        preview: r.bodyPreview,
        courseCount: r.courseCount,
      })),
      ...(t?.rows ?? []).map((r) => ({
        kind: "test" as const,
        id: r.id,
        code: r.code,
        preview: r.bodyPreview,
        courseCount: r.courseCount,
      })),
    ],
  };
}
