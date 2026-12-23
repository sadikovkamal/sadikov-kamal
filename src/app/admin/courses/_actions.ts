"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOwnerScope, requireWriteOwner } from "@/lib/auth/scope";
import {
  copyCourse,
  createCourse,
  CourseRuleError,
  enrollStudents,
  unenrollStudent,
  updateCourse,
} from "@/lib/courses/mutations";
import { COURSE_ID } from "@/lib/courses/import/format";
import { MentorError, removeMentor } from "@/lib/courses/mentor";
import { listProblems } from "@/lib/problems/queries";
import { listTests } from "@/lib/tests/queries";

export type ActionResult = { error: string } | { success: true };

const id = z.string().uuid();
const title = z.string().trim().min(1, "Nomini kiriting").max(200, "Nomi juda uzun");

/** Parse with zod, run the write with the owner id, map errors, revalidate. */
async function write<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  fn: (ownerId: string, input: T) => Promise<unknown>
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  try {
    await fn(ownerId, parsed.data);
  } catch (e) {
    if (e instanceof CourseRuleError || e instanceof MentorError) return { error: e.message };
    console.error("[courses]", e);
    return { error: "Saqlash muvaffaqiyatsiz tugadi" };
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

/** The name in the course header. */
export async function renameCourseAction(raw: unknown) {
  return write(z.object({ courseId: id, title }), raw, (ownerId, i) => updateCourse(ownerId, i.courseId, { title: i.title }));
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
