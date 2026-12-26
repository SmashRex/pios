# Database and Data Model

## Current implementation

PostgreSQL is accessed by `pg` through a pool (`src/db/client.ts`) and Drizzle (`src/db/schema.ts`). The pool allows five connections, 30-second idle timeout and 10-second connection timeout. A pool error is printed to stderr. Live connectivity and deployed provider are **NOT RUNTIME VERIFIED**.

### Tables

| Table | Primary fields/constraints | Relationships / actual use |
|---|---|---|
| `users` | UUID, `display_name`, optional unique Telegram chat ID, created time | No user creation/query or FK ownership path was found. |
| `telegram_messages` | Direction, chat/message IDs, unique nullable update ID, reply ID, text, timestamp; unique chat/message pair | Incoming/outgoing message persistence and duplicate prevention. No user FK. |
| `telegram_message_entity_links` | Chat/message, generic entity type/ID, timestamp; unique chat/message | Links a Telegram response to a brief. Entity ID is text, with no domain FK. |
| `gemini_model_daily_usage` | Model ID, Pacific quota date, request count, last rate limit; unique model/day | Model-use estimate and five-minute cooldown. Not an exact cost or atomic reservation ledger. |
| `news_sources` | Name/feed URL (both unique), trust tier, enabled, interval, HTTP validators, last-check/failure/error | Source health, conditional fetch, backoff state. |
| `news_items` | Source FK, original/canonical URL (canonical unique), title/summary, publish date, content hash, found-at-setup and seen times | `source_id` cascades on source deletion. |
| `briefs` | Kind, message text, candidate count, model/prompt versions, created time | Stored daily/custom briefs. |
| `brief_items` | Brief FK, position unique per brief, optional news-item FK, copied source/title/URL/date, category/line/legacy `why` | Brief deletion cascades; deleting a news item nulls its reference while copied details remain. |
| `scheduler_jobs` | Kind/payload, due instant, recurrence metadata, state, attempt limit, lease owner/expiry, idempotency key | Atomically claimed by the worker; recurring feed and daily-brief jobs are seeded idempotently. |
| `scheduler_job_runs` | Job FK, attempt, worker ID, start/finish, outcome and bounded error | Preserves retry and expired-lease history; cascades with its job. |
| `scheduled_deliveries` | Job FK, channel, unique delivery key, status/timestamps and safe error | At-most-once reservation for scheduled Telegram/email delivery. |
| `topic_watchers` | Unique name, normalized keyword array, enabled flag | Owner manages with `/watch`; matching is literal substring matching against stored title/summary. |
| `topic_watcher_matches` | Watcher/story FKs, matched keywords, status and timestamps | Unique watcher/story pair; records source-linked candidate matches, not verified claims. |
| `documents` | Filename/type/size/hash, extracted text, optional page count, creation time | Stores extracted text only (not original binary); exact phrase search and owner-triggered deletion. |

The current schema has 14 tables. Scheduler due jobs, recent document records and pending watcher matches have supporting indexes. No data-retention or cleanup job exists. Document text is stored as ordinary PostgreSQL text; enabling upload is an explicit privacy decision, not encrypted document storage.

## Migration history

`drizzle/0000` creates users; `0001` Telegram messages; `0002` entity links; `0003` Gemini daily usage; `0004` news sources/items; `0005` briefs/items; `0006` changes legacy `why` nullability and adds category/line; `0007` adds jobs/runs, deliveries, watchers/matches and documents. The 0007 migration was applied successfully to the owner-confirmed development/test database during this iteration; this does not establish production schema state.

Do not execute migration commands against an unknown database. To verify schema drift, use a disposable DB or an owner-approved, read-only inspection plan.

## Planned data requirements

Career records still need owner-confirmed profile evidence and history; opportunities need source, criteria, date, eligibility and status; actions/reminders need timezone-aware scheduling and audit/deletion. These are **PLANNED**, not existing tables. See [roadmap](02-roadmap.md) and domain specs.
