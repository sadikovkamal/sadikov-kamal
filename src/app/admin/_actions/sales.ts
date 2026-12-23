"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { fromDueInput } from "@/lib/courses/due";
import { cancelOrder, confirmOrder, refundOrder } from "@/lib/sales/orders";
import { createPromo, setPromoDisabled } from "@/lib/sales/promo";
import { SaleError } from "@/lib/sales/shop";

export type SalesResult = { error: string } | { success: true; code?: string };

const id = z.string().uuid();

async function sale(path: string, fn: (adminId: string) => Promise<string | void>): Promise<SalesResult> {
  const adminId = await requireWriteOwner();
  try {
    const code = await fn(adminId);
    revalidatePath(path);
    return { success: true, ...(code ? { code } : {}) };
  } catch (e) {
    if (e instanceof SaleError) return { error: e.message };
    console.error("[sales]", e);
    return { error: "Amal bajarilmadi. Qayta urinib ko'ring." };
  }
}

export async function orderAction(raw: unknown): Promise<SalesResult> {
  const p = z.object({ id, action: z.enum(["confirm", "cancel", "refund"]) }).safeParse(raw);
  if (!p.success) return { error: "Noto'g'ri so'rov" };
  const run = { confirm: confirmOrder, cancel: cancelOrder, refund: refundOrder }[p.data.action];
  return sale("/admin/orders", (adminId) => run(adminId, p.data.id));
}

const promoSchema = z.object({
  code: z.string().max(40),
  courseId: z.union([z.literal("").transform(() => null), id]),
  percentOff: z.coerce
    .number({ error: "Chegirma: raqam kiriting" })
    .int("Chegirma: butun son kiriting")
    .min(1, "Chegirma 1 dan 100 gacha")
    .max(100, "Chegirma 1 dan 100 gacha"),
  maxUses: z.union([
    z.literal("").transform(() => null),
    z.coerce.number().int().min(1, "Kamida 1 marta").max(1_000_000, "Juda katta son"),
  ]),
  expiresAt: z.string().max(30),
  note: z.string().max(200),
});

export async function createPromoAction(raw: unknown): Promise<SalesResult> {
  const p = promoSchema.safeParse(raw);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Noto'g'ri ma'lumot" };
  const expiresAt = fromDueInput(p.data.expiresAt);
  if (expiresAt === undefined || (expiresAt && expiresAt <= new Date())) {
    return { error: "Muddat kelajakda bo'lsin" };
  }
  return sale("/admin/promo-codes", (adminId) => createPromo(adminId, { ...p.data, expiresAt }));
}

export async function togglePromoAction(raw: unknown): Promise<SalesResult> {
  const p = z.object({ id, disabled: z.boolean() }).safeParse(raw);
  if (!p.success) return { error: "Noto'g'ri so'rov" };
  return sale("/admin/promo-codes", (adminId) => setPromoDisabled(adminId, p.data.id, p.data.disabled));
}
