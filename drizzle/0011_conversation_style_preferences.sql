ALTER TABLE "conversation_context" ADD COLUMN IF NOT EXISTS "style_preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;
