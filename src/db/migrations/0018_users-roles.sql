-- Phase 1.1: role flags on users.
--
-- One account can be admin AND teacher at once, so the single `role`
-- enum becomes two booleans. `telegram_id` is used from Phase 4 on
-- (bot + Mini App); `disabled_at` blocks a user without deleting data.
--
-- The `role` column stays for now so the previous deploy keeps working
-- during the rollout. It loses its NOT NULL + DEFAULT so rows created by
-- the new code (which no longer writes `role`) get NULL — the old
-- `requireAdmin()` treats NULL as "not an admin", so a rollback can't
-- turn a new teacher into an admin. A later migration drops it.

ALTER TABLE "users" ADD COLUMN "is_admin" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "is_teacher" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "telegram_id" bigint;
ALTER TABLE "users" ADD COLUMN "disabled_at" timestamp with time zone;
ALTER TABLE "users" ADD CONSTRAINT "users_telegram_id_unique" UNIQUE ("telegram_id");

-- Every existing account was an admin; it also owns all existing
-- problems, so it becomes a teacher too.
UPDATE "users"
SET "is_admin" = ("role" IN ('super_admin', 'admin')),
    "is_teacher" = true;

ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" DROP NOT NULL;
