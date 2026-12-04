-- Due-reminder cron: upcoming deadlines of visible steps.
CREATE INDEX IF NOT EXISTS "course_steps_due_idx" ON "course_steps" ("due_at") WHERE "due_at" IS NOT NULL AND "hidden_at" IS NULL;
--> statement-breakpoint
-- Redundant: duplicates the index behind the problems_code_unique constraint.
DROP INDEX IF EXISTS "problems_code_idx";
