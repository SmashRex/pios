# Database and Data Model

## Current implementation

PostgreSQL is accessed through a `pg` pool (`src/db/client.ts`: max 5 connections, 30s idle timeout, 10s connect timeout) and Drizzle ORM (`src/db/schema.ts`). Test runs with `PIOS_DISABLE_DB_PERSISTENCE=true` skip live DB connections and use explicit isolated/mocked stores.

### Tables (17 defined in `src/db/schema.ts`)

| Table | Primary fields/constraints | Relationships / actual use |
|---|---|---|
| `users` | UUID, `display_name`, optional unique Telegram chat ID, created time | Reserved user record; Telegram gate currently validates `TELEGRAM_OWNER_CHAT_ID1`. |
| `telegram_messages` | Direction, chat/message IDs, unique nullable `update_id`, `reply_to_message_id`, text, timestamp; unique `(chat_id, message_id)` | Incoming/outgoing persistence, recent turn lookup, and duplicate update suppression. |
| `telegram_message_entity_links` | `(chat_id, message_id)` unique, `entity_type`, `entity_id` | Links outbound Telegram brief messages to `briefs.id`. |
| `gemini_model_daily_usage` | `model_id`, Pacific `quota_day`, `request_count`, `last_rate_limited_at`; unique `(model_id, quota_day)` | Tracks daily model counts and cooldown windows (`GET_SYSTEM_INFO` reads this). |
| `news_sources` | Unique `name` & `feed_url`, `trust_tier`, `enabled`, `check_every_minutes`, `etag`, `last_modified`, `last_checked_at`, `last_success_at`, `consecutive_failures`, `last_error` | Configured RSS/Atom feeds with health and HTTP backoff state. |
| `news_items` | `source_id` FK (cascade), `original_url`, unique `canonical_url`, `title`, `summary`, `published_at`, `content_hash`, `found_at_setup`, `first_seen_at` | Deduplicated ingested stories with edit fingerprint tracking. |
| `briefs` | `kind`, `message_text`, `stories_offered`, `model_id`, `prompt_version`, `created_at` | Stored daily briefs and persisted stored-news topic result sets. |
| `brief_items` | `brief_id` FK (cascade), unique `(brief_id, position)`, optional `news_item_id` FK (set null), copied title/source/URL/date, `category`, `line`, legacy `why` | Ordered story references enabling numbered/contextual follow-ups and canonical URL retrieval. |
| `scheduler_jobs` | `kind`, `payload`, `next_run_at`, `recurrence_kind`, intervals/timezone, `status`, `attempts`, `lease_owner`, `lease_expires_at`, unique `idempotency_key` | Durable PostgreSQL job queue (`collect_news`, `daily_brief`) claimed via `FOR UPDATE SKIP LOCKED`. |
| `scheduler_job_runs` | `job_id` FK (cascade), `attempt`, `worker_id`, `started_at`, `finished_at`, `outcome`, `error` | Full audit log of job attempts, retries, and recovered expired leases (`0008` allows repeated attempts per recurring job). |
| `scheduled_deliveries` | `job_id` FK (set null), `channel`, unique `delivery_key`, `status`, timestamps, `error` | At-most-once reservation ledger for scheduled Telegram/email deliveries. |
| `topic_watchers` | Unique `name`, `keywords[]`, `enabled` | Owner-managed literal keyword watchers (`/watch` or natural language). |
| `topic_watcher_matches` | `watcher_id`/`news_item_id` FKs (cascade), unique `(watcher_id, news_item_id)`, `matched_keywords[]`, `status`, `delivered_at` | Tracks matched stored stories queued/delivered for watches. |
| `documents` | `filename`, `mime_type`, `byte_size`, `sha256`, `extracted_text`, `page_count`, `created_at` | Opt-in (`DOCUMENTS_ENABLED`) extracted plaintext documents for `/docsearch` and `/docdelete`. |
| `conversation_context` | `chat_id` PK, `last_brief_id`, `last_brief_message_id`, `last_story_*`, `last_document_*`, `last_intent`, `last_playbook_id`, `last_execution_id`, `last_topic`, `last_category`, `last_user_message`, `last_assistant_message`, `style_preferences` (JSONB), `updated_at` | Durable per-chat conversational memory and persistent style preferences (`0009` + `0011`). |
| `telegram_message_contexts` | `id`, `(chat_id, message_id)` unique, `reply_to_message_id`, `context_type`, `query`, `brief_id`, `items` (JSONB), `created_at` | Message-specific outbound snapshot so direct replies to any earlier list/story resolve accurately (`0010`). |
| `playbook_executions` | `id`, `chat_id`, `intent`, `playbook_id`, `playbook_version`, `status`, `delivery_status`, `input_summary`, `capabilities_invoked` (JSONB), `quality_checks` (JSONB), `error`, `started_at`, `finished_at` | Audit record for every orchestrated request, recording programmatic quality checks and Telegram delivery outcomes (`pending` -> `delivered`/`failed`/`unknown`). |

## Migration history (`drizzle/0000`–`0011`)

- `0000`–`0006`: `users`, `telegram_messages`, `telegram_message_entity_links`, `gemini_model_daily_usage`, `news_sources`, `news_items`, `briefs`, `brief_items` (plus nullable `why`, `category`, `line`).
- `0007`: `scheduler_jobs`, `scheduler_job_runs`, `scheduled_deliveries`, `topic_watchers`, `topic_watcher_matches`, `documents`.
- `0008`: Drops `scheduler_job_runs_job_attempt_unique` so recurring jobs record multiple runs across attempts cleanly.
- `0009`: Adds `conversation_context` and `playbook_executions`.
- `0010`: Adds `telegram_message_contexts`.
- `0011`: Adds `conversation_context.style_preferences` JSONB column (additive; applied cleanly to development Neon DB).

## Operational hygiene note

- No automated retention/cleanup job runs yet (**Layer 11** remains planned).
- Legacy schema artifacts on the dev DB (such as an empty plural `conversation_contexts` table from prior exploration, dead `NITDA` source, and historical synthetic `chat_id = 4242` `playbook_executions` rows) are cleaned only via explicit owner-approved SQL.
