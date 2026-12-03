-- Roadmap 9.1.1: fixed-window rate-limit counters for the Mini App API.
CREATE TABLE "rate_limits" (
  "key" text NOT NULL,
  "window_start" timestamp with time zone NOT NULL,
  "count" integer DEFAULT 1 NOT NULL,
  PRIMARY KEY ("key", "window_start")
);
--> statement-breakpoint
CREATE INDEX "rate_limits_window_idx" ON "rate_limits" ("window_start");
--> statement-breakpoint
-- Roadmap 9.1.3: status/date scans over all submissions. The other listed
-- indexes already exist (course_steps_point_id_idx, submissions_attempt_idx
-- covers (student_id, step_id), every owner_id / created_by column).
CREATE INDEX "submissions_status_created_idx" ON "submissions" ("status", "created_at");
