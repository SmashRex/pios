CREATE TABLE "conversation_contexts" (
	"chat_id" bigint PRIMARY KEY NOT NULL,
	"last_brief_id" uuid,
	"last_brief_at" timestamp with time zone,
	"last_topic_list" jsonb,
	"last_topic_query" text,
	"last_topic_list_at" timestamp with time zone,
	"active_story" jsonb,
	"pending_action" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversation_contexts" ADD CONSTRAINT "conversation_contexts_last_brief_id_briefs_id_fk" FOREIGN KEY ("last_brief_id") REFERENCES "public"."briefs"("id") ON DELETE set null ON UPDATE no action;