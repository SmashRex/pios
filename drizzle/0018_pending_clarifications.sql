CREATE TABLE IF NOT EXISTS "pending_clarifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "chat_id" bigint NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "original_intent" text NOT NULL,
  "original_message" text NOT NULL,
  "prompt_text" text NOT NULL,
  "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "replied_to_message_id" bigint,
  "ttl_seconds" integer NOT NULL DEFAULT 600,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "resolved_at" timestamptz
);

CREATE INDEX IF NOT EXISTS "pending_clarifications_chat_status_expires_idx"
  ON "pending_clarifications" ("chat_id", "status", "expires_at");

CREATE INDEX IF NOT EXISTS "telegram_messages_chat_created_idx"
  ON "telegram_messages" ("chat_id", "created_at", "message_id");
