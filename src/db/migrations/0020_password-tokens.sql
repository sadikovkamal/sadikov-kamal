-- Phase 1.3: one-time links for setting / resetting a password.
--
-- The admin creates a teacher (or presses "Parolni tiklash") and gets a
-- 48-hour link /set-password?token=…; only the SHA-256 of the token is
-- stored, like session ids. Used tokens are kept (used_at) as an audit
-- trail; they cascade away with the user.

CREATE TABLE "password_tokens" (
  "token_hash" text PRIMARY KEY NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "purpose" text NOT NULL CHECK ("purpose" IN ('set', 'reset')),
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "password_tokens_user_id_idx" ON "password_tokens" ("user_id");
