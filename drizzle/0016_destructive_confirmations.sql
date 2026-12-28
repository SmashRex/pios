CREATE TABLE IF NOT EXISTS "destructive_confirmations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "chat_id" bigint NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "action" text NOT NULL,
  "target_id" text NOT NULL,
  "target_label" text NOT NULL,
  "target_snapshot" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "destructive_confirmations_chat_expiry_idx"
  ON "destructive_confirmations" ("chat_id", "expires_at");
