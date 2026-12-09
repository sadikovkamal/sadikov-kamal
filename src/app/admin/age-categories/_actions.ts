"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { isSlugConflict, slugFormSchema } from "@/lib/taxonomy/refs";
import {
  createAgeCategory,
  updateAgeCategory,
  deleteAgeCategory,
} from "@/lib/taxonomy/mutations";

const ageCategorySchema = z.object({
  name: z.string().min(1).max(100),
  description: z
    .string()
    .max(1000)
    .nullable()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : null)),
  slug: slugFormSchema,
});

const idSchema = z.string().uuid();

export type ActionResult = { success: true } | { error: string };

export async function createAgeCategoryAction(
  raw: unknown
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = ageCategorySchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }
  try {
    await createAgeCategory(parsed.data, ownerId);
  } catch (e) {
    return { error: friendly(e, "Yosh toifasini yaratib bo'lmadi") };
  }
  revalidatePath("/admin/age-categories");
  revalidatePath("/admin");
  return { success: true };
}

export async function updateAgeCategoryAction(
  id: string,
  raw: unknown
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  const parsed = ageCategorySchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }
  try {
    await updateAgeCategory(id, parsed.data, ownerId);
  } catch (e) {
    return { error: friendly(e, "Saqlash muvaffaqiyatsiz tugadi") };
  }
  revalidatePath("/admin/age-categories");
  revalidatePath("/admin");
  return { success: true };
}

export async function deleteAgeCategoryAction(
  id: string
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  try {
    await deleteAgeCategory(id, ownerId);
  } catch (e) {
    return {
      error: friendly(
        e,
        "O'chirib bo'lmadi: bu toifaga tegishli masala yoki testlar bor. Avval ularni boshqa toifaga ko'chiring."
      ),
    };
  }
  revalidatePath("/admin/age-categories");
  revalidatePath("/admin");
  return { success: true };
}

function friendly(e: unknown, fallback: string): string {
  // See parallel comment in src/app/admin/sources/_actions.ts.
  if (isSlugConflict(e)) return "Bu slug boshqa yosh toifasida band";
  return fallback;
}
