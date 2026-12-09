"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { isSlugConflict, slugFormSchema } from "@/lib/taxonomy/refs";
import {
  createSource,
  updateSource,
  deleteSource,
  TaxonomyRuleError,
} from "@/lib/taxonomy/mutations";

const sourceSchema = z.object({
  name: z.string().min(1).max(100),
  parentId: z.string().uuid().nullable(),
  logoStorageKey: z
    .string()
    .max(500)
    .nullable()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : null)),
  description: z
    .string()
    .max(2000)
    .nullable()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : null)),
  slug: slugFormSchema,
});

const idSchema = z.string().uuid();

export type ActionResult = { success: true } | { error: string };

export async function createSourceAction(raw: unknown): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  const parsed = sourceSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }
  try {
    await createSource(parsed.data, ownerId);
  } catch (e) {
    return { error: friendly(e, "Manba yaratib bo'lmadi") };
  }
  revalidatePath("/admin/sources");
  revalidatePath("/admin");
  return { success: true };
}

export async function updateSourceAction(
  id: string,
  raw: unknown
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  const parsed = sourceSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ma'lumot noto'g'ri kiritilgan" };
  }
  if (parsed.data.parentId === id) {
    return { error: "Manba o'ziga parent bo'la olmaydi" };
  }
  try {
    await updateSource(id, parsed.data, ownerId);
  } catch (e) {
    return { error: friendly(e, "Saqlash muvaffaqiyatsiz tugadi") };
  }
  revalidatePath("/admin/sources");
  revalidatePath("/admin");
  return { success: true };
}

export async function deleteSourceAction(id: string): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  if (!idSchema.safeParse(id).success) return { error: "Noto'g'ri identifikator" };
  try {
    await deleteSource(id, ownerId);
  } catch (e) {
    return {
      error: friendly(
        e,
        "O'chirib bo'lmadi: bu manbada masala yoki testlar bor. Avval ularni boshqa manbaga ko'chiring."
      ),
    };
  }
  revalidatePath("/admin/sources");
  revalidatePath("/admin");
  return { success: true };
}

function friendly(e: unknown, fallback: string): string {
  // Rule violations carry a teacher-facing message; every other DB
  // error funnels to the fallback.
  if (e instanceof TaxonomyRuleError) return e.message;
  if (isSlugConflict(e)) return "Bu slug boshqa manbada band";
  return fallback;
}
