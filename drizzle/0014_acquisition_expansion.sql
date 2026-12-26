ALTER TABLE "news_sources"
  ADD COLUMN IF NOT EXISTS "source_category" text DEFAULT 'general' NOT NULL,
  ADD COLUMN IF NOT EXISTS "source_type" text DEFAULT 'rss_feed' NOT NULL,
  ADD COLUMN IF NOT EXISTS "acquisition_method" text DEFAULT 'rss_atom' NOT NULL,
  ADD COLUMN IF NOT EXISTS "geographic_scope" text DEFAULT 'global' NOT NULL,
  ADD COLUMN IF NOT EXISTS "subject_areas" text[] DEFAULT '{}'::text[] NOT NULL,
  ADD COLUMN IF NOT EXISTS "review_status" text DEFAULT 'MONITORED' NOT NULL,
  ADD COLUMN IF NOT EXISTS "known_limitations" text;

ALTER TABLE "news_items"
  ADD COLUMN IF NOT EXISTS "acquisition_method" text DEFAULT 'rss_atom' NOT NULL,
  ADD COLUMN IF NOT EXISTS "retrieval_status" text DEFAULT 'retrieved' NOT NULL,
  ADD COLUMN IF NOT EXISTS "evidence_status" text DEFAULT 'feed_summary' NOT NULL;
