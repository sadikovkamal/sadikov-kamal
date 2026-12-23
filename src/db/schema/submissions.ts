import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  index,
  primaryKey,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import { students } from "./students";
import { courseSteps } from "./courses";
import { testOptions } from "./tests";

/**
 * Student progress + submissions (roadmap Phase 6, graded in Phase 7).
 * Migration: 0026_submissions.sql (CHECKs tie `kind` to its columns).
 */
export const stepProgress = pgTable(
  "step_progress",
  {
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    stepId: uuid("step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "cascade" }),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    /** Roadmap §2 "bajarilgan": text/video on open, test answered, problem marked solved or graded. */
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.studentId, t.stepId] }),
    index("step_progress_step_id_idx").on(t.stepId),
  ]
);

export const SUBMISSION_STATUSES = ["submitted", "graded", "returned"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    stepId: uuid("step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "restrict" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    attemptNo: integer("attempt_no").notNull(),
    kind: text("kind", { enum: ["test", "problem"] }).notNull(),
    optionId: uuid("option_id").references(() => testOptions.id, { onDelete: "restrict" }),
    answerText: text("answer_text"),
    isCorrect: boolean("is_correct"),
    score: doublePrecision("score"),
    status: text("status", { enum: SUBMISSION_STATUSES }).notNull().default("submitted"),
    comment: text("comment"),
    gradedBy: uuid("graded_by").references(() => users.id, { onDelete: "set null" }),
    /** Since 0039 grades come from the student's mentor (a Telegram account). */
    gradedByMentorId: uuid("graded_by_mentor_id").references(() => students.id, {
      onDelete: "set null",
    }),
    gradedAt: timestamp("graded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("submissions_attempt_idx").on(t.studentId, t.stepId, t.attemptNo),
    uniqueIndex("submissions_one_pending_idx")
      .on(t.studentId, t.stepId)
      .where(sql`${t.status} = 'submitted'`),
    index("submissions_step_status_idx").on(t.stepId, t.status, t.createdAt),
    index("submissions_option_id_idx").on(t.optionId).where(sql`${t.optionId} IS NOT NULL`),
    // Platform-wide "baholanmagan" counts and status/date scans (roadmap 9.1.3).
    index("submissions_status_created_idx").on(t.status, t.createdAt),
    index("submissions_graded_by_idx").on(t.gradedBy).where(sql`${t.gradedBy} IS NOT NULL`),
  ]
);

export const submissionImages = pgTable(
  "submission_images",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    /** Key in the PRIVATE submissions bucket. */
    storageKey: text("storage_key").notNull().unique(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [unique().on(t.submissionId, t.position)]
);

export type Submission = typeof submissions.$inferSelect;
