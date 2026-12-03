import { pgTable, text, timestamp, index, uuid, integer, primaryKey } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * Per-identifier (IP or email) login attempt log used for rate limiting.
 *
 * Each failed/attempted login appends a row; the rate-limit check counts
 * rows for an identifier within a sliding window. A daily cron clears
 * rows older than 24h so the table stays tiny.
 */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: text("id").primaryKey(), // 16 hex bytes from crypto.randomBytes
    identifier: text("identifier").notNull(), // "ip:1.2.3.4" or "email:foo@bar"
    attemptedAt: timestamp("attempted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("login_attempts_identifier_idx").on(t.identifier),
    index("login_attempts_time_idx").on(t.attemptedAt),
  ]
);

export type LoginAttempt = typeof loginAttempts.$inferSelect;
export type NewLoginAttempt = typeof loginAttempts.$inferInsert;

/**
 * One-time "set your password" links (new teacher, or admin-triggered
 * reset). Only the SHA-256 of the token is stored; see
 * `src/lib/teachers/password-tokens.ts`.
 */
export const passwordTokens = pgTable(
  "password_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose", { enum: ["set", "reset"] }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("password_tokens_user_id_idx").on(t.userId)]
);

export type PasswordToken = typeof passwordTokens.$inferSelect;

/**
 * Fixed-window request counters (roadmap 9.1.1): one row per key and
 * window, bumped with an upsert. Keys are namespaced, e.g.
 * `tg:<accountId>` or `submit:<studentId>`. The daily cleanup cron drops
 * windows older than a day.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] }), index("rate_limits_window_idx").on(t.windowStart)]
);
