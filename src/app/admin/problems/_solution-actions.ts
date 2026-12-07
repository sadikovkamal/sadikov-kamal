"use server";

import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { problems } from "@/db/schema";
import { requireWriteOwner } from "@/lib/auth/scope";
import { cleanupOrphans } from "@/lib/problems/orphans";
import { ProblemRuleError } from "@/lib/problems/mutations";
import {
  createSolutionTx,
  updateSolutionTx,
  deleteSolutionTx,
  reorderSolutionsTx,
} from "@/lib/problems/solutions";
import { PROBLEM_CODE_REGEX } from "@/lib/problems/codes";

export type SolutionActionResult = { error: string } | void;

const bodySchema = z
  .string()
  .trim()
  .min(1, "Yechim matni bo'sh bo'lmasligi kerak")
  .max(100_000, "Yechim matni juda uzun");
const idSchema = z.string().uuid();

async function problemIdByCode(code: string, ownerId: string) {
  if (!PROBLEM_CODE_REGEX.test(code)) return null;
  const [row] = await db
    .select({ id: problems.id })
    .from(problems)
    .where(and(eq(problems.code, code), eq(problems.createdBy, ownerId)))
    .limit(1);
  return row?.id ?? null;
}

function userMessage(e: unknown, fallback: string): string {
  if (e instanceof ProblemRuleError) return e.message;
  console.error("[solutions]", e);
  return fallback;
}

function revalidate(code: string) {
  revalidatePath(`/admin/problems/${code}`);
  // The list marks problems that have solutions.
  revalidatePath("/admin/problems");
}

export async function createSolutionAction(
  code: string,
  bodyMd: unknown
): Promise<SolutionActionResult> {
  const ownerId = await requireWriteOwner();
  const body = bodySchema.safeParse(bodyMd);
  if (!body.success) return { error: body.error.issues[0]!.message };
  const problemId = await problemIdByCode(code, ownerId);
  if (!problemId) return { error: "Masala topilmadi" };
  try {
    await createSolutionTx(problemId, body.data, ownerId);
  } catch (e) {
    return { error: userMessage(e, "Yechimni saqlab bo'lmadi") };
  }
  revalidate(code);
}

export async function updateSolutionAction(
  code: string,
  solutionId: unknown,
  bodyMd: unknown
): Promise<SolutionActionResult> {
  const ownerId = await requireWriteOwner();
  const id = idSchema.safeParse(solutionId);
  const body = bodySchema.safeParse(bodyMd);
  if (!id.success) return { error: "Yechim topilmadi" };
  if (!body.success) return { error: body.error.issues[0]!.message };
  let orphans: string[];
  try {
    ({ orphanStorageKeys: orphans } = await updateSolutionTx(
      id.data,
      body.data,
      ownerId
    ));
  } catch (e) {
    return { error: userMessage(e, "Yechimni saqlab bo'lmadi") };
  }
  await cleanupOrphans(orphans);
  revalidate(code);
}

export async function deleteSolutionAction(
  code: string,
  solutionId: unknown
): Promise<SolutionActionResult> {
  const ownerId = await requireWriteOwner();
  const id = idSchema.safeParse(solutionId);
  if (!id.success) return { error: "Yechim topilmadi" };
  let orphans: string[];
  try {
    ({ orphanStorageKeys: orphans } = await deleteSolutionTx(id.data, ownerId));
  } catch (e) {
    return { error: userMessage(e, "Yechim o'chirilmadi") };
  }
  await cleanupOrphans(orphans);
  revalidate(code);
}

export async function reorderSolutionsAction(
  code: string,
  orderedIds: unknown
): Promise<SolutionActionResult> {
  const ownerId = await requireWriteOwner();
  const ids = z.array(idSchema).max(100).safeParse(orderedIds);
  if (!ids.success) return { error: "Noto'g'ri tartib" };
  const problemId = await problemIdByCode(code, ownerId);
  if (!problemId) return { error: "Masala topilmadi" };
  try {
    await reorderSolutionsTx(problemId, ids.data, ownerId);
  } catch (e) {
    return { error: userMessage(e, "Tartibni saqlab bo'lmadi") };
  }
  revalidate(code);
}
