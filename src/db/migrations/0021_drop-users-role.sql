-- Phase 1 cleanup: users.role / user_role were superseded by
-- is_admin / is_teacher in 0018 and are no longer read or written.
-- Deploy ONLY after the Phase-1 code (0018–0020) is live: older code
-- still selects users.role and would fail once it is gone.
ALTER TABLE "users" DROP COLUMN IF EXISTS "role";--> statement-breakpoint
DROP TYPE IF EXISTS "user_role";
