CREATE TABLE "telegram_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"direction" text NOT NULL,
	"chat_id" bigint NOT NULL,
	"message_id" bigint NOT NULL,
	"update_id" bigint,
	"reply_to_message_id" bigint,
	"text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_messages_update_id_unique" UNIQUE("update_id"),
	CONSTRAINT "telegram_messages_chat_message_unique" UNIQUE("chat_id","message_id")
);
