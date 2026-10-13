CREATE TABLE "gemini_model_daily_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model_id" text NOT NULL,
	"quota_day" text NOT NULL,
	"request_count" integer DEFAULT 0 NOT NULL,
	"last_rate_limited_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gemini_model_daily_usage_model_day_unique" UNIQUE("model_id","quota_day")
);
