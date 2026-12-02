-- Phase 6: student progress and submissions (Mini App), graded in Phase 7.
--
-- step_progress: one row per student × step, written when the step is
-- opened; completed_at follows the roadmap's "bajarilgan" rule (text /
-- video: on open, test: answered, problem: submitted). Sequential unlock
-- and progress % read only this table.
--
-- submissions: every attempt is a row (attempt_no 1..n per student ×
-- step). Tests are auto-graded on insert (status 'graded'); problems wait
-- as 'submitted' until the teacher grades or returns them. A 'returned'
-- attempt doesn't count against max_attempts. Steps with submissions are
-- hidden, never deleted (FK RESTRICT behind the app check).
--
-- submission_images: photos of a problem solution in the PRIVATE
-- submissions bucket (R2 binding SUBMISSIONS), never a public URL.

CREATE TABLE "step_progress" (
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "step_id" uuid NOT NULL REFERENCES "course_steps"("id") ON DELETE CASCADE,
  "opened_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  PRIMARY KEY ("student_id", "step_id")
);
--> statement-breakpoint
CREATE INDEX "step_progress_step_id_idx" ON "step_progress" ("step_id");
--> statement-breakpoint
CREATE TABLE "submissions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "step_id" uuid NOT NULL REFERENCES "course_steps"("id") ON DELETE RESTRICT,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "attempt_no" integer NOT NULL CHECK ("attempt_no" > 0),
  "kind" text NOT NULL CHECK ("kind" IN ('test', 'problem')),
  -- Closed test: the chosen option (RESTRICT: the bank keeps answered options).
  "option_id" uuid REFERENCES "test_options"("id") ON DELETE RESTRICT,
  -- Open test: the typed answer.
  "answer_text" text,
  -- Tests only: checkAnswer's verdict.
  "is_correct" boolean,
  "score" double precision CHECK ("score" IS NULL OR "score" >= 0),
  "status" text DEFAULT 'submitted' NOT NULL
    CHECK ("status" IN ('submitted', 'graded', 'returned')),
  "comment" text,
  "graded_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "graded_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "submissions_kind_columns_check" CHECK (
    ("kind" = 'test' AND "is_correct" IS NOT NULL
      AND ("option_id" IS NOT NULL OR "answer_text" IS NOT NULL))
    OR ("kind" = 'problem' AND "option_id" IS NULL AND "answer_text" IS NULL
      AND "is_correct" IS NULL)
  )
);
--> statement-breakpoint
-- Attempt numbering + "latest attempt per student per step" (ORDER BY attempt_no DESC).
CREATE UNIQUE INDEX "submissions_attempt_idx" ON "submissions" ("student_id", "step_id", "attempt_no");
--> statement-breakpoint
-- At most one problem solution waiting for the teacher per student × step.
CREATE UNIQUE INDEX "submissions_one_pending_idx" ON "submissions" ("student_id", "step_id")
  WHERE "status" = 'submitted';
--> statement-breakpoint
-- Grading queue (Phase 7) and "does this step have submissions".
CREATE INDEX "submissions_step_status_idx" ON "submissions" ("step_id", "status", "created_at");
--> statement-breakpoint
CREATE INDEX "submissions_option_id_idx" ON "submissions" ("option_id") WHERE "option_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE "submission_images" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "submission_id" uuid NOT NULL REFERENCES "submissions"("id") ON DELETE CASCADE,
  "storage_key" text NOT NULL UNIQUE,
  "content_type" text NOT NULL,
  "size_bytes" integer NOT NULL CHECK ("size_bytes" > 0),
  "position" integer NOT NULL,
  UNIQUE ("submission_id", "position")
);
