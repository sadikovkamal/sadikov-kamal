import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import { problems } from "./problems";
import { testQuestions } from "./tests";
import { students } from "./students";

/**
 * Course tree (roadmap Phase 5): course → chapter (Bob) → stage → point →
 * step. Migration: 0025_courses.sql (CHECK ties `kind` to its column).
 */
export const courses = pgTable(
  "courses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    descriptionMd: text("description_md").notNull().default(""),
    status: text("status", { enum: ["draft", "published", "archived"] })
      .notNull()
      .default("draft"),
    sequentialUnlock: boolean("sequential_unlock").notNull().default(false),
    /**
     * Tests only: when the student sees the correct answer. A problem's
     * answer and solutions are never shown to students, only to the mentor.
     */
    solutionVisibility: text("solution_visibility", {
      enum: ["never", "after_submit", "after_graded", "always"],
    })
      .notNull()
      .default("never"),
    /**
     * When a test step counts as done (and unlocks the next one in
     * sequential mode): "attempt" = any answer; "passed" = a correct
     * answer (or no attempt left / deadline passed). A problem is done when
     * the student marks it solved or the mentor grades it.
     */
    completionRule: text("completion_rule", { enum: ["attempt", "passed"] })
      .notNull()
      .default("passed"),
    /** Price in whole so'm: null = not on sale, 0 = free for everyone. */
    priceUzs: integer("price_uzs"),
    /** Price in Telegram Stars; null = can't be paid with Stars. */
    priceStars: integer("price_stars"),
    /** Tests; null = unlimited. */
    maxAttempts: integer("max_attempts"),
    /** Set once, on the first draft → published; gates the "kurs ochildi" notice. */
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("courses_owner_id_idx").on(t.ownerId)]
);

export const courseChapters = pgTable(
  "course_chapters",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [index("course_chapters_course_id_idx").on(t.courseId, t.position)]
);

export const courseStages = pgTable(
  "course_stages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chapterId: uuid("chapter_id")
      .notNull()
      .references(() => courseChapters.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [index("course_stages_chapter_id_idx").on(t.chapterId, t.position)]
);

export const coursePoints = pgTable(
  "course_points",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => courseStages.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [index("course_points_stage_id_idx").on(t.stageId, t.position)]
);

export const STEP_KINDS = ["text", "problem", "test", "video"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const courseSteps = pgTable(
  "course_steps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pointId: uuid("point_id")
      .notNull()
      .references(() => coursePoints.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind", { enum: STEP_KINDS }).notNull(),
    bodyMd: text("body_md"),
    problemId: uuid("problem_id").references(() => problems.id, { onDelete: "restrict" }),
    testQuestionId: uuid("test_question_id").references(() => testQuestions.id, {
      onDelete: "restrict",
    }),
    videoUrl: text("video_url"),
    maxPoints: integer("max_points"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("course_steps_point_id_idx").on(t.pointId, t.position),
    index("course_steps_problem_id_idx")
      .on(t.problemId)
      .where(sql`${t.problemId} IS NOT NULL`),
    index("course_steps_test_question_id_idx")
      .on(t.testQuestionId)
      .where(sql`${t.testQuestionId} IS NOT NULL`),
    // Due-reminder cron scans upcoming deadlines of visible steps.
    index("course_steps_due_idx")
      .on(t.dueAt)
      .where(sql`${t.dueAt} IS NOT NULL AND ${t.hiddenAt} IS NULL`),
  ]
);

export const courseEnrollments = pgTable(
  "course_enrollments",
  {
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    /** The student's own teacher: a Telegram account that opened their link. */
    mentorId: uuid("mentor_id").references(() => students.id, { onDelete: "set null" }),
    /** Open "become my teacher" link; cleared once used. */
    mentorToken: text("mentor_token"),
    mentorTokenExpiresAt: timestamp("mentor_token_expires_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.courseId, t.studentId] }),
    uniqueIndex("course_enrollments_mentor_token_idx")
      .on(t.mentorToken)
      .where(sql`${t.mentorToken} IS NOT NULL`),
    index("course_enrollments_mentor_id_idx").on(t.mentorId).where(sql`${t.mentorId} IS NOT NULL`),
    index("course_enrollments_student_id_idx").on(t.studentId),
  ]
);

export type Course = typeof courses.$inferSelect;
export type CourseStep = typeof courseSteps.$inferSelect;
