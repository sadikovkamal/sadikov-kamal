import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  submissions,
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

/**
 * Make the question's options match `wanted`, in place: an option sent
 * back with its id keeps that id (submissions point at option ids), new
 * ones are inserted, missing ones deleted — unless a student chose them.
 */
async function syncOptions(
  tx: Tx,
  questionId: string,
  wanted: ReadonlyArray<{ id?: string; bodyMd: string; isCorrect: boolean }>
): Promise<string[]> {
  const existing = new Set(
    (
      await tx
        .select({ id: testOptions.id })
        .from(testOptions)
        .where(eq(testOptions.questionId, questionId))
    ).map((r) => r.id)
  );
  const kept = new Set(wanted.flatMap((o) => (o.id && existing.has(o.id) ? [o.id] : [])));
  const removed = [...existing].filter((id) => !kept.has(id));
  if (removed.length) {
    const [used] = await tx
      .select({ id: submissions.id })
      .from(submissions)
      .where(inArray(submissions.optionId, removed))
      .limit(1);
    if (used) {
      throw new TestRuleError(
        "O'quvchilar tanlagan variantni o'chirib bo'lmaydi. Uni tahrirlang yoki noto'g'ri deb belgilang."
      );
    }
    await tx.delete(testOptions).where(inArray(testOptions.id, removed));
  }
  // Clear first: the partial unique index allows one correct option at a time.
  await tx.update(testOptions).set({ isCorrect: false }).where(eq(testOptions.questionId, questionId));
  const ids: string[] = [];
  for (const [position, o] of wanted.entries()) {
    const row = { bodyMd: o.bodyMd, isCorrect: o.isCorrect, position };
    if (o.id && kept.has(o.id)) {
      await tx.update(testOptions).set(row).where(eq(testOptions.id, o.id));
      ids.push(o.id);
    } else {
      const [ins] = await tx
        .insert(testOptions)
        .values({ questionId, ...row })
        .returning({ id: testOptions.id });
      ids.push(ins!.id);
    }
  }
  return ids;
}

/**
 * Open answers and taxonomy links are replaced wholesale on every save.
 * Returns the option ids in input order.
 */
async function writeChildren(
  tx: Tx,
  questionId: string,
  input: ReturnType<typeof parseTestInput>
): Promise<string[]> {
  const optionIds = await syncOptions(tx, questionId, input.kind === "closed" ? input.options : []);
  if (input.kind === "open") {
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
  return optionIds;
}

/**
 * Validate + insert a question owned by `ownerId`. Linked taxonomy must
 * be the owner's leaves (same rule as problems). The code is max+1; the
 * UNIQUE on `code` turns a parallel-create race into a retryable error.
 */
export async function createTestTx(raw: TestInputRaw, ownerId: string) {
  const input = parseTestInput(raw);
  return db.transaction((tx) => insertTest(tx, input, ownerId));
}

/**
 * All-or-nothing bulk create (XLSX import, roadmap 3.2.5): every input is
 * validated first, then all rows go in one transaction. Codes in order.
 */
export async function bulkCreateTestsTx(raws: TestInputRaw[], ownerId: string): Promise<string[]> {
  const inputs = raws.map((raw) => parseTestInput(raw));
  return db.transaction(async (tx) => {
    const codes: string[] = [];
    for (const input of inputs) codes.push((await insertTest(tx, input, ownerId)).code);
    return codes;
  });
}

async function insertTest(tx: Tx, input: ReturnType<typeof parseTestInput>, ownerId: string) {
  await assertOwnLeaves(tx, ownerId, {
    topicIds: input.topicIds,
    ageCategoryIds: input.ageCategoryIds,
  });
  // Serialize code minting with concurrent creators (released at commit;
  // re-taking it in the same tx for bulk creates is a no-op).
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('test_questions.code'))`);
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
}

export async function updateTestTx(
  id: string,
  raw: TestInputRaw,
  ownerId: string
): Promise<{ optionIds: string[] }> {
  const input = parseTestInput(raw);
  return db.transaction(async (tx) => {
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
    await tx.delete(testOpenAnswers).where(eq(testOpenAnswers.questionId, id));
    await tx.delete(testQuestionTopics).where(eq(testQuestionTopics.questionId, id));
    await tx
      .delete(testQuestionAgeCategories)
      .where(eq(testQuestionAgeCategories.questionId, id));
    return { optionIds: await writeChildren(tx, id, input) };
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
