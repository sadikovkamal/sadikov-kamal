-- Import v3 (items 5–8): a short answer kept apart from the worked
-- solutions, the original-language text with its language, and a source
-- for test questions. All nullable: existing rows are untouched.
ALTER TABLE "problems" ADD COLUMN IF NOT EXISTS "answer_md" text;
--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN IF NOT EXISTS "original_md" text;
--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN IF NOT EXISTS "original_lang" text;
--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_original_lang_check"
  CHECK ("original_lang" IS NULL OR "original_lang" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$');
--> statement-breakpoint
ALTER TABLE "test_questions" ADD COLUMN IF NOT EXISTS "source_id" uuid REFERENCES "sources"("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD COLUMN IF NOT EXISTS "original_md" text;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD COLUMN IF NOT EXISTS "original_lang" text;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD CONSTRAINT "test_questions_original_lang_check"
  CHECK ("original_lang" IS NULL OR "original_lang" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "test_questions_source_id_idx" ON "test_questions" ("source_id") WHERE "source_id" IS NOT NULL;
