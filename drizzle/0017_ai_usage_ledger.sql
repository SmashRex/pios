CREATE TABLE IF NOT EXISTS "ai_request_usage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "provider" text NOT NULL,
  "requested_model_id" text NOT NULL,
  "actual_model_id" text,
  "key_slot" text,
  "quota_pool" text,
  "task" text NOT NULL,
  "cost_tier" text NOT NULL,
  "status" text NOT NULL,
  "latency_ms" integer NOT NULL DEFAULT 0,
  "input_tokens" integer,
  "output_tokens" integer,
  "estimated_cost_usd" text,
  "fallback_count" integer NOT NULL DEFAULT 0,
  "error_summary" text,
  "quota_day" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "ai_request_usage_quota_day_idx"
  ON "ai_request_usage" ("quota_day", "provider", "status");

CREATE INDEX IF NOT EXISTS "ai_request_usage_created_at_idx"
  ON "ai_request_usage" ("created_at");
