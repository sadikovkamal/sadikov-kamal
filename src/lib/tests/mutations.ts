import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  examAnswers,
  submissions,
  testQuestions,
  testOptions,
  testOpenAnswers,
  testQuestionTopics,
  testQuestionAgeCategories,
} from "@/db/schema";
import { audit } from "@/lib/audit";
import { assertOwnLeaves } from "@/lib/problems/mutations";
import { usedInCoursesMessage } from "@/lib/courses/usage";
import { regradeQuestion, usedInExamsMessage } from "@/lib/exams/grading";
import { checkAnswer, type QuestionForCheck } from "./check-answer";
import { parseTestInput, TestRuleError, type TestInputRaw } from "./validate";

/** Global human-facing code: T + 7 digits (topic codes are T + 6, per owner). */
export const TEST_CODE_REGEX = /^T\d{7,}$/;

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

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
    const [inExam] = await tx
      .select({ id: examAnswers.attemptId })
      .from(examAnswers)
      .where(inArray(examAnswers.optionId, removed))
      .limit(1);
    if (used || inExam) {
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
  if (inputs.length === 0) return [];
  return db.transaction((tx) => insertTestsBulk(tx, inputs, ownerId));
}

/** Import-only columns written alongside a bulk-created question. */
export interface TestImportExtra {
  externalId?: string | null;
  importBatchId?: string | null;
}

/**
 * Insert many questions inside `tx`: one taxonomy check, one code read
 * and one insert per table — not per row. Codes in input order.
 */
export async function insertTestsBulk(
  tx: Tx,
  inputs: ReturnType<typeof parseTestInput>[],
  ownerId: string,
  extras: TestImportExtra[] = []
): Promise<string[]> {
  if (inputs.length === 0) return [];
  await assertOwnLeaves(tx, ownerId, {
    topicIds: [...new Set(inputs.flatMap((i) => i.topicIds))],
    ageCategoryIds: [...new Set(inputs.flatMap((i) => i.ageCategoryIds))],
    sourceIds: [...new Set(inputs.flatMap((i) => (i.sourceId ? [i.sourceId] : [])))],
  });
  const first = await nextTestSeq(tx);
  const codes = inputs.map((_, i) => formatTestCode(first + i));
  const created = await tx
    .insert(testQuestions)
    .values(
      inputs.map((input, i) => ({
        code: codes[i]!,
        ownerId,
        kind: input.kind,
        bodyMd: input.bodyMd,
        explanationMd: input.explanationMd,
        level: input.level ?? null,
        sourceId: input.sourceId ?? null,
        originalMd: input.originalMd ?? null,
        originalLang: input.originalMd ? (input.originalLang ?? null) : null,
        externalId: extras[i]?.externalId ?? null,
        importBatchId: extras[i]?.importBatchId ?? null,
      }))
    )
    .returning({ id: testQuestions.id, code: testQuestions.code });
  const idByCode = new Map(created.map((r) => [r.code, r.id]));
  const withId = inputs.map((input, i) => ({ input, questionId: idByCode.get(codes[i]!)! }));

  const options = withId.flatMap(({ input, questionId }) =>
    input.kind === "closed"
      ? input.options.map((o, position) => ({
          questionId,
          bodyMd: o.bodyMd,
          isCorrect: o.isCorrect,
          position,
        }))
      : []
  );
  const answers = withId.flatMap(({ input, questionId }) =>
    input.kind === "open"
      ? input.answers.map((a, position) => ({
          questionId,
          answerText: a.text,
          matchMode: a.matchMode,
          tolerance: a.tolerance,
          position,
        }))
      : []
  );
  const topics = withId.flatMap(({ input, questionId }) =>
    input.topicIds.map((topicId) => ({ questionId, topicId }))
  );
  const ages = withId.flatMap(({ input, questionId }) =>
    input.ageCategoryIds.map((ageCategoryId) => ({ questionId, ageCategoryId }))
  );
  if (options.length) await tx.insert(testOptions).values(options);
  if (answers.length) await tx.insert(testOpenAnswers).values(answers);
  if (topics.length) await tx.insert(testQuestionTopics).values(topics);
  if (ages.length) await tx.insert(testQuestionAgeCategories).values(ages);
  return codes;
}

const formatTestCode = (seq: number) => `T${String(seq).padStart(7, "0")}`;

/**
 * Next free code number, under the minting lock (released at commit).
 * Numeric max: as text, "T10000000" would sort below "T9999999".
 */
async function nextTestSeq(tx: Tx): Promise<number> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('test_questions.code'))`);
  const [row] = await tx
    .select({ max: sql<number | null>`max(substr(${testQuestions.code}, 2)::int)` })
    .from(testQuestions);
  return Number(row?.max ?? 0) + 1;
}

async function insertTest(tx: Tx, input: ReturnType<typeof parseTestInput>, ownerId: string) {
  await assertOwnLeaves(tx, ownerId, {
    topicIds: input.topicIds,
    ageCategoryIds: input.ageCategoryIds,
    sourceIds: input.sourceId ? [input.sourceId] : [],
  });
  const code = formatTestCode(await nextTestSeq(tx));

  const [created] = await tx
    .insert(testQuestions)
    .values({
      code,
      ownerId,
      kind: input.kind,
      bodyMd: input.bodyMd,
      explanationMd: input.explanationMd,
      level: input.level ?? null,
      sourceId: input.sourceId ?? null,
      originalMd: input.originalMd ?? null,
      originalLang: input.originalMd ? (input.originalLang ?? null) : null,
    })
    .returning({ id: testQuestions.id });
  if (!created) throw new Error("Test insert returned no rows");
  await writeChildren(tx, created.id, input);
  return { id: created.id, code };
}

/**
 * Re-check every stored answer to the question against its new key and
 * fix the verdicts that changed (score follows the step's max_points).
 * Returns how many submissions flipped.
 */
async function regradeSubmissions(
  tx: Tx,
  questionId: string,
  question: QuestionForCheck
): Promise<number> {
  const rows = (await tx.execute(sql`
    SELECT sub.id, sub.option_id, sub.answer_text, sub.is_correct
    FROM submissions sub
    JOIN course_steps s ON s.id = sub.step_id
    WHERE s.test_question_id = ${questionId} AND sub.kind = 'test'
  `)) as unknown as Array<{
    id: string;
    option_id: string | null;
    answer_text: string | null;
    is_correct: boolean | null;
  }>;
  const flipped = rows.flatMap((r) => {
    const ok = checkAnswer(question, { optionId: r.option_id, text: r.answer_text });
    return ok === r.is_correct ? [] : [{ id: r.id, ok }];
  });
  if (flipped.length === 0) return 0;
  const values = sql.join(
    flipped.map((f) => sql`(${f.id}::uuid, ${f.ok}::boolean)`),
    sql`, `
  );
  await tx.execute(sql`
    UPDATE submissions sub
    SET is_correct = v.ok,
        score = CASE WHEN v.ok THEN coalesce(s.max_points, 0) ELSE 0 END,
        updated_at = now()
    FROM (VALUES ${values}) AS v(id, ok), course_steps s
    WHERE sub.id = v.id AND s.id = sub.step_id
  `);
  // An answer that became correct finishes its step (courses that count
  // only passed steps as done would otherwise keep it open).
  const nowCorrect = flipped.filter((f) => f.ok).map((f) => sql`${f.id}::uuid`);
  if (nowCorrect.length > 0) {
    await tx.execute(sql`
      INSERT INTO step_progress (student_id, step_id, opened_at, completed_at)
      SELECT sub.student_id, sub.step_id, now(), now()
      FROM submissions sub
      WHERE sub.id IN (${sql.join(nowCorrect, sql`, `)})
      ON CONFLICT (student_id, step_id)
      DO UPDATE SET completed_at = coalesce(step_progress.completed_at, excluded.completed_at)
    `);
  }
  // An answer that became wrong reopens its step in "passed" courses when
  // the student has no correct answer left and still has a try — the same
  // rule insertAttempt applies (no try left still counts as done).
  const nowWrong = flipped.filter((f) => !f.ok).map((f) => sql`${f.id}::uuid`);
  if (nowWrong.length > 0) {
    await tx.execute(sql`
      UPDATE step_progress sp
      SET completed_at = NULL
      FROM (
        SELECT DISTINCT sub.student_id, sub.step_id
        FROM submissions sub
        WHERE sub.id IN (${sql.join(nowWrong, sql`, `)})
      ) AS t, course_steps s, course_points p, course_stages st, course_chapters ch, courses c
      WHERE sp.student_id = t.student_id AND sp.step_id = t.step_id
        AND s.id = t.step_id AND p.id = s.point_id AND st.id = p.stage_id
        AND ch.id = st.chapter_id AND c.id = ch.course_id
        AND c.completion_rule = 'passed'
        AND sp.completed_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM submissions o
          WHERE o.student_id = t.student_id AND o.step_id = t.step_id
            AND o.kind = 'test' AND o.is_correct
        )
        AND (
          c.max_attempts IS NULL
          OR (SELECT count(*) FROM submissions o
              WHERE o.student_id = t.student_id AND o.step_id = t.step_id
                AND o.status <> 'returned') < c.max_attempts
        )
    `);
  }
  return flipped.length;
}

export async function updateTestTx(
  id: string,
  raw: TestInputRaw,
  ownerId: string
): Promise<{ optionIds: string[] }> {
  const input = parseTestInput(raw);
  return db.transaction((tx) => updateTestInTx(tx, id, input, ownerId));
}

/**
 * The body of {@link updateTestTx}, for callers that already hold a
 * transaction (the XLSX import's upsert). Closed options without an id
 * are new; `keepOptionsByPosition` instead reuses the stored options in
 * order (the import has no option ids, and students' picks must stay
 * linked).
 */
export async function updateTestInTx(
  tx: Tx,
  id: string,
  parsed: ReturnType<typeof parseTestInput>,
  ownerId: string,
  opts: { keepOptionsByPosition?: boolean } = {}
): Promise<{ optionIds: string[] }> {
  let input = parsed;
  // Answers given to an open question can't be re-read as option picks
  // (and vice versa) — changing the kind would zero them all.
  const [current] = await tx
    .select({ kind: testQuestions.kind })
    .from(testQuestions)
    .where(and(eq(testQuestions.id, id), eq(testQuestions.ownerId, ownerId)))
    .for("update");
  if (!current) throw new TestRuleError("Test topilmadi");
  if (current.kind !== input.kind) {
    const answered = (await tx.execute(sql`
      SELECT 1 FROM submissions sub
      JOIN course_steps s ON s.id = sub.step_id
      WHERE s.test_question_id = ${id} AND sub.kind = 'test'
      UNION ALL SELECT 1 FROM exam_answers WHERE question_id = ${id}
      UNION ALL SELECT 1 FROM question_practice WHERE question_id = ${id}
      LIMIT 1
    `)) as unknown as unknown[];
    if (answered.length > 0) {
      throw new TestRuleError(
        "Bu testga o'quvchilar javob bergan — turini (ochiq/yopiq) o'zgartirib bo'lmaydi. Yangi test yarating."
      );
    }
  }
  if (opts.keepOptionsByPosition && input.kind === "closed") {
    const stored = await tx
      .select({ id: testOptions.id })
      .from(testOptions)
      .where(eq(testOptions.questionId, id))
      .orderBy(testOptions.position);
    input = {
      ...input,
      options: input.options.map((o, i) => ({ ...o, id: stored[i]?.id })),
    };
  }
  const updated = await tx
    .update(testQuestions)
    .set({
      kind: input.kind,
      bodyMd: input.bodyMd,
      explanationMd: input.explanationMd,
      ...(input.level !== undefined ? { level: input.level } : {}),
      ...(input.sourceId !== undefined ? { sourceId: input.sourceId } : {}),
      ...(input.originalMd !== undefined
        ? { originalMd: input.originalMd, originalLang: input.originalMd ? (input.originalLang ?? null) : null }
        : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(testQuestions.id, id), eq(testQuestions.ownerId, ownerId)))
    .returning({ id: testQuestions.id });
  if (updated.length === 0) throw new TestRuleError("Test topilmadi");
  await assertOwnLeaves(tx, ownerId, {
    topicIds: input.topicIds,
    ageCategoryIds: input.ageCategoryIds,
    sourceIds: input.sourceId ? [input.sourceId] : [],
  });
  await tx.delete(testOpenAnswers).where(eq(testOpenAnswers.questionId, id));
  await tx.delete(testQuestionTopics).where(eq(testQuestionTopics.questionId, id));
  await tx
    .delete(testQuestionAgeCategories)
    .where(eq(testQuestionAgeCategories.questionId, id));
  const optionIds = await writeChildren(tx, id, input);
  // The key may have changed: stored verdicts must follow it.
  const regraded = await regradeSubmissions(
    tx,
    id,
    input.kind === "closed"
      ? {
          kind: "closed",
          options: input.options.map((o, i) => ({ id: optionIds[i]!, isCorrect: o.isCorrect })),
        }
      : { kind: "open", answers: input.answers }
  );
  await regradeQuestion(tx, id);
  if (regraded > 0) {
    await audit(tx, {
      actorId: ownerId,
      action: "test.regrade",
      targetType: "test_question",
      targetId: id,
      details: { submissions: regraded },
    });
  }
  return { optionIds };
}

/** Options, answers and links cascade. Refused while a course uses it. */
export async function deleteTestTx(id: string, ownerId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // Ownership first: a foreign id must look like "not found", not leak usage.
    const [own] = await tx
      .select({ id: testQuestions.id })
      .from(testQuestions)
      .where(and(eq(testQuestions.id, id), eq(testQuestions.ownerId, ownerId)));
    if (!own) throw new TestRuleError("Test topilmadi");
    const used =
      (await usedInCoursesMessage(tx, "test", [id])) ?? (await usedInExamsMessage(tx, [id]));
    if (used) throw new TestRuleError(used);
    const deleted = await tx
      .delete(testQuestions)
      .where(and(eq(testQuestions.id, id), eq(testQuestions.ownerId, ownerId)))
      .returning({ id: testQuestions.id });
    if (deleted.length === 0) throw new TestRuleError("Test topilmadi");
  });
}
