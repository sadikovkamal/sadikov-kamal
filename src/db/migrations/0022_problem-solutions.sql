-- Phase 2.1: problem solutions (a problem may have several, ordered).
--
-- Solution bodies use the same markdown + `r2:` image refs as problem
-- bodies. Their images live under the problem's R2 prefix
-- (`problems/<problem_id>/…`); `solution_images` tracks which keys a
-- solution body references so they can be removed from R2 with it.
-- Both tables cascade away with the problem.

CREATE TABLE "problem_solutions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "problem_id" uuid NOT NULL REFERENCES "problems"("id") ON DELETE CASCADE,
  "body_md" text NOT NULL,
  "position" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "problem_solutions_problem_id_idx" ON "problem_solutions" ("problem_id", "position");
--> statement-breakpoint
CREATE TABLE "solution_images" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "solution_id" uuid NOT NULL REFERENCES "problem_solutions"("id") ON DELETE CASCADE,
  "storage_key" text NOT NULL,
  "alt_text" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "solution_images_solution_id_idx" ON "solution_images" ("solution_id");
