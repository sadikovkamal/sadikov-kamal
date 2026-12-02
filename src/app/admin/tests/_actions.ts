"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { testQuestions } from "@/db/schema";
import { getOwnerScope, requireWriteOwner } from "@/lib/auth/scope";
import { ProblemRuleError } from "@/lib/problems/mutations";
import {
  createTestTx,
  updateTestTx,
  deleteTestTx,
  TEST_CODE_REGEX,
} from "@/lib/tests/mutations";
import { tryTestAnswer } from "@/lib/tests/queries";
import { TestRuleError, type TestInputRaw } from "@/lib/tests/validate";

export type TestActionResult = { error: string } | void;

function userMessage(e: unknown, fallback: string): string {
  if (e instanceof TestRuleError || e instanceof ProblemRuleError) return e.message;
  console.error("[tests]", e);
  return fallback;
}

async function resolveId(code: string, ownerId: string): Promise<string | null> {
  if (!TEST_CODE_REGEX.test(code)) return null;
  const [row] = await db
    .select({ id: testQuestions.id })
    .from(testQuestions)
    .where(and(eq(testQuestions.code, code), eq(testQuestions.ownerId, ownerId)))
    .limit(1);
  return row?.id ?? null;
}

// `input` is untrusted: the mutations re-validate it (parseTestInput).
export async function createTestAction(input: TestInputRaw): Promise<TestActionResult> {
  const ownerId = await requireWriteOwner();
  let code: string;
  try {
    ({ code } = await createTestTx(input, ownerId));
  } catch (e) {
    return { error: userMessage(e, "Testni saqlab bo'lmadi") };
  }
  revalidatePath("/admin/tests");
  redirect(`/admin/tests/${code}`);
}

/** Returns the saved option ids so the form edits them in place next time. */
export async function updateTestAction(
  code: string,
  input: TestInputRaw
): Promise<{ error: string } | { optionIds: string[] }> {
  const ownerId = await requireWriteOwner();
  const id = await resolveId(code, ownerId);
  if (!id) return { error: "Test topilmadi" };
  let optionIds: string[];
  try {
    ({ optionIds } = await updateTestTx(id, input, ownerId));
  } catch (e) {
    return { error: userMessage(e, "Testni saqlab bo'lmadi") };
  }
  revalidatePath("/admin/tests");
  revalidatePath(`/admin/tests/${code}`);
  return { optionIds };
}

export async function deleteTestAction(code: string): Promise<TestActionResult> {
  const ownerId = await requireWriteOwner();
  const id = await resolveId(code, ownerId);
  if (!id) return { error: "Test topilmadi" };
  try {
    await deleteTestTx(id, ownerId);
  } catch (e) {
    return { error: userMessage(e, "Testni o'chirib bo'lmadi") };
  }
  revalidatePath("/admin/tests");
  redirect("/admin/tests");
}

/** Read-only, so allowed in view mode too. */
export async function tryTestAction(
  code: string,
  answer: { optionId?: string | null; text?: string | null }
): Promise<{ correct: boolean } | { error: string }> {
  const { ownerId } = await getOwnerScope();
  const correct = await tryTestAnswer(ownerId, code, {
    optionId: typeof answer?.optionId === "string" ? answer.optionId : null,
    text: typeof answer?.text === "string" ? answer.text.slice(0, 1000) : null,
  });
  return correct === null ? { error: "Test topilmadi" } : { correct };
}
