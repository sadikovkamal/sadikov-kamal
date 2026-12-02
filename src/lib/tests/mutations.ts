import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  testQuestions,
  testOptions,
  testOpenAnswers,
  testQuestionTopics,
  testQuestionAgeCategories,
} from "@/db/schema";
import { assertOwnLeaves } from "@/lib/problems/mutations";
import { usedInCoursesMessage } from "@/lib/courses/usage";
import { parseTestInput, TestRuleError, type TestInputRaw } from "./validate";

/** Global human-facing code: T + 7 digits (topic codes are T + 6, per owner). */
export const TEST_CODE_REGEX = /^T\d{7,}$/;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Options/answers/links are replaced wholesale on every save. */
async function writeChildren(
  tx: Tx,
  questionId: string,
  input: ReturnType<typeof parseTestInput>
) {
  if (input.kind === "closed") {
    await tx.insert(testOptions).values(
      input.options.map((o, position) => ({
        questionId,
        bodyMd: o.bodyMd,
        isCorrect: o.isCorrect,
        position,
      }))
    );
  } else {
    await tx.insert(testOpenAnswers).values(
      input.answers.map((a, position) => ({
        questionId,
        answerText: a.text,
        matchMode: a.matchMode,
        tolerance: a.tolerance,
        position,
      }))
    );
  }
  if (input.topicIds.length) {
    await tx
      .insert(testQuestionTopics)
      .values(input.topicIds.map((topicId) => ({ questionId, topicId })));
  }
  if (input.ageCategoryIds.length) {
    await tx.insert(testQuestionAgeCategories).values(
      input.ageCategoryIds.map((ageCategoryId) => ({ questionId, ageCategoryId }))
    );
  }
}

/**
 * Validate + insert a question owned by `ownerId`. Linked taxonomy must
 * be the owner's leaves (same rule as problems). The code is max+1; the
 * UNIQUE on `code` turns a parallel-create race into a retryable error.
 */
export async function createTestTx(raw: TestInputRaw, ownerId: string) {
  const input = parseTestInput(raw);
  return db.transaction(async (tx) => {
    await assertOwnLeaves(tx, ownerId, {
      topicIds: input.topicIds,
      ageCategoryIds: input.ageCategoryIds,
    });
    const [maxRow] = await tx
      .select({ maxCode: sql<string | null>`max(${testQuestions.code})` })
      .from(testQuestions);
    const seq = maxRow?.maxCode ? Number(maxRow.maxCode.slice(1)) : 0;
    const code = `T${String(seq + 1).padStart(7, "0")}`;

    const [created] = await tx
      .insert(testQuestions)
      .values({
        code,
        ownerId,
        kind: input.kind,
        bodyMd: input.bodyMd,
        explanationMd: input.explanationMd,
      })
      .returning({ id: testQuestions.id });
    if (!created) throw new Error("Test insert returned no rows");
    await writeChildren(tx, created.id, input);
    return { id: created.id, code };
  });
}

// shortcut: options get new ids on every save; once submissions reference
// option ids (Phase 6), diff options instead of replacing them.
export async function updateTestTx(
  id: string,
  raw: TestInputRaw,
  ownerId: string
): Promise<void> {
  const input = parseTestInput(raw);
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(testQuestions)
      .set({
        kind: input.kind,
        bodyMd: input.bodyMd,
        explanationMd: input.explanationMd,
        updatedAt: new Date(),
      })
      .where(and(eq(testQuestions.id, id), eq(testQuestions.ownerId, ownerId)))
      .returning({ id: testQuestions.id });
    if (updated.length === 0) throw new TestRuleError("Test topilmadi");
    await assertOwnLeaves(tx, ownerId, {
      topicIds: input.topicIds,
      ageCategoryIds: input.ageCategoryIds,
    });
    await tx.delete(testOptions).where(eq(testOptions.questionId, id));
    await tx.delete(testOpenAnswers).where(eq(testOpenAnswers.questionId, id));
    await tx.delete(testQuestionTopics).where(eq(testQuestionTopics.questionId, id));
    await tx
      .delete(testQuestionAgeCategories)
      .where(eq(testQuestionAgeCategories.questionId, id));
    await writeChildren(tx, id, input);
  });
}

/** Options, answers and links cascade. Refused while a course uses it. */
export async function deleteTestTx(id: string, ownerId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const used = await usedInCoursesMessage(tx, "test", [id]);
    if (used) throw new TestRuleError(used);
    const deleted = await tx
      .delete(testQuestions)
      .where(and(eq(testQuestions.id, id), eq(testQuestions.ownerId, ownerId)))
      .returning({ id: testQuestions.id });
    if (deleted.length === 0) throw new TestRuleError("Test topilmadi");
  });
}
