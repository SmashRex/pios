CREATE TABLE IF NOT EXISTS "telegram_message_contexts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" bigint NOT NULL,
	"message_id" bigint NOT NULL,
	"reply_to_message_id" bigint,
	"context_type" text NOT NULL,
	"query" text,
	"brief_id" uuid,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_message_contexts_chat_message_unique" UNIQUE("chat_id","message_id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "telegram_message_contexts" ADD CONSTRAINT "telegram_message_contexts_brief_id_briefs_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."briefs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "telegram_message_contexts_chat_created_idx" ON "telegram_message_contexts" USING btree ("chat_id","created_at");
