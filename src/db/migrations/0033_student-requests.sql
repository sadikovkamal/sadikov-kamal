-- Adding a student by Telegram ID now asks the student first.
CREATE TABLE IF NOT EXISTS "student_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "teacher_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "telegram_id" bigint NOT NULL,
  "full_name" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "student_requests_teacher_telegram_idx" ON "student_requests" ("teacher_id", "telegram_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_requests_telegram_id_idx" ON "student_requests" ("telegram_id");
