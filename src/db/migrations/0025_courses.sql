-- Phase 5: courses (Bob → Stage → Point → Step), enrollments, and the
-- invites.course_id FK promised in 0024.
--
-- Steps link bank problems/tests (no copy); ON DELETE RESTRICT keeps a
-- used problem/test from being deleted (the app checks first and shows a
-- friendly message). A step with submissions (Phase 6) is hidden via
-- hidden_at instead of deleted. Positions are plain integers renumbered
-- by the app inside one transaction (no unique index, so renumbering
-- never trips over itself).

CREATE TABLE "courses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "description_md" text DEFAULT '' NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL
    CHECK ("status" IN ('draft', 'published', 'archived')),
  "sequential_unlock" boolean DEFAULT false NOT NULL,
  "solution_visibility" text DEFAULT 'after_graded' NOT NULL
    CHECK ("solution_visibility" IN ('never', 'after_submit', 'after_graded', 'always')),
  -- null = unlimited attempts
  "max_attempts" integer CHECK ("max_attempts" IS NULL OR "max_attempts" > 0),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "courses_owner_id_idx" ON "courses" ("owner_id");
--> statement-breakpoint
CREATE TABLE "course_chapters" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "course_id" uuid NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "position" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "course_chapters_course_id_idx" ON "course_chapters" ("course_id", "position");
--> statement-breakpoint
CREATE TABLE "course_stages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "chapter_id" uuid NOT NULL REFERENCES "course_chapters"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "position" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "course_stages_chapter_id_idx" ON "course_stages" ("chapter_id", "position");
--> statement-breakpoint
CREATE TABLE "course_points" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "stage_id" uuid NOT NULL REFERENCES "course_stages"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "position" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "course_points_stage_id_idx" ON "course_points" ("stage_id", "position");
--> statement-breakpoint
CREATE TABLE "course_steps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "point_id" uuid NOT NULL REFERENCES "course_points"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "kind" text NOT NULL,
  "body_md" text,
  "problem_id" uuid REFERENCES "problems"("id") ON DELETE RESTRICT,
  "test_question_id" uuid REFERENCES "test_questions"("id") ON DELETE RESTRICT,
  "video_url" text,
  "max_points" integer CHECK ("max_points" IS NULL OR "max_points" >= 0),
  "due_at" timestamp with time zone,
  -- Set instead of deleting once the step has submissions (Phase 6).
  "hidden_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  -- Exactly the column of its kind is filled; only graded kinds have points.
  CONSTRAINT "course_steps_kind_check" CHECK (
    ("kind" = 'text' AND "body_md" IS NOT NULL AND "problem_id" IS NULL
      AND "test_question_id" IS NULL AND "video_url" IS NULL AND "max_points" IS NULL)
    OR ("kind" = 'problem' AND "problem_id" IS NOT NULL AND "body_md" IS NULL
      AND "test_question_id" IS NULL AND "video_url" IS NULL AND "max_points" IS NOT NULL)
    OR ("kind" = 'test' AND "test_question_id" IS NOT NULL AND "body_md" IS NULL
      AND "problem_id" IS NULL AND "video_url" IS NULL AND "max_points" IS NOT NULL)
    OR ("kind" = 'video' AND "video_url" IS NOT NULL AND "body_md" IS NULL
      AND "problem_id" IS NULL AND "test_question_id" IS NULL AND "max_points" IS NULL)
  )
);
--> statement-breakpoint
CREATE INDEX "course_steps_point_id_idx" ON "course_steps" ("point_id", "position");
--> statement-breakpoint
CREATE INDEX "course_steps_problem_id_idx" ON "course_steps" ("problem_id") WHERE "problem_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "course_steps_test_question_id_idx" ON "course_steps" ("test_question_id") WHERE "test_question_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE "course_enrollments" (
  "course_id" uuid NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "enrolled_at" timestamp with time zone DEFAULT now() NOT NULL,
  -- Removal keeps the row (history); re-enrolling clears it.
  "removed_at" timestamp with time zone,
  PRIMARY KEY ("course_id", "student_id")
);
--> statement-breakpoint
CREATE INDEX "course_enrollments_student_id_idx" ON "course_enrollments" ("student_id");
--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_course_id_courses_id_fk"
  FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE INDEX "invites_course_id_idx" ON "invites" ("course_id") WHERE "course_id" IS NOT NULL;
