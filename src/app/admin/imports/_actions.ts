"use server";

import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { planUndo, undoBatch, UndoError, type UndoLinkedRow } from "@/lib/imports/batches";

export interface UndoPlanView {
  total: number;
  free: number;
  updatedNotReverted: number;
  linked: UndoLinkedRow[];
}

export async function planUndoAction(id: string): Promise<UndoPlanView | { error: string }> {
  const ownerId = await requireWriteOwner();
  const plan = await planUndo(id, ownerId);
  if (!plan) return { error: "Import topilmadi" };
  return {
    total: plan.total,
    free: plan.free,
    updatedNotReverted: plan.updatedNotReverted,
    linked: plan.linked,
  };
}

export async function undoImportAction(
  id: string,
  confirmLinked: boolean
): Promise<{ deleted: number; stepsDeleted: number; kept: number } | { error: string }> {
  const ownerId = await requireWriteOwner();
  try {
    const r = await undoBatch(id, ownerId, { confirmLinked });
    for (const p of ["/admin/imports", "/admin/problems", "/admin/tests", "/admin/topics", "/admin/sources", "/admin/age-categories", "/admin/courses", "/admin"]) {
      revalidatePath(p);
    }
    return { deleted: r.deleted, stepsDeleted: r.stepsDeleted, kept: r.kept.length };
  } catch (e) {
    if (e instanceof UndoError) return { error: e.message };
    console.error("[import undo]", e);
    return { error: "Bekor qilib bo'lmadi. Qaytadan urinib ko'ring." };
  }
}
