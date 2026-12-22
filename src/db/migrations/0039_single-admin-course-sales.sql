-- One admin owns everything; courses are sold / given by promo code inside
-- Telegram; a student names their own teacher (mentor) by link.
--
-- Expand-only for the Worker that is still live while this runs: no column
-- or table is dropped (users.is_teacher / notify_digest / last_digest_at and
-- password_tokens are simply no longer used by the new code).

-- ---- new columns and tables ------------------------------------------------

ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "price_uzs" integer;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "price_stars" integer;
--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_price_uzs_check" CHECK ("price_uzs" IS NULL OR "price_uzs" >= 0);
--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_price_stars_check" CHECK ("price_stars" IS NULL OR "price_stars" > 0);
--> statement-breakpoint
-- Students only get the exercises: answers are for the teacher.
ALTER TABLE "courses" ALTER COLUMN "solution_visibility" SET DEFAULT 'never';
--> statement-breakpoint
UPDATE "courses" SET "solution_visibility" = 'never' WHERE "solution_visibility" <> 'never';
--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD COLUMN IF NOT EXISTS "mentor_id" uuid REFERENCES "students"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD COLUMN IF NOT EXISTS "mentor_token" text;
--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD COLUMN IF NOT EXISTS "mentor_token_expires_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "course_enrollments_not_own_mentor_check" CHECK ("mentor_id" <> "student_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "course_enrollments_mentor_token_idx" ON "course_enrollments" ("mentor_token") WHERE "mentor_token" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_enrollments_mentor_id_idx" ON "course_enrollments" ("mentor_id") WHERE "mentor_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "graded_by_mentor_id" uuid REFERENCES "students"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "submissions_graded_by_mentor_id_idx" ON "submissions" ("graded_by_mentor_id") WHERE "graded_by_mentor_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "promo_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" text NOT NULL UNIQUE,
  "course_id" uuid REFERENCES "courses"("id") ON DELETE CASCADE,
  "percent_off" integer NOT NULL,
  "max_uses" integer,
  "use_count" integer NOT NULL DEFAULT 0,
  "expires_at" timestamp with time zone,
  "disabled_at" timestamp with time zone,
  "note" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "promo_codes_code_check" CHECK ("code" ~ '^[A-Z0-9]{4,24}$'),
  CONSTRAINT "promo_codes_percent_check" CHECK ("percent_off" BETWEEN 1 AND 100),
  CONSTRAINT "promo_codes_max_uses_check" CHECK ("max_uses" IS NULL OR "max_uses" > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "promo_codes_course_id_idx" ON "promo_codes" ("course_id") WHERE "course_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "orders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "number" integer GENERATED ALWAYS AS IDENTITY UNIQUE,
  "course_id" uuid NOT NULL REFERENCES "courses"("id") ON DELETE RESTRICT,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE RESTRICT,
  "status" text NOT NULL DEFAULT 'pending',
  "method" text NOT NULL,
  "currency" text NOT NULL,
  "list_amount" integer NOT NULL,
  "amount" integer NOT NULL,
  "promo_code_id" uuid REFERENCES "promo_codes"("id") ON DELETE SET NULL,
  "telegram_charge_id" text UNIQUE,
  "provider_charge_id" text,
  "payer_telegram_id" bigint,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "paid_at" timestamp with time zone,
  "decided_at" timestamp with time zone,
  CONSTRAINT "orders_status_check" CHECK ("status" IN ('pending', 'paid', 'cancelled', 'refunded')),
  CONSTRAINT "orders_method_check" CHECK ("method" IN ('provider', 'stars', 'manual', 'free')),
  CONSTRAINT "orders_currency_check" CHECK ("currency" IN ('UZS', 'XTR')),
  CONSTRAINT "orders_amount_check" CHECK ("amount" >= 0 AND "list_amount" >= "amount")
);
--> statement-breakpoint
-- One open order per student × course × method: "Sotib olish" twice reuses it.
CREATE UNIQUE INDEX IF NOT EXISTS "orders_one_pending_idx" ON "orders" ("student_id", "course_id", "method") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_status_created_idx" ON "orders" ("status", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_course_id_idx" ON "orders" ("course_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_promo_code_id_idx" ON "orders" ("promo_code_id") WHERE "promo_code_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "app_settings" (
  "key" text PRIMARY KEY,
  "value" text NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

-- ---- existing teachers become their students' mentors -----------------------
-- Whoever owned a course checked its homework. They keep doing that from the
-- Mini App, as the mentor of the students enrolled in it.

INSERT INTO "students" ("telegram_id", "first_name")
SELECT DISTINCT u."telegram_id", left(u."full_name", 100)
FROM "users" u JOIN "courses" c ON c."owner_id" = u."id"
WHERE u."telegram_id" IS NOT NULL AND u."disabled_at" IS NULL
ON CONFLICT ("telegram_id") DO NOTHING;
--> statement-breakpoint
UPDATE "course_enrollments" e SET "mentor_id" = m."id"
FROM "courses" c, "users" u, "students" m
WHERE c."id" = e."course_id" AND u."id" = c."owner_id" AND u."disabled_at" IS NULL
  AND m."telegram_id" = u."telegram_id" AND m."id" <> e."student_id"
  AND e."mentor_id" IS NULL;
--> statement-breakpoint

-- ---- photo solutions are no longer sent ---------------------------------------
-- One that still waited for a grade counts as "Yechdim": the mentor checks it.

INSERT INTO "step_progress" ("student_id", "step_id", "opened_at", "completed_at")
SELECT DISTINCT "student_id", "step_id", now(), now() FROM "submissions"
WHERE "kind" = 'problem' AND "status" = 'submitted'
ON CONFLICT ("student_id", "step_id")
DO UPDATE SET "completed_at" = coalesce("step_progress"."completed_at", excluded."completed_at");
--> statement-breakpoint

-- ---- one admin owns everything ----------------------------------------------

DO $$
DECLARE
  admin_id uuid;
  moved_problems int;
  other_users int;
  t record;
  r record;
  next_no int;
  same_id uuid;
BEGIN
  -- The active admin with the most problems (oldest on a tie); without any
  -- admin, the same choice among all active accounts, then among all.
  SELECT u.id INTO admin_id FROM users u
  ORDER BY (u.is_admin AND u.disabled_at IS NULL) DESC, (u.disabled_at IS NULL) DESC,
    (SELECT count(*) FROM problems p WHERE p.created_by = u.id) DESC,
    u.created_at, u.id
  LIMIT 1;
  IF admin_id IS NULL THEN RETURN; END IF; -- fresh database

  -- A blocked teacher's published courses were closed to students: keep them closed.
  UPDATE courses c SET status = 'archived' FROM users u
  WHERE u.id = c.owner_id AND c.owner_id <> admin_id
    AND u.disabled_at IS NOT NULL AND c.status = 'published';

  -- Codes are numbered per owner, so moved rows continue after the admin's
  -- last one; a slug (import id) the admin already uses is cleared.
  FOR t IN SELECT * FROM (VALUES ('topics', 'T', true), ('methods', 'M', false), ('sources', 'S', true))
    AS v(tbl, prefix, has_slug)
  LOOP
    IF t.has_slug THEN
      EXECUTE format($q$
        UPDATE %1$I x SET slug = NULL FROM (
          SELECT id, lower(slug) AS s, row_number() OVER (PARTITION BY lower(slug) ORDER BY owner_id, code) AS n
          FROM %1$I WHERE owner_id <> $1 AND slug IS NOT NULL
        ) d
        WHERE d.id = x.id AND (d.n > 1 OR EXISTS (
          SELECT 1 FROM %1$I a WHERE a.owner_id = $1 AND lower(a.slug) = d.s))
      $q$, t.tbl) USING admin_id;
    END IF;
    EXECUTE format($q$
      WITH base AS (
        SELECT coalesce(max(substring(code FROM '[0-9]+')::int), 0) AS n FROM %1$I WHERE owner_id = $1
      ), moved AS (
        SELECT id, base.n + row_number() OVER (ORDER BY owner_id, code) AS no
        FROM %1$I, base WHERE owner_id <> $1
      )
      UPDATE %1$I x
      SET owner_id = $1, code = $2 || lpad(m.no::text, greatest(6, length(m.no::text)), '0')
      FROM moved m WHERE m.id = x.id
    $q$, t.tbl) USING admin_id, t.prefix;
  END LOOP;

  -- Every teacher had the same age ladder ("5-sinf", …): same name = same row.
  SELECT coalesce(max(substring(code FROM '[0-9]+')::int), 0) INTO next_no
  FROM age_categories WHERE owner_id = admin_id;
  FOR r IN SELECT id, name, slug FROM age_categories WHERE owner_id <> admin_id ORDER BY owner_id, code
  LOOP
    SELECT id INTO same_id FROM age_categories
    WHERE owner_id = admin_id AND lower(btrim(name)) = lower(btrim(r.name)) ORDER BY code LIMIT 1;
    IF same_id IS NOT NULL THEN
      INSERT INTO problem_age_categories (problem_id, age_category_id)
        SELECT problem_id, same_id FROM problem_age_categories WHERE age_category_id = r.id
        ON CONFLICT DO NOTHING;
      DELETE FROM problem_age_categories WHERE age_category_id = r.id;
      INSERT INTO test_question_age_categories (question_id, age_category_id)
        SELECT question_id, same_id FROM test_question_age_categories WHERE age_category_id = r.id
        ON CONFLICT DO NOTHING;
      DELETE FROM test_question_age_categories WHERE age_category_id = r.id;
      DELETE FROM age_categories WHERE id = r.id;
    ELSE
      next_no := next_no + 1;
      UPDATE age_categories SET
        owner_id = admin_id,
        code = 'A' || lpad(next_no::text, greatest(6, length(next_no::text)), '0'),
        slug = CASE WHEN EXISTS (
          SELECT 1 FROM age_categories a WHERE a.owner_id = admin_id AND lower(a.slug) = lower(r.slug)
        ) THEN NULL ELSE slug END
      WHERE id = r.id;
    END IF;
  END LOOP;

  UPDATE problems x SET external_id = NULL FROM (
    SELECT id, external_id AS e, row_number() OVER (PARTITION BY external_id ORDER BY created_by, code) AS n
    FROM problems WHERE created_by <> admin_id AND external_id IS NOT NULL
  ) d
  WHERE d.id = x.id AND (d.n > 1 OR EXISTS (
    SELECT 1 FROM problems a WHERE a.created_by = admin_id AND a.external_id = d.e));
  UPDATE problems SET created_by = admin_id WHERE created_by <> admin_id;
  GET DIAGNOSTICS moved_problems = ROW_COUNT;

  UPDATE test_questions x SET external_id = NULL FROM (
    SELECT id, external_id AS e, row_number() OVER (PARTITION BY external_id ORDER BY owner_id, code) AS n
    FROM test_questions WHERE owner_id <> admin_id AND external_id IS NOT NULL
  ) d
  WHERE d.id = x.id AND (d.n > 1 OR EXISTS (
    SELECT 1 FROM test_questions a WHERE a.owner_id = admin_id AND a.external_id = d.e));
  UPDATE test_questions SET owner_id = admin_id WHERE owner_id <> admin_id;

  UPDATE courses SET owner_id = admin_id WHERE owner_id <> admin_id;
  UPDATE import_batches SET owner_id = admin_id WHERE owner_id <> admin_id;

  -- Students: active links first, so an active name wins over a removed one.
  INSERT INTO teacher_students (teacher_id, student_id, full_name, removed_at, created_at)
    SELECT DISTINCT ON (student_id) admin_id, student_id, full_name, removed_at, created_at
    FROM teacher_students WHERE teacher_id <> admin_id
    ORDER BY student_id, (removed_at IS NULL) DESC, created_at
  ON CONFLICT (teacher_id, student_id) DO UPDATE SET removed_at = NULL
    WHERE teacher_students.removed_at IS NOT NULL AND excluded.removed_at IS NULL;
  DELETE FROM teacher_students WHERE teacher_id <> admin_id;
  -- Unanswered "join my group" requests named the old teacher: drop them.
  DELETE FROM student_requests WHERE teacher_id <> admin_id;
  -- A blocked teacher's invite links had stopped working: keep them dead.
  UPDATE invites i SET revoked_at = coalesce(i.revoked_at, now()) FROM users u
  WHERE u.id = i.teacher_id AND u.disabled_at IS NOT NULL AND i.teacher_id <> admin_id;
  UPDATE invites SET teacher_id = admin_id WHERE teacher_id <> admin_id;

  DELETE FROM sessions WHERE user_id <> admin_id;
  UPDATE users SET is_admin = false, disabled_at = coalesce(disabled_at, now()), updated_at = now()
  WHERE id <> admin_id;
  GET DIAGNOSTICS other_users = ROW_COUNT;
  UPDATE users SET is_admin = true, is_teacher = true, disabled_at = NULL WHERE id = admin_id;

  IF other_users > 0 THEN
    INSERT INTO audit_log (actor_id, action, target_type, target_id, details)
    VALUES (admin_id, 'platform.single_admin', 'user', admin_id,
      jsonb_build_object('disabledAccounts', other_users, 'movedProblems', moved_problems));
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_single_admin_idx" ON "users" ((true)) WHERE "is_admin";
