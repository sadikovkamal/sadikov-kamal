"use server";

import { z } from "zod";
import { requireWriteOwner } from "@/lib/auth/scope";
import type { BankView } from "@/lib/courses/doc";
import { applyDocOp, docOpSchema, loadBankViews } from "@/lib/courses/doc-ops";
import { CourseRuleError } from "@/lib/courses/mutations";
import { createProblemTx, ProblemRuleError } from "@/lib/problems/mutations";
import { createTestTx, updateTestTx } from "@/lib/tests/mutations";
import { getTestByCode } from "@/lib/tests/queries";
import { TestRuleError, type TestInputRaw } from "@/lib/tests/validate";

/**
 * Autosave of the course editor. No revalidation: the page already shows
 * the result, and re-rendering a whole course after every pause in typing
 * would be the slow part. `resync` asks the page to reload instead.
 */
export type SaveResult = { ok: true; resync: boolean } | { ok: false; at: number; error: string; resync: boolean };

export async function saveDocAction(raw: unknown): Promise<SaveResult> {
  const ownerId = await requireWriteOwner();
  const ops = z.array(z.unknown()).max(100).parse(raw);
  let resync = false;
  for (const [at, op] of ops.entries()) {
    const parsed = docOpSchema.safeParse(op);
    if (!parsed.success) {
      return { ok: false, at, error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot", resync };
    }
    try {
      resync = (await applyDocOp(ownerId, parsed.data)) || resync;
    } catch (e) {
      if (e instanceof CourseRuleError) return { ok: false, at, error: e.message, resync };
      // Anything else (a lost connection…) is thrown: the editor retries.
      console.error("[courses] autosave", parsed.data.type, e);
      throw new Error("autosave failed");
    }
  }
  return { ok: true, resync };
}

const ids = z.array(z.uuid()).max(100);

/** What the editor shows of the picked bank items, in the order picked. */
export async function loadBankAction(raw: unknown): Promise<BankView[]> {
  const ownerId = await requireWriteOwner();
  const refs = z.array(z.object({ kind: z.enum(["problem", "test"]), id: z.uuid() })).max(100).parse(raw);
  const pick = (kind: string) => refs.filter((r) => r.kind === kind).map((r) => r.id);
  const views = await loadBankViews(ownerId, { problemIds: pick("problem"), testIds: pick("test") });
  return refs.flatMap((r) => views.get(r.id) ?? []);
}

type ItemResult = { item: BankView } | { error: string };

/** Create a bank test, or edit one (`code`), without leaving the course. */
export async function saveTestAction(raw: { code: string | null; input: TestInputRaw }): Promise<ItemResult> {
  const ownerId = await requireWriteOwner();
  try {
    let testId: string;
    if (raw.code === null) {
      testId = (await createTestTx(raw.input, ownerId)).id;
    } else {
      const stored = await getTestByCode(ownerId, String(raw.code));
      if (!stored) return { error: "Test topilmadi" };
      // The course editor doesn't show these; an update without them clears them.
      const { topicIds, ageCategoryIds } = stored;
      await updateTestTx(stored.id, { ...raw.input, topicIds, ageCategoryIds }, ownerId);
      testId = stored.id;
    }
    return { item: (await loadBankViews(ownerId, { testIds: [testId] })).get(testId)! };
  } catch (e) {
    if (e instanceof TestRuleError || e instanceof ProblemRuleError) return { error: e.message };
    console.error("[courses] test", e);
    return { error: "Testni saqlab bo'lmadi" };
  }
}

const problemSchema = z.object({
  bodyMd: z
    .string()
    .max(100_000, "Masala matni juda uzun")
    .refine((s) => s.trim() !== "", "Masala matnini yozing"),
  sourceId: z.uuid("Manbani tanlang"),
  topicIds: ids.min(1, "Mavzuni tanlang"),
  ageCategoryIds: ids.min(1, "Yosh toifasini tanlang"),
});

/** Create a bank problem without leaving the course. */
export async function createCourseProblemAction(raw: unknown): Promise<ItemResult> {
  const ownerId = await requireWriteOwner();
  const parsed = problemSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  try {
    const { id } = await createProblemTx(parsed.data, ownerId);
    return { item: (await loadBankViews(ownerId, { problemIds: [id] })).get(id)! };
  } catch (e) {
    if (e instanceof ProblemRuleError) return { error: e.message };
    console.error("[courses] problem", e);
    return { error: "Masalani saqlab bo'lmadi" };
  }
}
