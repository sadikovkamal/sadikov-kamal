// Phase 3 test-question bank: create closed + open questions, DB-level
// "one correct option" guard, server validation, owner isolation, and
// "Sinab ko'rish" == checkAnswer. Two throwaway teachers, deleted in `finally`.
//
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/tests-smoke.ts

import "../src/db/load-env";

import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db";
import {
  users,
  topics,
  ageCategories,
  testQuestions,
  testOptions,
  testOpenAnswers,
} from "../src/db/schema";
import { createTopic, createAgeCategory } from "../src/lib/taxonomy/mutations";
import { createTestTx, updateTestTx, deleteTestTx } from "../src/lib/tests/mutations";
import { getTestByCode, listTests, toCheckable, tryTestAnswer } from "../src/lib/tests/queries";
import { checkAnswer, type StudentAnswer } from "../src/lib/tests/check-answer";
import { TestRuleError, type TestInputRaw } from "../src/lib/tests/validate";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function rejects(fn: () => Promise<unknown>, label: string, check?: (e: unknown) => boolean) {
  try {
    await fn();
  } catch (e) {
    if (check && !check(e)) throw new Error(`wrong rejection for ${label}: ${String(e)}`);
    return;
  }
  throw new Error(`expected rejection: ${label}`);
}

const isRule = (e: unknown) => e instanceof TestRuleError;
const SUFFIX = `tests-${Date.now()}`;

async function makeTeacher(tag: string) {
  const [u] = await db
    .insert(users)
    .values({
      email: `${tag}-${SUFFIX}@example.test`,
      passwordHash: "!unusable",
      fullName: `TestsSmoke ${tag}`,
      isTeacher: true,
    })
    .returning({ id: users.id });
  const id = u!.id;
  const topicId = await createTopic({ name: `Topic ${tag}`, parentId: null, description: null }, id);
  const ageId = await createAgeCategory({ name: `Age ${tag}`, description: null }, id);
  const [t] = await db.select({ code: topics.code }).from(topics).where(eq(topics.id, topicId));
  const [a] = await db.select({ code: ageCategories.code }).from(ageCategories).where(eq(ageCategories.id, ageId));
  return { id, topicId, topicCode: t!.code, ageId, ageCode: a!.code };
}

const opt = (bodyMd: string, isCorrect = false) => ({ bodyMd, isCorrect });

async function main() {
  const teacherIds: string[] = [];
  try {
    const a = await makeTeacher("a");
    teacherIds.push(a.id);
    const b = await makeTeacher("b");
    teacherIds.push(b.id);

    // 1. Create both kinds.
    const closedInput: TestInputRaw = {
      kind: "closed",
      bodyMd: "Qaysi son tub? $x^2$",
      explanationMd: "  ",
      topicIds: [a.topicId],
      ageCategoryIds: [a.ageId],
      options: [opt("4"), opt("$7$", true), opt("9")],
    };
    const closed = await createTestTx(closedInput, a.id);
    const open = await createTestTx(
      {
        kind: "open",
        bodyMd: "Poytaxt yoki yarim",
        explanationMd: "Izoh",
        answers: [
          { text: " Toshkent ", matchMode: "text", tolerance: 5 },
          { text: "1/2", matchMode: "number", tolerance: 0.01 },
        ],
      },
      a.id
    );
    assert(/^T\d{7}$/.test(closed.code) && /^T\d{7}$/.test(open.code), `codes ${closed.code} ${open.code}`);
    assert(closed.code !== open.code, "distinct codes");

    const qc = await getTestByCode(a.id, closed.code);
    assert(qc && qc.kind === "closed" && qc.options.length === 3, "closed round-trip");
    assert(qc.options.map((o) => o.bodyMd).join() === "4,$7$,9", "option order kept");
    assert(qc.options.filter((o) => o.isCorrect).length === 1 && qc.options[1]!.isCorrect, "one correct (B)");
    assert(qc.explanationMd === null, "blank explanation stored as null");
    assert(qc.topicIds.join() === a.topicId && qc.ageCategoryIds.join() === a.ageId, "taxonomy links");
    const qo = await getTestByCode(a.id, open.code);
    assert(qo && qo.kind === "open" && qo.answers.length === 2 && qo.options.length === 0, "open round-trip");
    assert(qo.answers[0]!.answerText === "Toshkent" && qo.answers[0]!.tolerance === null, "text answer trimmed, tolerance dropped");
    assert(qo.answers[1]!.matchMode === "number" && qo.answers[1]!.tolerance === 0.01, "number answer + tolerance");
    console.log("[1] closed + open created and read back");

    // 2. DB guard: a second correct option on the same question is refused.
    await rejects(
      () => db.insert(testOptions).values({ questionId: qc.id, bodyMd: "x", isCorrect: true, position: 9 }),
      "second correct option",
      (e) => /test_options_one_correct_idx|duplicate key/.test(String((e as { cause?: unknown }).cause ?? e))
    );
    await db.insert(testOptions).values({ questionId: qc.id, bodyMd: "extra wrong", isCorrect: false, position: 9 });
    await db.delete(testOptions).where(eq(testOptions.bodyMd, "extra wrong"));
    console.log("[2] partial unique index rejects a second correct option");

    // 3. Validation.
    const closedWith = (options: ReturnType<typeof opt>[]): TestInputRaw => ({ ...closedInput, options });
    await rejects(() => createTestTx(closedWith([opt("a", true)]), a.id), "1 option", isRule);
    await rejects(
      () => createTestTx(closedWith(Array.from({ length: 9 }, (_, i) => opt(String(i), i === 0))), a.id),
      "9 options",
      isRule
    );
    await rejects(() => createTestTx(closedWith([opt("a"), opt("b")]), a.id), "zero correct", isRule);
    await rejects(() => createTestTx(closedWith([opt("a", true), opt("b", true)]), a.id), "two correct", isRule);
    await rejects(() => createTestTx(closedWith([opt("a", true), opt("  ")]), a.id), "blank option", isRule);
    await rejects(() => createTestTx({ ...closedInput, bodyMd: " " }, a.id), "blank body", isRule);
    await rejects(() => createTestTx({ kind: "open", bodyMd: "q", answers: [] }, a.id), "open without answers", isRule);
    await rejects(
      () => createTestTx({ kind: "open", bodyMd: "q", answers: [{ text: "abc", matchMode: "number", tolerance: null }] }, a.id),
      "number answer not a number",
      isRule
    );
    await rejects(
      () => createTestTx({ kind: "open", bodyMd: "q", answers: [{ text: "1", matchMode: "number", tolerance: -1 }] }, a.id),
      "negative tolerance",
      isRule
    );
    // 2 and 8 options are the accepted bounds.
    const two = await createTestTx(closedWith([opt("a", true), opt("b")]), a.id);
    const eight = await createTestTx(closedWith(Array.from({ length: 8 }, (_, i) => opt(String(i), i === 7))), a.id);
    assert((await getTestByCode(a.id, eight.code))?.options.length === 8, "8-option test stored");
    await deleteTestTx(two.id, a.id);
    await deleteTestTx(eight.id, a.id);
    console.log("[3] validation: 2–8 options, exactly one correct, open needs answers");

    // 4. Owner isolation.
    assert((await getTestByCode(b.id, closed.code)) === null, "foreign code → null");
    assert((await tryTestAnswer(b.id, closed.code, { optionId: qc.options[1]!.id })) === null, "foreign try → null");
    assert((await listTests(b.id, {}, 1, 50)).total === 0, "b lists nothing");
    await rejects(() => updateTestTx(qc.id, { ...closedInput, bodyMd: "hijack" }, b.id), "update foreign", isRule);
    await rejects(() => deleteTestTx(qc.id, b.id), "delete foreign", isRule);
    await rejects(() => createTestTx({ ...closedInput, topicIds: [a.topicId] }, b.id), "foreign topic link");
    await rejects(() => createTestTx({ ...closedInput, topicIds: [], ageCategoryIds: [a.ageId] }, b.id), "foreign age link");
    await rejects(() => updateTestTx(qc.id, { ...closedInput, topicIds: [b.topicId] }, a.id), "own test → foreign topic");
    const after = await getTestByCode(a.id, closed.code);
    assert(after?.bodyMd === closedInput.bodyMd && after.topicIds.join() === a.topicId, "a's test untouched");
    console.log("[4] owner isolation holds");

    // 5. List filters.
    const list = async (f: Parameters<typeof listTests>[1]) => (await listTests(a.id, f, 1, 50)).rows.map((r) => r.code).sort().join();
    const both = [closed.code, open.code].sort().join();
    assert((await list({})) === both, "list all");
    assert((await list({ kind: "closed" })) === closed.code, "kind closed");
    assert((await list({ kind: "open" })) === open.code, "kind open");
    assert((await list({ topicCodes: [a.topicCode] })) === closed.code, "topic filter");
    assert((await list({ ageCategoryCodes: [a.ageCode] })) === closed.code, "age filter");
    assert((await list({ topicCodes: ["T999999"] })) === "", "unknown topic matches nothing");
    assert((await list({ search: "Poytaxt" })) === open.code, "FTS search");
    assert((await list({ search: open.code.toLowerCase() })) === open.code, "search by T-code");
    assert((await list({ search: "T9999999" })) === "", "unknown T-code matches nothing");
    console.log("[5] list filters (kind/topic/age/search)");

    // 6. Try-it == checkAnswer on the stored question.
    const cases: [string, StudentAnswer, boolean][] = [
      [closed.code, { optionId: qc.options[1]!.id }, true],
      [closed.code, { optionId: qc.options[0]!.id }, false],
      [closed.code, { optionId: null }, false],
      [open.code, { text: "toshKENT " }, true],
      [open.code, { text: "0,5" }, true],
      [open.code, { text: "0.505" }, true],
      [open.code, { text: "0.52" }, false],
      [open.code, { text: "   " }, false],
    ];
    for (const [code, ans, want] of cases) {
      const tried = await tryTestAnswer(a.id, code, ans);
      const direct = checkAnswer(toCheckable((await getTestByCode(a.id, code))!), ans);
      assert(tried === direct && tried === want, `try ${code} ${JSON.stringify(ans)}: ${tried} / ${direct} / ${want}`);
    }
    console.log("[6] Sinab ko'rish equals checkAnswer");

    // 7. Edit keeps option ids (submissions reference them): edited and
    // moved options keep theirs, new ones get one, dropped ones are gone.
    const [o4, o7, o9] = qc.options;
    const { optionIds } = await updateTestTx(
      qc.id,
      {
        ...closedInput,
        options: [{ ...opt("$7$"), id: o7!.id }, { ...opt("4 (tahrir)", true), id: o4!.id }, opt("11")],
      },
      a.id
    );
    const edited = (await getTestByCode(a.id, closed.code))!.options;
    assert(optionIds[0] === o7!.id && optionIds[1] === o4!.id && optionIds[2] !== o9!.id, "ids kept in place");
    assert(edited.map((o) => `${o.id}:${o.bodyMd}:${o.isCorrect}`).join() === optionIds.map((id, i) => `${id}:${["$7$", "4 (tahrir)", "11"][i]}:${i === 1}`).join(), "edited in place");

    // Update (closed → open) replaces children; delete cascades.
    await updateTestTx(qc.id, { kind: "open", bodyMd: "Yangi", answers: [{ text: "42", matchMode: "number", tolerance: null }] }, a.id);
    const upd = await getTestByCode(a.id, closed.code);
    assert(upd?.kind === "open" && upd.options.length === 0 && upd.answers.length === 1 && upd.topicIds.length === 0, "update replaced children");
    await deleteTestTx(qc.id, a.id);
    assert((await db.select().from(testOpenAnswers).where(eq(testOpenAnswers.questionId, qc.id))).length === 0, "answers cascaded");
    console.log("[7] update replaces children, delete cascades");
  } finally {
    if (teacherIds.length) {
      await db.delete(testQuestions).where(inArray(testQuestions.ownerId, teacherIds));
      await db.delete(topics).where(inArray(topics.ownerId, teacherIds));
      await db.delete(ageCategories).where(inArray(ageCategories.ownerId, teacherIds));
      await db.delete(users).where(inArray(users.id, teacherIds));
    }
  }
  console.log("\nTests smoke: PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("Tests smoke FAILED:", e);
  process.exit(1);
});
