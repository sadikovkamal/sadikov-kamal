import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  bigint,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Always stored lowercase — login and create normalise before use. */
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    /**
     * The one account that owns and manages everything (a partial unique
     * index allows a single row). Others are former teacher accounts kept
     * for history: blocked, nothing belongs to them.
     */
    isAdmin: boolean("is_admin").notNull().default(false),
    /**
     * The admin's Telegram id: sale notifications go there. Fits in 52
     * bits, so a JS number is safe.
     */
    telegramId: bigint("telegram_id", { mode: "number" }).unique(),
    /** Set = blocked: treated as logged out and can't log in. */
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // Unused since 0039, still in the database: is_teacher, notify_digest,
  // last_digest_at (drop them in a later migration).
  (t) => [
    index("users_email_idx").on(t.email),
    uniqueIndex("users_single_admin_idx").on(sql`(true)`).where(sql`${t.isAdmin}`),
  ]
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(), // random 256-bit token, base64
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
  ]
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
