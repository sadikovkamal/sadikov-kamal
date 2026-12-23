import { pgTable, uuid, text, integer, bigint, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { courses } from "./courses";
import { students } from "./students";

/** Migration 0039: course sales inside Telegram. */

/** `code` is stored upper-case; `courseId` null = works for every course on sale. */
export const promoCodes = pgTable(
  "promo_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull().unique(),
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "cascade" }),
    /** 1–100; 100 opens the course without a payment. */
    percentOff: integer("percent_off").notNull(),
    /** null = unlimited. */
    maxUses: integer("max_uses"),
    useCount: integer("use_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("promo_codes_course_id_idx").on(t.courseId).where(sql`${t.courseId} IS NOT NULL`)]
);

export const ORDER_STATUSES = ["pending", "paid", "cancelled", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** provider = Click/Payme through Telegram, stars = Telegram Stars, manual = card transfer. */
export const ORDER_METHODS = ["provider", "stars", "manual", "free"] as const;
export type OrderMethod = (typeof ORDER_METHODS)[number];
export type Currency = "UZS" | "XTR";

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Short human number shown to the student and the admin. */
    number: integer("number").generatedAlwaysAsIdentity().unique(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "restrict" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    status: text("status", { enum: ORDER_STATUSES }).notNull().default("pending"),
    method: text("method", { enum: ORDER_METHODS }).notNull(),
    currency: text("currency", { enum: ["UZS", "XTR"] }).notNull(),
    /** Price before the promo code, in whole so'm / Stars. */
    listAmount: integer("list_amount").notNull(),
    amount: integer("amount").notNull(),
    promoCodeId: uuid("promo_code_id").references(() => promoCodes.id, { onDelete: "set null" }),
    /** Telegram's payment id: unique, so a repeated webhook can't pay twice. */
    telegramChargeId: text("telegram_charge_id").unique(),
    providerChargeId: text("provider_charge_id"),
    /** Who actually paid (a parent may open the invoice link); Stars are refunded to them. */
    payerTelegramId: bigint("payer_telegram_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("orders_one_pending_idx")
      .on(t.studentId, t.courseId, t.method)
      .where(sql`${t.status} = 'pending'`),
    index("orders_status_created_idx").on(t.status, t.createdAt.desc()),
    index("orders_course_id_idx").on(t.courseId),
    index("orders_promo_code_id_idx").on(t.promoCodeId).where(sql`${t.promoCodeId} IS NOT NULL`),
  ]
);

/** Small admin-editable texts (see `src/lib/settings.ts`). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PromoCode = typeof promoCodes.$inferSelect;
export type Order = typeof orders.$inferSelect;
