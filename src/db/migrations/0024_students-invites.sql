-- Phase 4.3: students (Telegram-only accounts), teacher ↔ student links
-- and invite links.
--
-- A student is one Telegram account; each teacher keeps their own display
-- name for them in teacher_students. Removing a student from a group sets
-- removed_at instead of deleting the row, so later history (submissions,
-- Phase 6) still has its link. invites.course_id gets its FK in Phase 5.1.1
-- when `courses` exists.

CREATE TABLE "students" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "telegram_id" bigint NOT NULL,
  -- Telegram profile, refreshed when the student opens the Mini App.
  "first_name" text,
  "last_name" text,
  "tg_username" text,
  -- First /start or Mini App open with write access: the bot can message them.
  "bot_started_at" timestamp with time zone,
  -- Last sendMessage answered 403 "bot was blocked by the user".
  "bot_blocked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "students_telegram_id_unique" UNIQUE ("telegram_id")
);
--> statement-breakpoint
CREATE TABLE "teacher_students" (
  "teacher_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "full_name" text NOT NULL,
  "removed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("teacher_id", "student_id")
);
--> statement-breakpoint
CREATE INDEX "teacher_students_student_id_idx" ON "teacher_students" ("student_id");
--> statement-breakpoint
CREATE TABLE "invites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  -- 128 random bits, kept raw so the teacher can copy the link again.
  "token" text NOT NULL,
  "teacher_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "course_id" uuid,
  "expires_at" timestamp with time zone NOT NULL,
  "max_uses" integer NOT NULL CHECK ("max_uses" > 0),
  "use_count" integer DEFAULT 0 NOT NULL,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "invites_token_unique" UNIQUE ("token")
);
--> statement-breakpoint
CREATE INDEX "invites_teacher_id_idx" ON "invites" ("teacher_id");
