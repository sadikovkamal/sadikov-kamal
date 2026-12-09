-- Import v3 (items 9–10): one row per import run, so a run can be listed,
-- its CSV report downloaded and the rows it created removed again.
-- 0004 dropped an older, unused import_batches table; this is a new one.
-- import_batch_id is set only on rows an import CREATED (updated rows keep
-- whatever they had) and is ON DELETE SET NULL: dropping a batch row
-- never touches content.
CREATE TABLE IF NOT EXISTS "import_batches" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "kind" text NOT NULL,
  "filename" text,
  "mode" text NOT NULL DEFAULT 'all',
  "created_count" integer NOT NULL DEFAULT 0,
  "updated_count" integer NOT NULL DEFAULT 0,
  "skipped_count" integer NOT NULL DEFAULT 0,
  "report" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "undone_at" timestamp with time zone,
  CONSTRAINT "import_batches_kind_check" CHECK ("kind" IN ('problems', 'tests', 'topics', 'sources', 'age_categories')),
  CONSTRAINT "import_batches_mode_check" CHECK ("mode" IN ('all', 'skip')),
  CONSTRAINT "import_batches_filename_len" CHECK ("filename" IS NULL OR char_length("filename") <= 255)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "import_batches_owner_created_idx" ON "import_batches" ("owner_id", "created_at" DESC);
--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN IF NOT EXISTS "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD COLUMN IF NOT EXISTS "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN IF NOT EXISTS "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN IF NOT EXISTS "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "age_categories" ADD COLUMN IF NOT EXISTS "import_batch_id" uuid REFERENCES "import_batches"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "problems_import_batch_id_idx" ON "problems" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "test_questions_import_batch_id_idx" ON "test_questions" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "topics_import_batch_id_idx" ON "topics" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sources_import_batch_id_idx" ON "sources" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "age_categories_import_batch_id_idx" ON "age_categories" ("import_batch_id") WHERE "import_batch_id" IS NOT NULL;
