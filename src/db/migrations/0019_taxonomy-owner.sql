-- Phase 1.2: every teacher owns their own taxonomy.
--
-- topics / methods / sources / age_categories get `owner_id` (→ users).
-- `problems.created_by` is already NOT NULL and serves as the problem's
-- owner, so problems need no change. Problem codes (P…) stay globally
-- unique; taxonomy codes become unique per owner, so every teacher's
-- numbering starts at T000001 / S000001 / …
--
-- Backfill: all existing taxonomy belongs to the account that owns the
-- existing problems (production has exactly one account). If problems
-- were ever owned by more than one account we couldn't split the shared
-- taxonomy correctly, so the migration refuses instead of guessing.

DO $$
BEGIN
  IF (SELECT count(DISTINCT "created_by") FROM "problems") > 1 THEN
    RAISE EXCEPTION 'problems are owned by more than one user; assign taxonomy owners manually before running 0019';
  END IF;
END $$;

-- 1. Nullable columns first so existing rows survive the ADD.
ALTER TABLE "topics" ADD COLUMN "owner_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT;
ALTER TABLE "methods" ADD COLUMN "owner_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT;
ALTER TABLE "sources" ADD COLUMN "owner_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT;
ALTER TABLE "age_categories" ADD COLUMN "owner_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT;

-- 2. Backfill: the problems' owner, else the oldest account.
CREATE TEMP TABLE "_phase1_owner" AS
SELECT COALESCE(
  (SELECT "created_by" FROM "problems" LIMIT 1),
  (SELECT "id" FROM "users" ORDER BY "created_at", "id" LIMIT 1)
) AS "id";

UPDATE "topics" SET "owner_id" = (SELECT "id" FROM "_phase1_owner");
UPDATE "methods" SET "owner_id" = (SELECT "id" FROM "_phase1_owner");
UPDATE "sources" SET "owner_id" = (SELECT "id" FROM "_phase1_owner");
UPDATE "age_categories" SET "owner_id" = (SELECT "id" FROM "_phase1_owner");

DROP TABLE "_phase1_owner";

-- A fresh database has no users but does have the age ladder inserted
-- by 0008. Those rows have no possible owner and nothing references
-- them (no users → no problems); the seed recreates them per teacher.
DELETE FROM "topics" WHERE "owner_id" IS NULL;
DELETE FROM "methods" WHERE "owner_id" IS NULL;
DELETE FROM "sources" WHERE "owner_id" IS NULL;
DELETE FROM "age_categories" WHERE "owner_id" IS NULL;

ALTER TABLE "topics" ALTER COLUMN "owner_id" SET NOT NULL;
ALTER TABLE "methods" ALTER COLUMN "owner_id" SET NOT NULL;
ALTER TABLE "sources" ALTER COLUMN "owner_id" SET NOT NULL;
ALTER TABLE "age_categories" ALTER COLUMN "owner_id" SET NOT NULL;

-- 3. unique(code) → unique(owner_id, code). The composite is added
--    first: it can't fail while the global one still holds, and codes
--    are never unprotected in between. The old constraint name depends
--    on how the table was created, hence both spellings.
ALTER TABLE "topics" ADD CONSTRAINT "topics_owner_code_unique" UNIQUE ("owner_id", "code");
ALTER TABLE "topics" DROP CONSTRAINT IF EXISTS "topics_code_unique";
ALTER TABLE "topics" DROP CONSTRAINT IF EXISTS "topics_code_key";

ALTER TABLE "methods" ADD CONSTRAINT "methods_owner_code_unique" UNIQUE ("owner_id", "code");
ALTER TABLE "methods" DROP CONSTRAINT IF EXISTS "methods_code_unique";
ALTER TABLE "methods" DROP CONSTRAINT IF EXISTS "methods_code_key";

ALTER TABLE "sources" ADD CONSTRAINT "sources_owner_code_unique" UNIQUE ("owner_id", "code");
ALTER TABLE "sources" DROP CONSTRAINT IF EXISTS "sources_code_unique";
ALTER TABLE "sources" DROP CONSTRAINT IF EXISTS "sources_code_key";

ALTER TABLE "age_categories" ADD CONSTRAINT "age_categories_owner_code_unique" UNIQUE ("owner_id", "code");
ALTER TABLE "age_categories" DROP CONSTRAINT IF EXISTS "age_categories_code_unique";
ALTER TABLE "age_categories" DROP CONSTRAINT IF EXISTS "age_categories_code_key";

-- Owner-scoped problem listing (dashboard, list page) filters on this.
CREATE INDEX "problems_created_by_idx" ON "problems" ("created_by");
