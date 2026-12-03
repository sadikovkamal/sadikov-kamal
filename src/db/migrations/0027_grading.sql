-- Phase 7: grading, gradebook, notifications (+ the audit_log Phase 8 builds on).
--
-- audit_log: append-only record of who changed what. Phase 7 writes a
-- row for every grade / return of a submission; Phase 8 adds more events
-- and the admin viewer. actor_id is SET NULL so deleting a user keeps
-- the history.
--
-- users.notify_digest: the teacher gets one "yangi yechimlar" digest a
-- day (cron teacher-digest) instead of a message per submission;
-- last_digest_at is the digest's "since" mark.
--
-- due_reminders: "muddat ertaga tugaydi" sent once per student × step ×
-- due date (a moved deadline earns a new reminder). The cron inserts the
-- marker and only messages rows it actually inserted.

CREATE TABLE "audit_log" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "action" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" uuid,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" ("created_at");
--> statement-breakpoint
CREATE INDEX "audit_log_target_idx" ON "audit_log" ("target_type", "target_id");
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_digest" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_digest_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE "due_reminders" (
  "step_id" uuid NOT NULL REFERENCES "course_steps"("id") ON DELETE CASCADE,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "due_at" timestamp with time zone NOT NULL,
  "sent_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("step_id", "student_id", "due_at")
);
