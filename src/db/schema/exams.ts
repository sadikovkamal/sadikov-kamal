import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { problems } from "./problems";
import { students } from "./students";
import { testOptions, testQuestions } from "./tests";
import { users } from "./users";

/**
 * Timed tests put together from the test bank, taken in the Mini App.
 * `olympiad` has a start and an end; `test` may stay open for good.
 * Migration: 0041_exams-public-bank.sql (CHECKs live there).
 */
export const exams = pgTable(
  "exams",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    kind: text("kind", { enum: ["olympiad", "test"] }).notNull(),
    title: text("title").notNull(),
    descriptionMd: text("description_md"),
    status: text("status", { enum: ["draft", "published", "archived"] }).notNull().default("draft"),
    /** `link`: not listed anywhere, opens only by its link. */
    audience: text("audience", { enum: ["public", "link"] }).notNull().default("public"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** Minutes per attempt; null = until `endsAt` (or no limit). */
    durationMin: integer("duration_min"),
    /** null = any number. */
    maxAttempts: integer("max_attempts").default(1),
    shuffle: boolean("shuffle").notNull().default(true),
    /** Points taken off for each wrong answer. */
    wrongPenalty: doublePrecision("wrong_penalty").notNull().default(0),
    /** Pass mark in percent, optional. */
    passPercent: integer("pass_percent"),
    /** When the right answers are shown: after handing in / after the end / never. */
    review: text("review", { enum: ["submit", "end", "never"] }).notNull().default("end"),
    showRanking: boolean("show_ranking").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("exams_status_starts_idx").on(t.status, t.startsAt)]
);

export const examQuestions = pgTable(
  "exam_questions",
  {
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => testQuestions.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    points: doublePrecision("points").notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.examId, t.questionId] }),
    index("exam_questions_question_id_idx").on(t.questionId),
  ]
);

export const examAttempts = pgTable(
  "exam_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "restrict" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    attemptNo: integer("attempt_no").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    /** Fixed when the attempt starts; null = no limit. */
    deadlineAt: timestamp("deadline_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    score: doublePrecision("score"),
    maxScore: doublePrecision("max_score"),
    correct: integer("correct"),
    wrong: integer("wrong"),
    /** The "exam is over, your place is …" bot message was handled. */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("exam_attempts_no_idx").on(t.examId, t.studentId, t.attemptNo),
    uniqueIndex("exam_attempts_one_running_idx")
      .on(t.examId, t.studentId)
      .where(sql`${t.submittedAt} IS NULL`),
    index("exam_attempts_student_idx").on(t.studentId),
    index("exam_attempts_deadline_idx").on(t.deadlineAt).where(sql`${t.submittedAt} IS NULL`),
  ]
);

export const examAnswers = pgTable(
  "exam_answers",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => testQuestions.id, { onDelete: "restrict" }),
    optionId: uuid("option_id").references(() => testOptions.id, { onDelete: "restrict" }),
    answerText: text("answer_text"),
    /** Set when the attempt is handed in. */
    isCorrect: boolean("is_correct"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.questionId] }),
    index("exam_answers_question_id_idx").on(t.questionId),
    index("exam_answers_option_id_idx").on(t.optionId).where(sql`${t.optionId} IS NOT NULL`),
  ]
);

/** "Remind me before it starts". */
export const examReminders = pgTable(
  "exam_reminders",
  {
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.examId, t.studentId] }),
    index("exam_reminders_student_id_idx").on(t.studentId),
  ]
);

/**
 * A student's work on a public problem outside courses. `verified`: the
 * typed answer matched before the answer was opened (counts in the
 * ranking); otherwise the student marked it solved.
 */
export const problemPractice = pgTable(
  "problem_practice",
  {
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    tries: integer("tries").notNull().default(0),
    verified: boolean("verified").notNull().default(false),
    solvedAt: timestamp("solved_at", { withTimezone: true }),
    revealedAt: timestamp("revealed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.studentId, t.problemId] }),
    index("problem_practice_problem_id_idx").on(t.problemId),
  ]
);

/** The one answer a student gave to a public test question. */
export const questionPractice = pgTable(
  "question_practice",
  {
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => testQuestions.id, { onDelete: "cascade" }),
    optionId: uuid("option_id").references(() => testOptions.id, { onDelete: "set null" }),
    answerText: text("answer_text"),
    isCorrect: boolean("is_correct").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.studentId, t.questionId] }),
    index("question_practice_question_id_idx").on(t.questionId),
    index("question_practice_option_id_idx").on(t.optionId).where(sql`${t.optionId} IS NOT NULL`),
  ]
);

export type Exam = typeof exams.$inferSelect;
