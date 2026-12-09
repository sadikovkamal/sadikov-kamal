-- Import v3 (docs/superpowers/plans/2026-12-09-import-v3.md), part 1.
-- Every column is nullable: existing rows and v2 files are unaffected.
--
-- external_id: the id a row has in an outside problem bank. Unique per
-- owner (problems and tests belong to one teacher), so re-importing the
-- same file updates instead of duplicating.
ALTER TABLE "problems" ADD COLUMN IF NOT EXISTS "external_id" text;
--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN IF NOT EXISTS "level" integer;
--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_external_id_check" CHECK ("external_id" IS NULL OR (length("external_id") BETWEEN 1 AND 64 AND "external_id" !~ '[[:cntrl:]]'));
--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_level_check" CHECK ("level" IS NULL OR ("level" >= 0 AND "level" <= 5));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "problems_owner_external_id_idx" ON "problems" ("created_by", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "problems_owner_level_idx" ON "problems" ("created_by", "level") WHERE "level" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD COLUMN IF NOT EXISTS "external_id" text;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD COLUMN IF NOT EXISTS "level" integer;
--> statement-breakpoint
ALTER TABLE "test_questions" ADD CONSTRAINT "test_questions_external_id_check" CHECK ("external_id" IS NULL OR (length("external_id") BETWEEN 1 AND 64 AND "external_id" !~ '[[:cntrl:]]'));
--> statement-breakpoint
ALTER TABLE "test_questions" ADD CONSTRAINT "test_questions_level_check" CHECK ("level" IS NULL OR ("level" >= 0 AND "level" <= 5));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "test_questions_owner_external_id_idx" ON "test_questions" ("owner_id", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint
-- slug: the teacher's own handle for a taxonomy row (e.g. N1.5, M3781).
-- Letters, digits, dot, dash, underscore; unique per owner and table,
-- case-insensitively.
ALTER TABLE "topics" ADD COLUMN IF NOT EXISTS "slug" text;
--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_slug_check" CHECK ("slug" IS NULL OR "slug" ~ '^[A-Za-z0-9._-]{1,64}$');
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "topics_owner_slug_idx" ON "topics" ("owner_id", lower("slug")) WHERE "slug" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN IF NOT EXISTS "slug" text;
--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_slug_check" CHECK ("slug" IS NULL OR "slug" ~ '^[A-Za-z0-9._-]{1,64}$');
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sources_owner_slug_idx" ON "sources" ("owner_id", lower("slug")) WHERE "slug" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "age_categories" ADD COLUMN IF NOT EXISTS "slug" text;
--> statement-breakpoint
ALTER TABLE "age_categories" ADD CONSTRAINT "age_categories_slug_check" CHECK ("slug" IS NULL OR "slug" ~ '^[A-Za-z0-9._-]{1,64}$');
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "age_categories_owner_slug_idx" ON "age_categories" ("owner_id", lower("slug")) WHERE "slug" IS NOT NULL;
