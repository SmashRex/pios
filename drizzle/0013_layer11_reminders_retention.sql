CREATE TABLE IF NOT EXISTS "reminders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "chat_id" bigint NOT NULL,
  "title" text NOT NULL,
  "notes" text,
  "due_at" timestamp with time zone NOT NULL,
  "time_zone" text DEFAULT 'Africa/Lagos' NOT NULL,
  "recurrence" text DEFAULT 'none' NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "urgency" text DEFAULT 'normal' NOT NULL,
  "notify_via" text DEFAULT 'telegram' NOT NULL,
  "next_notify_at" timestamp with time zone,
  "last_notified_at" timestamp with time zone,
  "completed_at" timestamp with time zone,
  "cancelled_at" timestamp with time zone,
  "delivery_attempts" integer DEFAULT 0 NOT NULL,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "reminders_due_idx"
  ON "reminders" ("status", "next_notify_at");
CREATE INDEX IF NOT EXISTS "reminders_chat_status_idx"
  ON "reminders" ("chat_id", "status", "due_at");

ALTER TABLE "conversation_context"
  ADD COLUMN IF NOT EXISTS "last_reminder_id" uuid;
ALTER TABLE "conversation_context"
  ADD COLUMN IF NOT EXISTS "last_reminder_title" text;

CREATE TABLE IF NOT EXISTS "retention_policies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "policy_key" text NOT NULL UNIQUE,
  "target_table" text NOT NULL,
  "retention_days" integer NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "dry_run_only" boolean DEFAULT true NOT NULL,
  "description" text NOT NULL,
  "last_run_at" timestamp with time zone,
  "last_affected_count" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
