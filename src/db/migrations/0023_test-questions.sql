-- Phase 3.1: test questions bank (closed = options, open = typed answer).
--
-- Owned per teacher like problems; codes (T#######, 7 digits) are global
-- like problem codes. Taxonomy links mirror problem_topics /
-- problem_age_categories: CASCADE on the question side, RESTRICT on the
-- taxonomy side. Option / answer counts (2–8 options, ≥ 1 answer) are
-- validated in src/lib/tests/mutations.ts; the database guarantees at
-- most one correct option per question.

CREATE TABLE "test_questions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "code" text NOT NULL UNIQUE,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "kind" text NOT NULL CHECK ("kind" IN ('closed', 'open')),
  "body_md" text NOT NULL,
  "explanation_md" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "test_questions_owner_id_idx" ON "test_questions" ("owner_id");
CREATE INDEX "test_questions_body_fts_idx" ON "test_questions" USING gin (to_tsvector('simple', "body_md"));

CREATE TABLE "test_options" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "question_id" uuid NOT NULL REFERENCES "test_questions"("id") ON DELETE CASCADE,
  "body_md" text NOT NULL,
  "is_correct" boolean DEFAULT false NOT NULL,
  "position" integer NOT NULL
);
CREATE INDEX "test_options_question_id_idx" ON "test_options" ("question_id");
-- At most one correct option per question.
CREATE UNIQUE INDEX "test_options_one_correct_idx" ON "test_options" ("question_id") WHERE "is_correct";

CREATE TABLE "test_open_answers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "question_id" uuid NOT NULL REFERENCES "test_questions"("id") ON DELETE CASCADE,
  "answer_text" text NOT NULL,
  "match_mode" text DEFAULT 'text' NOT NULL CHECK ("match_mode" IN ('text', 'number')),
  -- Absolute tolerance, number mode only; NULL = exact.
  "tolerance" double precision CHECK ("tolerance" IS NULL OR ("match_mode" = 'number' AND "tolerance" >= 0)),
  "position" integer NOT NULL
);
CREATE INDEX "test_open_answers_question_id_idx" ON "test_open_answers" ("question_id");

CREATE TABLE "test_question_topics" (
  "question_id" uuid NOT NULL REFERENCES "test_questions"("id") ON DELETE CASCADE,
  "topic_id" uuid NOT NULL REFERENCES "topics"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("question_id", "topic_id")
);
CREATE INDEX "test_question_topics_topic_id_idx" ON "test_question_topics" ("topic_id");

CREATE TABLE "test_question_age_categories" (
  "question_id" uuid NOT NULL REFERENCES "test_questions"("id") ON DELETE CASCADE,
  "age_category_id" uuid NOT NULL REFERENCES "age_categories"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("question_id", "age_category_id")
);
CREATE INDEX "test_question_age_categories_age_category_id_idx" ON "test_question_age_categories" ("age_category_id");
