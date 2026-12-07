-- "Sizga kurs ochildi" goes out on the first publication only.
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "first_published_at" timestamp with time zone;
--> statement-breakpoint
-- Courses that were already published (or archived after being published)
-- have had their announcement moment; never announce them again.
UPDATE "courses" SET "first_published_at" = "updated_at" WHERE "status" <> 'draft' AND "first_published_at" IS NULL;
