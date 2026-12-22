import {
  pgTable,
  uuid,
  text,
  timestamp,
  bigint,
  integer,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import { courses } from "./courses";

/** A Telegram-only account (Mini App): student, mentor or both. One row per Telegram user. */
export const students = pgTable("students", {
  id: uuid("id").defaultRandom().primaryKey(),
  telegramId: bigint("telegram_id", { mode: "number" }).notNull().unique(),
  /** Telegram profile; null until the student opens the Mini App. */
  firstName: text("first_name"),
  lastName: text("last_name"),
  tgUsername: text("tg_username"),
  /** Set once the bot may message them (/start or Mini App write access). */
  botStartedAt: timestamp("bot_started_at", { withTimezone: true }),
  /** Last delivery got 403 "blocked by the user"; cleared by /start. */
  botBlockedAt: timestamp("bot_blocked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Teacher's group. `fullName` is what the teacher calls the student.
 * Removal sets `removedAt` (history stays linked); re-adding clears it.
 */
export const teacherStudents = pgTable(
  "teacher_students",
  {
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.teacherId, t.studentId] }),
    index("teacher_students_student_id_idx").on(t.studentId),
  ]
);

/** `https://t.me/<bot>?startapp=<token>` links that join a teacher's group. */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    token: text("token").notNull().unique(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Course invite: redeeming also enrolls the student in this course. */
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    maxUses: integer("max_uses").notNull(),
    useCount: integer("use_count").notNull().default(0),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("invites_teacher_id_idx").on(t.teacherId),
    index("invites_course_id_idx").on(t.courseId).where(sql`${t.courseId} IS NOT NULL`),
  ]
);

export type Student = typeof students.$inferSelect;
export type Invite = typeof invites.$inferSelect;

/**
 * A teacher asked to add a Telegram account to their group by ID. Nothing
 * is linked (and the teacher sees nothing of the account) until the
 * student accepts in the Mini App; declining or cancelling deletes it.
 */
export const studentRequests = pgTable(
  "student_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    telegramId: bigint("telegram_id", { mode: "number" }).notNull(),
    /** The name the teacher typed; becomes teacher_students.full_name. */
    fullName: text("full_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("student_requests_teacher_telegram_idx").on(t.teacherId, t.telegramId),
    index("student_requests_telegram_id_idx").on(t.telegramId),
  ]
);
