CREATE TABLE IF NOT EXISTS "email_preferences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_key" text DEFAULT 'owner' NOT NULL UNIQUE,
  "enabled" boolean DEFAULT true NOT NULL,
  "daily_brief_enabled" boolean DEFAULT true NOT NULL,
  "weekly_digest_enabled" boolean DEFAULT true NOT NULL,
  "weekly_digest_day" integer DEFAULT 0 NOT NULL,
  "weekly_digest_local_time" text DEFAULT '18:00' NOT NULL,
  "breaking_alerts_enabled" boolean DEFAULT true NOT NULL,
  "watcher_summary_enabled" boolean DEFAULT true NOT NULL,
  "urgent_alerts_enabled" boolean DEFAULT true NOT NULL,
  "time_zone" text DEFAULT 'Africa/Lagos' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "category" text NOT NULL,
  "recipient" text NOT NULL,
  "subject" text NOT NULL,
  "idempotency_key" text NOT NULL UNIQUE,
  "provider" text DEFAULT 'resend' NOT NULL,
  "provider_message_id" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "http_status" integer,
  "attempts" integer DEFAULT 0 NOT NULL,
  "error" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "email_deliveries_category_created_idx"
  ON "email_deliveries" ("category", "created_at");
CREATE INDEX IF NOT EXISTS "email_deliveries_status_created_idx"
  ON "email_deliveries" ("status", "created_at");
