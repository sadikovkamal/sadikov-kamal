"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { getViewedTeacher } from "@/lib/auth/scope";
import { TaxonomyRuleError } from "@/lib/taxonomy/mutations";
import {
  DELETE_ALL_WORD,
  deleteGateError,
  deleteTaxonomyNodes,
  MAX_DELETE_IDS,
  previewTaxonomyDelete,
  type DeletePlan,
  type TaxonomyKind,
} from "@/lib/taxonomy/delete";

/**
 * Server side of the taxonomy delete dialogs (single node, selection,
 * "Hammasini o'chirish"). Admin-only — checked here on every call, not
 * only by hiding buttons — and always on the admin's own bank.
 */

const kindSchema = z.enum(["topics", "sources", "age_categories"]);
const idsSchema = z.array(z.string().uuid()).max(MAX_DELETE_IDS);

async function gate(): Promise<{ userId: string } | { error: string }> {
  const user = await getCurrentUser();
  const error = deleteGateError(user, !!(await getViewedTeacher()));
  return error ? { error } : { userId: user!.id };
}

export type PreviewResult = { lift: DeletePlan; branch: DeletePlan } | { error: string };

/** Counts for both choices of the dialog (selection or one node). */
export async function previewTaxonomyDeleteAction(kind: TaxonomyKind, ids: string[]): Promise<PreviewResult> {
  const g = await gate();
  if ("error" in g) return g;
  const k = kindSchema.safeParse(kind);
  const i = idsSchema.safeParse(ids);
  if (!k.success || !i.success || i.data.length === 0) return { error: "Noto'g'ri so'rov" };
  try {
    const [lift, branch] = [
      await previewTaxonomyDelete({ kind: k.data, ownerId: g.userId, mode: "lift", ids: i.data }),
      await previewTaxonomyDelete({ kind: k.data, ownerId: g.userId, mode: "branch", ids: i.data }),
    ];
    return { lift, branch };
  } catch (e) {
    return { error: e instanceof TaxonomyRuleError ? e.message : "Hisoblab bo'lmadi" };
  }
}

export async function previewTaxonomyDeleteAllAction(kind: TaxonomyKind): Promise<{ plan: DeletePlan } | { error: string }> {
  const g = await gate();
  if ("error" in g) return g;
  const k = kindSchema.safeParse(kind);
  if (!k.success) return { error: "Noto'g'ri so'rov" };
  return { plan: await previewTaxonomyDelete({ kind: k.data, ownerId: g.userId, mode: "all", ids: [] }) };
}

const deleteSchema = z.discriminatedUnion("mode", [
  z.object({ kind: kindSchema, mode: z.enum(["lift", "branch"]), ids: idsSchema.min(1) }),
  z.object({ kind: kindSchema, mode: z.literal("all"), confirm: z.string() }),
]);

export type DeleteResult = { success: true; plan: DeletePlan } | { error: string };

export async function deleteTaxonomyAction(raw: unknown): Promise<DeleteResult> {
  const g = await gate();
  if ("error" in g) return g;
  const parsed = deleteSchema.safeParse(raw);
  if (!parsed.success) return { error: "Noto'g'ri so'rov" };
  const input = parsed.data;
  if (input.mode === "all" && input.confirm.trim().toLowerCase() !== DELETE_ALL_WORD[input.kind]) {
    return { error: `Tasdiqlash uchun «${DELETE_ALL_WORD[input.kind]}» deb yozing` };
  }
  try {
    const plan = await deleteTaxonomyNodes({
      kind: input.kind,
      ownerId: g.userId,
      actorId: g.userId,
      mode: input.mode,
      ids: input.mode === "all" ? [] : input.ids,
    });
    for (const p of ["/admin/topics", "/admin/sources", "/admin/age-categories", "/admin/problems", "/admin/tests", "/admin"]) {
      revalidatePath(p);
    }
    return { success: true, plan };
  } catch (e) {
    if (e instanceof TaxonomyRuleError) return { error: e.message };
    console.error("[taxonomy-delete]", e);
    return { error: "O'chirib bo'lmadi — hech narsa o'zgarmadi" };
  }
}
