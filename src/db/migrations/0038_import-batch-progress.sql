-- Chunked problem import: a run is written in small requests, so the batch
-- row records its progress. Additive only — existing rows are not touched
-- beyond the column defaults ('done': every earlier run finished in one
-- request; it was either recorded complete or discarded).
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'done';
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "total_count" integer;
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "processed_count" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "next_row" text;
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "last_error" text;
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "storage_key" text;
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "upload_prefix" text;
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "bundle_sha" text;
--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_status_check" CHECK ("status" IN ('running', 'done', 'partial'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
