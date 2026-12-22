-- Course ZIP import: "katta kurs" above the course, stable external ids on
-- every tree level (upsert keys), chapter outcome / optional flag, and the
-- import run that created a program, course or chapter (undo).
-- Additive only: existing rows keep their data, every new column is
-- nullable or has a default.

CREATE TABLE IF NOT EXISTS "course_programs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "external_id" text,
  "title" text NOT NULL,
  "grade" text,
  "requires" text,
  "outcome" text,
  "position" integer NOT NULL DEFAULT 0,
  "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "course_programs_external_id_len" CHECK ("external_id" IS NULL OR char_length("external_id") BETWEEN 1 AND 64)
);
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "program_id" uuid REFERENCES "course_programs"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "external_id" text;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "position" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "outcome" text;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "requires" text[] NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "course_chapters" ADD COLUMN IF NOT EXISTS "external_id" text;
--> statement-breakpoint
ALTER TABLE "course_chapters" ADD COLUMN IF NOT EXISTS "outcome" text;
--> statement-breakpoint
ALTER TABLE "course_chapters" ADD COLUMN IF NOT EXISTS "optional" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "course_chapters" ADD COLUMN IF NOT EXISTS "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "course_stages" ADD COLUMN IF NOT EXISTS "external_id" text;
--> statement-breakpoint
ALTER TABLE "course_points" ADD COLUMN IF NOT EXISTS "external_id" text;
--> statement-breakpoint
ALTER TABLE "course_steps" ADD COLUMN IF NOT EXISTS "external_id" text;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "courses" ADD CONSTRAINT "courses_external_id_len" CHECK ("external_id" IS NULL OR char_length("external_id") BETWEEN 1 AND 64);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "course_chapters" ADD CONSTRAINT "course_chapters_external_id_len" CHECK ("external_id" IS NULL OR char_length("external_id") BETWEEN 1 AND 64);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "course_stages" ADD CONSTRAINT "course_stages_external_id_len" CHECK ("external_id" IS NULL OR char_length("external_id") BETWEEN 1 AND 64);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "course_points" ADD CONSTRAINT "course_points_external_id_len" CHECK ("external_id" IS NULL OR char_length("external_id") BETWEEN 1 AND 64);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "course_steps" ADD CONSTRAINT "course_steps_external_id_len" CHECK ("external_id" IS NULL OR char_length("external_id") BETWEEN 1 AND 64);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "course_programs_owner_external_id_idx" ON "course_programs" ("owner_id", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "courses_owner_external_id_idx" ON "courses" ("owner_id", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "course_chapters_course_external_id_idx" ON "course_chapters" ("course_id", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "course_stages_chapter_external_id_idx" ON "course_stages" ("chapter_id", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "course_points_stage_external_id_idx" ON "course_points" ("stage_id", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "course_steps_external_id_idx" ON "course_steps" ("external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "courses_program_id_idx" ON "courses" ("program_id", "position") WHERE "program_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_programs_import_batch_id_idx" ON "course_programs" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "courses_import_batch_id_idx" ON "courses" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_chapters_import_batch_id_idx" ON "course_chapters" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "import_batches" DROP CONSTRAINT IF EXISTS "import_batches_kind_check";
--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_kind_check" CHECK ("kind" IN ('problems', 'tests', 'topics', 'sources', 'age_categories', 'courses'));
