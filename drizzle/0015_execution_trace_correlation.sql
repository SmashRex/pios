ALTER TABLE "playbook_executions"
  ADD COLUMN IF NOT EXISTS "telegram_update_id" bigint,
  ADD COLUMN IF NOT EXISTS "telegram_message_id" bigint,
  ADD COLUMN IF NOT EXISTS "original_message" text,
  ADD COLUMN IF NOT EXISTS "normalized_message" text,
  ADD COLUMN IF NOT EXISTS "language_resource_version" text,
  ADD COLUMN IF NOT EXISTS "interpretation_source" text;

CREATE INDEX IF NOT EXISTS "playbook_executions_telegram_update_idx"
  ON "playbook_executions" ("chat_id", "telegram_update_id");
