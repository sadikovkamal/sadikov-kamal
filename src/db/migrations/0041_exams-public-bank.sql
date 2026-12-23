-- Timed tests / olympiads from the test bank, public vs private bank
-- items, and practice results in the Mini App.
-- Additive only: every existing problem and question stays private.

ALTER TABLE "problems" ADD COLUMN IF NOT EXISTS "is_public" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD COLUMN IF NOT EXISTS "is_public" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "problems_public_idx" ON "problems" ("created_at" DESC, "id" DESC) WHERE "is_public";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "test_questions_public_idx" ON "test_questions" ("created_at" DESC, "id" DESC) WHERE "is_public";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exams" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "description_md" text,
  "status" text NOT NULL DEFAULT 'draft',
  "audience" text NOT NULL DEFAULT 'public',
  "starts_at" timestamp with time zone,
  "ends_at" timestamp with time zone,
  "duration_min" integer,
  "max_attempts" integer DEFAULT 1,
  "shuffle" boolean NOT NULL DEFAULT true,
  "wrong_penalty" double precision NOT NULL DEFAULT 0,
  "pass_percent" integer,
  "review" text NOT NULL DEFAULT 'end',
  "show_ranking" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "exams_kind_check" CHECK ("kind" IN ('olympiad', 'test')),
  CONSTRAINT "exams_status_check" CHECK ("status" IN ('draft', 'published', 'archived')),
  CONSTRAINT "exams_audience_check" CHECK ("audience" IN ('public', 'link')),
  CONSTRAINT "exams_review_check" CHECK ("review" IN ('submit', 'end', 'never')),
  CONSTRAINT "exams_window_check" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at"),
  CONSTRAINT "exams_olympiad_window_check" CHECK ("kind" <> 'olympiad' OR "status" <> 'published' OR ("starts_at" IS NOT NULL AND "ends_at" IS NOT NULL)),
  CONSTRAINT "exams_numbers_check" CHECK (
    ("duration_min" IS NULL OR "duration_min" BETWEEN 1 AND 600)
    AND ("max_attempts" IS NULL OR "max_attempts" BETWEEN 1 AND 100)
    AND ("pass_percent" IS NULL OR "pass_percent" BETWEEN 1 AND 100)
    AND "wrong_penalty" >= 0
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exams_status_starts_idx" ON "exams" ("status", "starts_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exam_questions" (
  "exam_id" uuid NOT NULL REFERENCES "exams"("id") ON DELETE CASCADE,
  "question_id" uuid NOT NULL REFERENCES "test_questions"("id") ON DELETE RESTRICT,
  "position" integer NOT NULL,
  "points" double precision NOT NULL DEFAULT 1,
  CONSTRAINT "exam_questions_pk" PRIMARY KEY ("exam_id", "question_id"),
  CONSTRAINT "exam_questions_points_check" CHECK ("points" > 0 AND "points" <= 1000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exam_questions_question_id_idx" ON "exam_questions" ("question_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exam_attempts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "exam_id" uuid NOT NULL REFERENCES "exams"("id") ON DELETE RESTRICT,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "attempt_no" integer NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deadline_at" timestamp with time zone,
  "submitted_at" timestamp with time zone,
  "score" double precision,
  "max_score" double precision,
  "correct" integer,
  "wrong" integer,
  "notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "exam_attempts_no_idx" ON "exam_attempts" ("exam_id", "student_id", "attempt_no");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "exam_attempts_one_running_idx" ON "exam_attempts" ("exam_id", "student_id") WHERE "submitted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exam_attempts_student_idx" ON "exam_attempts" ("student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exam_attempts_deadline_idx" ON "exam_attempts" ("deadline_at") WHERE "submitted_at" IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exam_answers" (
  "attempt_id" uuid NOT NULL REFERENCES "exam_attempts"("id") ON DELETE CASCADE,
  "question_id" uuid NOT NULL REFERENCES "test_questions"("id") ON DELETE RESTRICT,
  "option_id" uuid REFERENCES "test_options"("id") ON DELETE RESTRICT,
  "answer_text" text,
  "is_correct" boolean,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "exam_answers_pk" PRIMARY KEY ("attempt_id", "question_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exam_answers_question_id_idx" ON "exam_answers" ("question_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exam_answers_option_id_idx" ON "exam_answers" ("option_id") WHERE "option_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exam_reminders" (
  "exam_id" uuid NOT NULL REFERENCES "exams"("id") ON DELETE CASCADE,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "sent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "exam_reminders_pk" PRIMARY KEY ("exam_id", "student_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exam_reminders_student_id_idx" ON "exam_reminders" ("student_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "problem_practice" (
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "problem_id" uuid NOT NULL REFERENCES "problems"("id") ON DELETE CASCADE,
  "tries" integer NOT NULL DEFAULT 0,
  "verified" boolean NOT NULL DEFAULT false,
  "solved_at" timestamp with time zone,
  "revealed_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "problem_practice_pk" PRIMARY KEY ("student_id", "problem_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "problem_practice_problem_id_idx" ON "problem_practice" ("problem_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "question_practice" (
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "question_id" uuid NOT NULL REFERENCES "test_questions"("id") ON DELETE CASCADE,
  "option_id" uuid REFERENCES "test_options"("id") ON DELETE SET NULL,
  "answer_text" text,
  "is_correct" boolean NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "question_practice_pk" PRIMARY KEY ("student_id", "question_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "question_practice_question_id_idx" ON "question_practice" ("question_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "question_practice_option_id_idx" ON "question_practice" ("option_id") WHERE "option_id" IS NOT NULL;
