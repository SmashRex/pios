CREATE TABLE "conversation_context" (
	"chat_id" bigint PRIMARY KEY NOT NULL,
	"last_brief_id" uuid,
	"last_brief_message_id" bigint,
	"last_story_position" integer,
	"last_story_news_item_id" uuid,
	"last_story_title" text,
	"last_story_url" text,
	"last_document_id" uuid,
	"last_document_filename" text,
	"last_intent" text,
	"last_playbook_id" text,
	"last_execution_id" uuid,
	"last_topic" text,
	"last_category" text,
	"last_user_message" text,
	"last_assistant_message" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playbook_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" bigint,
	"playbook_id" text NOT NULL,
	"playbook_version" text NOT NULL,
	"intent" text NOT NULL,
	"input_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"capabilities_invoked" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"quality_checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"delivery_status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "conversation_context" ADD CONSTRAINT "conversation_context_last_brief_id_briefs_id_fk" FOREIGN KEY ("last_brief_id") REFERENCES "public"."briefs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_context" ADD CONSTRAINT "conversation_context_last_story_news_item_id_news_items_id_fk" FOREIGN KEY ("last_story_news_item_id") REFERENCES "public"."news_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_context" ADD CONSTRAINT "conversation_context_last_document_id_documents_id_fk" FOREIGN KEY ("last_document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "playbook_executions_chat_started_idx" ON "playbook_executions" USING btree ("chat_id","started_at");--> statement-breakpoint
CREATE INDEX "playbook_executions_playbook_idx" ON "playbook_executions" USING btree ("playbook_id","started_at");
