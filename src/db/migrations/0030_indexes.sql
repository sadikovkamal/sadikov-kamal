-- Image-key lookups: foreign-key guard on every problem save, orphan cleanup.
CREATE INDEX IF NOT EXISTS "images_storage_key_idx" ON "images" ("storage_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "solution_images_storage_key_idx" ON "solution_images" ("storage_key");
--> statement-breakpoint
-- Problem list: owner filter + newest-first with a stable tie-breaker.
CREATE INDEX IF NOT EXISTS "problems_owner_created_idx" ON "problems" ("created_by", "created_at" DESC, "id" DESC);
--> statement-breakpoint
-- Referencing side of FKs that had no index (SET NULL / CASCADE on delete
-- would otherwise scan the whole table).
CREATE INDEX IF NOT EXISTS "submissions_graded_by_idx" ON "submissions" ("graded_by") WHERE "graded_by" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_log_actor_id_idx" ON "audit_log" ("actor_id") WHERE "actor_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "due_reminders_student_id_idx" ON "due_reminders" ("student_id");
