import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { courses, promoCodes } from "@/db/schema";
import { audit } from "@/lib/audit";
import { PROMO_CODE } from "./links";
import { normalizePromo, SaleError } from "./shop";

/** Promo codes on the admin panel. */

export interface PromoInput {
  /** "" = generate one. */
  code: string;
  courseId: string | null;
  percentOff: number;
  maxUses: number | null;
  expiresAt: Date | null;
  note: string;
}

/** 8 characters without look-alikes (0/O, 1/I): ~40 bits. */
export function randomPromoCode(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => abc[b % 32]).join("");
}

export async function createPromo(adminId: string, input: PromoInput): Promise<string> {
  const code = input.code.trim() ? normalizePromo(input.code) : randomPromoCode();
  if (!PROMO_CODE.test(code)) {
    throw new SaleError(400, "Kod 4–24 ta lotin harfi yoki raqamdan iborat bo'lsin");
  }
  return db.transaction(async (tx) => {
    if (input.courseId) {
      const [own] = await tx
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, input.courseId), eq(courses.ownerId, adminId)));
      if (!own) throw new SaleError(404, "Kurs topilmadi");
    }
    const [row] = await tx
      .insert(promoCodes)
      .values({ ...input, code, note: input.note.trim() || null })
      .onConflictDoNothing({ target: promoCodes.code })
      .returning({ id: promoCodes.id });
    if (!row) throw new SaleError(409, "Bunday promokod allaqachon bor");
    await audit(tx, {
      actorId: adminId,
      action: "promo.create",
      targetType: "promo",
      targetId: row.id,
      details: { code, percentOff: input.percentOff, maxUses: input.maxUses },
    });
    return code;
  });
}

export async function setPromoDisabled(adminId: string, id: string, disabled: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(promoCodes)
      .set({ disabledAt: disabled ? new Date() : null })
      .where(eq(promoCodes.id, id))
      .returning({ code: promoCodes.code });
    if (!row) throw new SaleError(404, "Promokod topilmadi");
    await audit(tx, {
      actorId: adminId,
      action: disabled ? "promo.disable" : "promo.enable",
      targetType: "promo",
      targetId: id,
      details: { code: row.code },
    });
  });
}

/** Usable ones first, then newest. */
export async function listPromos() {
  return db
    .select({
      id: promoCodes.id,
      code: promoCodes.code,
      courseId: promoCodes.courseId,
      courseTitle: courses.title,
      percentOff: promoCodes.percentOff,
      maxUses: promoCodes.maxUses,
      useCount: promoCodes.useCount,
      expiresAt: promoCodes.expiresAt,
      disabledAt: promoCodes.disabledAt,
      note: promoCodes.note,
    })
    .from(promoCodes)
    .leftJoin(courses, eq(courses.id, promoCodes.courseId))
    .orderBy(sql`${promoCodes.disabledAt} IS NOT NULL`, desc(promoCodes.createdAt));
}
