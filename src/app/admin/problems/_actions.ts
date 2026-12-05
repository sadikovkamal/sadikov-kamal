"use server";

import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { problems } from "@/db/schema";
import { requireWriteOwner } from "@/lib/auth/scope";
import { cleanupOrphans, PROBLEM_IMAGE_KEY_RE } from "@/lib/problems/orphans";
import {
  createProblemTx,
  updateProblemTx,
  deleteProblemTx,
  bulkDeleteProblemsTx,
  bulkUpdateProblemsTx,
  ProblemRuleError,
  type ProblemInput,
} from "@/lib/problems/mutations";
import { BULK_OP_LIMIT } from "./_constants";
import { PROBLEM_CODE_REGEX } from "@/lib/problems/codes";

/**
 * The detail / edit URLs use the human-facing P####### code, so the
 * single-item actions take a code, resolve it to the internal UUID,
 * then call the mutation. Returns the UUID, or `null` if no row.
 */
async function resolveProblemIdByCode(
  code: string,
  ownerId: string
): Promise<string | null> {
  const row = await db
    .select({ id: problems.id })
    .from(problems)
    .where(and(eq(problems.code, code), eq(problems.createdBy, ownerId)))
    .limit(1);
  return row[0]?.id ?? null;
}

/**
 * Bust every cache that depends on per-source / per-topic problem
 * counts. Call after any problem create / update / delete — otherwise
 * the source explorer + topic tree keep showing pre-write rollup values
 * until the next manual mutation forces a refresh.
 */
function revalidateProblemSurfaces(detailCode?: string) {
  revalidatePath("/admin/problems");
  revalidatePath("/admin/sources");
  revalidatePath("/admin/topics");
  revalidatePath("/admin");
  if (detailCode) revalidatePath(`/admin/problems/${detailCode}`);
}

/**
 * Taxonomy-rule errors from the mutations are written for the teacher;
 * any other error (Drizzle/Postgres) is logged and replaced by `fallback`.
 */
function userMessage(e: unknown, fallback: string): string {
  if (e instanceof ProblemRuleError) {
    return e.message;
  }
  console.error("[problems]", e);
  return fallback;
}

/** Same order of magnitude as a course text step. */
const MAX_BODY_CHARS = 100_000;

const problemSchema = z.object({
  bodyMd: z
    .string()
    .min(1, "Masala matni bo'sh bo'lmasligi kerak")
    .max(MAX_BODY_CHARS, "Masala matni juda uzun"),
  sourceId: z.string().uuid("Manbani tanlang"),
  topicIds: z.array(z.string().uuid()).min(1, "Kamida bitta mavzuni tanlang"),
  // Age categories — UUID references into the `age_categories` taxonomy.
  // A problem can match multiple buckets (e.g. "10-sinf" + "11-sinf" or
  // "11-sinf" + "Talaba"). At least one is required so listing/filtering
  // by audience always has a sensible answer.
  ageCategoryIds: z
    .array(z.string().uuid())
    .min(1, "Kamida bitta yosh toifasini tanlang"),
  // Methods are optional (zero or more allowed). Default to [] so callers
  // that omit the key from the payload (e.g. older form revisions) keep
  // working without sending undefined into the mutation.
  methodIds: z.array(z.string().uuid()).optional().default([]),
  // publicUrl from the client is ignored (stripped) — it's never stored.
  image: z
    .object({
      storageKey: z.string().regex(PROBLEM_IMAGE_KEY_RE, "Rasm kaliti yaroqsiz"),
      originalFilename: z.string(),
      sizeBytes: z.number().int().nonnegative(),
      mimeType: z.string().min(1),
    })
    .nullable()
    .default(null),
});

export type ProblemActionResult = { error: string } | void;

export async function createProblemAction(
  raw: unknown
): Promise<ProblemActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = problemSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }

  const input: ProblemInput = parsed.data;

  let created: { id: string; code: string };
  try {
    created = await createProblemTx(input, ownerId);
  } catch (e) {
    return { error: userMessage(e, "Masalani saqlab bo'lmadi") };
  }

  revalidateProblemSurfaces(created.code);
  // redirect() throws an internal Next.js signal; must run outside try/catch.
  redirect(`/admin/problems/${created.code}`);
}

export async function updateProblemAction(
  code: string,
  raw: unknown
): Promise<ProblemActionResult> {
  const ownerId = await requireWriteOwner();
  if (!PROBLEM_CODE_REGEX.test(code)) return { error: "Masala kodi noto'g'ri" };
  const parsed = problemSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }

  const id = await resolveProblemIdByCode(code, ownerId);
  if (!id) return { error: "Masala topilmadi" };

  const input: ProblemInput = parsed.data;

  let orphans: string[] = [];
  try {
    const result = await updateProblemTx(id, input, ownerId);
    orphans = result.orphanStorageKeys;
  } catch (e) {
    return { error: userMessage(e, "Masalani saqlab bo'lmadi") };
  }

  await cleanupOrphans(orphans);

  revalidateProblemSurfaces(code);
  redirect(`/admin/problems/${code}`);
}

export async function deleteProblemAction(
  code: string
): Promise<ProblemActionResult> {
  const ownerId = await requireWriteOwner();
  if (!PROBLEM_CODE_REGEX.test(code)) return { error: "Masala kodi noto'g'ri" };

  const id = await resolveProblemIdByCode(code, ownerId);
  if (!id) return { error: "Masala topilmadi" };

  let orphans: string[] = [];
  try {
    const result = await deleteProblemTx(id, ownerId);
    orphans = result.orphanStorageKeys;
  } catch (e) {
    return { error: userMessage(e, "Masala o'chirilmadi") };
  }

  await cleanupOrphans(orphans);

  revalidateProblemSurfaces();
  redirect("/admin/problems");
}

const bulkDeleteSchema = z
  .array(z.string().uuid())
  .max(
    BULK_OP_LIMIT,
    `Bir vaqtda ${BULK_OP_LIMIT} dan ortiq masala o'chirib bo'lmaydi`
  );

/**
 * Bulk-delete returns `deletedIds` on success so the caller can drop
 * those entries from any client-side selection state without re-querying
 * (today: the layout-scoped selection context — see
 * `_selection-context.tsx`). The transaction is all-or-nothing, so on
 * the success branch the parsed input IS the set that got deleted.
 */
export async function bulkDeleteProblemsAction(
  ids: string[],
): Promise<{ error: string } | { deletedIds: string[] }> {
  const ownerId = await requireWriteOwner();
  const parsed = bulkDeleteSchema.safeParse(ids);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Noto'g'ri so'rov",
    };
  }
  if (parsed.data.length === 0) return { deletedIds: [] };

  let orphans: string[] = [];
  try {
    const result = await bulkDeleteProblemsTx(parsed.data, ownerId);
    orphans = result.orphanStorageKeys;
  } catch (e) {
    return { error: userMessage(e, "Masalalarni o'chirib bo'lmadi") };
  }

  await cleanupOrphans(orphans);
  revalidateProblemSurfaces();
  return { deletedIds: parsed.data };
}

/**
 * Bulk-update one or more shared fields on a set of problems. Each
 * field is optional — only fields present in the payload are applied,
 * and m2m fields (topics, age categories) replace the existing set on
 * every selected problem.
 *
 * Constraints:
 *   - 1..500 problem ids
 *   - At least one field present (sourceId / ageCategoryIds / topicIds)
 *   - m2m fields, when present, must contain ≥ 1 id (matches the schema's
 *     "every problem must have at least one topic and one age category"
 *     rule — see ProblemInput).
 */
const bulkUpdateSchema = z
  .object({
    ids: z
      .array(z.string().uuid())
      .min(1)
      .max(
        BULK_OP_LIMIT,
        `Bir vaqtda ${BULK_OP_LIMIT} dan ortiq masalani o'zgartirib bo'lmaydi`
      ),
    sourceId: z.string().uuid().optional(),
    ageCategoryIds: z.array(z.string().uuid()).min(1).optional(),
    topicIds: z.array(z.string().uuid()).min(1).optional(),
    /** Methods can be cleared via bulk-edit — empty array means "no methods". */
    methodIds: z.array(z.string().uuid()).optional(),
  })
  .refine(
    (data) =>
      data.sourceId !== undefined ||
      data.ageCategoryIds !== undefined ||
      data.topicIds !== undefined ||
      data.methodIds !== undefined,
    { message: "Kamida bitta maydonni o'zgartiring" }
  );

export async function bulkUpdateProblemsAction(input: unknown) {
  const ownerId = await requireWriteOwner();
  const parsed = bulkUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan",
    };
  }
  try {
    await bulkUpdateProblemsTx(parsed.data, ownerId);
  } catch (e) {
    return { error: userMessage(e, "Masalalarni o'zgartirib bo'lmadi") };
  }
  revalidateProblemSurfaces();
  return;
}
