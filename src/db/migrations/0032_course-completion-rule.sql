-- What makes a test/problem step "done". Existing courses keep the old
-- behaviour (any attempt); new courses count only passed steps.
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "completion_rule" text DEFAULT 'attempt' NOT NULL
  CHECK ("completion_rule" IN ('attempt', 'passed'));
--> statement-breakpoint
ALTER TABLE "courses" ALTER COLUMN "completion_rule" SET DEFAULT 'passed';
