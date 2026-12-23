"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWriteOwner } from "@/lib/auth/scope";
import { fromDueInput } from "@/lib/courses/due";
import {
  addExamQuestions,
  addRandomQuestions,
  createExam,
  deleteExam,
  ExamRuleError,
  examSettings,
  getAdminExam,
  MAX_QUESTIONS,
  saveExamQuestions,
  setExamStatus,
  updateExam,
  type AdminExamQuestion,
} from "@/lib/exams/admin";

type Failure = { error: string };
export type QuestionsResult = Failure | { questions: AdminExamQuestion[]; added?: number };

const id = z.uuid("Topilmadi");

/** Run a write; a broken rule becomes text for the admin. */
async function guard<T extends object>(fn: (ownerId: string) => Promise<T>): Promise<T | Failure> {
  const ownerId = await requireWriteOwner();
  try {
    return await fn(ownerId);
  } catch (e) {
    if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
    if (e instanceof ExamRuleError) return { error: e.message };
    console.error("[exams]", e);
    return { error: "Saqlab bo'lmadi" };
  }
}

const refresh = () => revalidatePath("/admin/exams", "layout");

export async function createExamAction(kind: unknown): Promise<Failure> {
  const ownerId = await requireWriteOwner();
  const examId = await createExam(ownerId, kind === "test" ? "test" : "olympiad");
  refresh();
  redirect(`/admin/exams/${examId}`);
}

/** Times arrive as Tashkent `YYYY-MM-DDTHH:mm`, numbers as typed ("" = none). */
export interface SettingsForm {
  kind: "olympiad" | "test";
  title: string;
  descriptionMd: string;
  audience: "public" | "link";
  startsAt: string;
  endsAt: string;
  durationMin: string;
  maxAttempts: string;
  shuffle: boolean;
  wrongPenalty: string;
  passPercent: string;
  review: "submit" | "end" | "never";
  showRanking: boolean;
}

export async function saveExamAction(examId: string, f: SettingsForm): Promise<Failure | { success: true }> {
  return guard(async (ownerId) => {
    const date = (s: unknown, label: string) => {
      const d = fromDueInput(typeof s === "string" ? s : "?");
      if (d === undefined) throw new ExamRuleError(`${label} noto'g'ri`);
      return d;
    };
    const num = (s: unknown) => {
      const t = String(s ?? "").trim().replace(",", ".");
      return t === "" ? null : Number(t);
    };
    const settings = examSettings.parse({
      ...f,
      startsAt: date(f.startsAt, "Boshlanish vaqti"),
      endsAt: date(f.endsAt, "Tugash vaqti"),
      durationMin: num(f.durationMin),
      maxAttempts: num(f.maxAttempts),
      wrongPenalty: num(f.wrongPenalty) ?? 0,
      passPercent: num(f.passPercent),
    });
    await updateExam(ownerId, id.parse(examId), settings);
    refresh();
    return { success: true as const };
  });
}

export async function setExamStatusAction(examId: string, status: unknown) {
  return guard(async (ownerId) => {
    await setExamStatus(ownerId, id.parse(examId), z.enum(["draft", "published", "archived"]).parse(status));
    refresh();
    return { success: true as const };
  });
}

export async function deleteExamAction(examId: string): Promise<Failure> {
  const res = await guard(async (ownerId) => {
    await deleteExam(ownerId, id.parse(examId));
    return {};
  });
  if ("error" in res) return res;
  refresh();
  redirect("/admin/exams");
}

async function questionsOf(ownerId: string, examId: string) {
  refresh();
  return (await getAdminExam(ownerId, examId))!.questions;
}

export async function addQuestionsAction(examId: string, questionIds: unknown): Promise<QuestionsResult> {
  return guard(async (ownerId) => {
    const eid = id.parse(examId);
    const added = await addExamQuestions(ownerId, eid, z.array(z.uuid()).min(1).max(MAX_QUESTIONS).parse(questionIds));
    return { questions: await questionsOf(ownerId, eid), added };
  });
}

const random = z.object({
  count: z.coerce.number().int("Sonini kiriting").min(1, "Kamida 1 ta savol").max(100, "Bir yo'la ko'pi bilan 100 ta"),
  topic: z.string().max(20).transform((s) => s || null),
  level: z.union([z.literal("").transform(() => null), z.coerce.number().int().min(0).max(5)]),
});

export async function addRandomAction(examId: string, raw: unknown): Promise<QuestionsResult> {
  return guard(async (ownerId) => {
    const eid = id.parse(examId);
    const added = await addRandomQuestions(ownerId, eid, random.parse(raw));
    if (added === 0) throw new ExamRuleError("Bu shartga mos yangi savol yo'q");
    return { questions: await questionsOf(ownerId, eid), added };
  });
}

const list = z
  .array(
    z.object({
      id: z.uuid(),
      points: z.number().positive("Ball noldan katta bo'lsin").max(1000, "Ball juda katta"),
    })
  )
  .max(MAX_QUESTIONS);

export async function saveQuestionsAction(examId: string, raw: unknown): Promise<QuestionsResult> {
  return guard(async (ownerId) => {
    const eid = id.parse(examId);
    await saveExamQuestions(ownerId, eid, list.parse(raw));
    return { questions: await questionsOf(ownerId, eid) };
  });
}
