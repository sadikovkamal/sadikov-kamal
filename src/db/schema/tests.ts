import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import { topics, ageCategories, sources } from "./taxonomy";

/**
 * Test question (roadmap Phase 3). `closed` has 2–8 `test_options` with
 * exactly one correct; `open` has ≥ 1 `test_open_answers`. Counts are
 * validated in src/lib/tests/mutations.ts; "at most one correct option"
 * is also a partial unique index. Migration: 0023_test-questions.sql.
 */
export const testQuestions = pgTable(
  "test_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Global `T#######` code (7 digits — topic codes are 6). */
    code: text("code").notNull().unique(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    kind: text("kind", { enum: ["closed", "open"] }).notNull(),
    bodyMd: text("body_md").notNull(),
    explanationMd: text("explanation_md"),
    /** Outside-bank id, unique per owner (import v3, migration 0034). */
    externalId: text("external_id"),
    /** Optional difficulty level 0–5. */
    level: integer("level"),
    /** Import run that created this row (FK in migration 0035, ON DELETE SET NULL). */
    importBatchId: uuid("import_batch_id"),
    /** Optional source (leaf), like problems (migration 0036, ON DELETE RESTRICT). */
    sourceId: uuid("source_id").references(() => sources.id, { onDelete: "restrict" }),
    /** The question in its original language (`asl_matn`) and its tag (`asl_til`). */
    originalMd: text("original_md"),
    originalLang: text("original_lang"),
    /** Listed in the Mini App for everyone; off = only inside courses and exams. */
    isPublic: boolean("is_public").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("test_questions_public_idx").on(t.createdAt.desc(), t.id.desc()).where(sql`${t.isPublic}`),
    index("test_questions_owner_id_idx").on(t.ownerId),
    uniqueIndex("test_questions_owner_external_id_idx")
      .on(t.ownerId, t.externalId)
      .where(sql`${t.externalId} IS NOT NULL`),
    index("test_questions_body_fts_idx").using(
      "gin",
      sql`to_tsvector('simple', ${t.bodyMd})`
    ),
  ]
);

export const testOptions = pgTable(
  "test_options",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => testQuestions.id, { onDelete: "cascade" }),
    bodyMd: text("body_md").notNull(),
    isCorrect: boolean("is_correct").notNull().default(false),
    position: integer("position").notNull(),
  },
  (t) => [
    index("test_options_question_id_idx").on(t.questionId),
    uniqueIndex("test_options_one_correct_idx")
      .on(t.questionId)
      .where(sql`${t.isCorrect}`),
  ]
);

export const testOpenAnswers = pgTable(
  "test_open_answers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => testQuestions.id, { onDelete: "cascade" }),
    answerText: text("answer_text").notNull(),
    matchMode: text("match_mode", { enum: ["text", "number"] })
      .notNull()
      .default("text"),
    /** Absolute tolerance for number mode; null = exact. */
    tolerance: doublePrecision("tolerance"),
    position: integer("position").notNull(),
  },
  (t) => [index("test_open_answers_question_id_idx").on(t.questionId)]
);

export const testQuestionTopics = pgTable(
  "test_question_topics",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => testQuestions.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.topicId] }),
    index("test_question_topics_topic_id_idx").on(t.topicId),
  ]
);

export const testQuestionAgeCategories = pgTable(
  "test_question_age_categories",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => testQuestions.id, { onDelete: "cascade" }),
    ageCategoryId: uuid("age_category_id")
      .notNull()
      .references(() => ageCategories.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.ageCategoryId] }),
    index("test_question_age_categories_age_category_id_idx").on(
      t.ageCategoryId
    ),
  ]
);

export type TestQuestion = typeof testQuestions.$inferSelect;
export type TestOption = typeof testOptions.$inferSelect;
export type TestOpenAnswer = typeof testOpenAnswers.$inferSelect;
