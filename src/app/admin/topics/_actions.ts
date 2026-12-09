"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { isSlugConflict, slugFormSchema } from "@/lib/taxonomy/refs";
import {
  createTopic,
  updateTopic,
  deleteTopic,
  TaxonomyRuleError,
} from "@/lib/taxonomy/mutations";

const topicSchema = z.object({
  name: z.string().min(1).max(100),
  parentId: z.string().uuid().nullable(),
  description: z.string().max(1000).nullable(),
  slug: slugFormSchema,
});

const idSchema = z.string().uuid();

export type ActionResult = { success: true } | { error: string };

export async function createTopicAction(raw: unknown): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = topicSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }
  try {
    await createTopic(parsed.data, ownerId);
  } catch (e) {
    return {
      error: friendlyError(e, "Mavzu yaratib bo'lmadi (nom band bo'lishi mumkin)"),
    };
  }
  revalidatePath("/admin/topics");
  revalidatePath("/admin");
  return { success: true };
}

export async function updateTopicAction(
  id: string,
  raw: unknown
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  const parsed = topicSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }
  if (parsed.data.parentId === id) {
    return { error: "Mavzu o'ziga parent bo'la olmaydi" };
  }
  try {
    await updateTopic(id, parsed.data, ownerId);
  } catch (e) {
    return { error: friendlyError(e, "Saqlash muvaffaqiyatsiz tugadi") };
  }
  revalidatePath("/admin/topics");
  revalidatePath("/admin");
  return { success: true };
}

export async function deleteTopicAction(id: string): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  try {
    await deleteTopic(id, ownerId);
  } catch (e) {
    return {
      error: friendlyError(
        e,
        "O'chirib bo'lmadi: bu mavzuga bog'liq masala yoki testlar bor. Avval ularni boshqa mavzuga ko'chiring."
      ),
    };
  }
  revalidatePath("/admin/topics");
  revalidatePath("/admin");
  return { success: true };
}

function friendlyError(e: unknown, fallback: string): string {
  if (e instanceof TaxonomyRuleError) return e.message;
  if (isSlugConflict(e)) return "Bu slug boshqa mavzuda band";
  const msg = e instanceof Error ? e.message : String(e);
  // Postgres unique constraint — only error class we still translate.
  // Foreign-key violations (RESTRICT on delete) reuse `fallback`, so we
  // don't pattern-match them.
  if (/unique/i.test(msg) || /23505/.test(msg)) {
    return "Bu nomli mavzu allaqachon mavjud";
  }
  return fallback;
}
