# Scheduler and Automation

## Current state

**PARTIALLY IMPLEMENTED.** The application now seeds two idempotent PostgreSQL jobs at startup: periodic due-feed collection and a daily brief at `DAILY_BRIEF_LOCAL_TIME` in `OWNER_TIME_ZONE` (defaults `08:00`, `Africa/Lagos`). A scheduler worker runs in the same Node process. The manual `scripts/run-news-check-now.ts` entry point remains available.

`scheduler_jobs` stores kind/payload, UTC due instant, recurrence information, attempts/maximum, lease owner/expiry, state and unique idempotency key. A transactional `FOR UPDATE SKIP LOCKED` claim creates a `scheduler_job_runs` row and increments the attempt. Expired leases are reclaimed; an expired final attempt is marked failed. Long-running handlers heartbeat their lease. Failures are sanitized, bounded to 500 characters, retried with capped exponential backoff plus jitter, and stop at the attempt limit (five by default). A daily recurrence is recalculated from its local time/timezone after each success; interval jobs schedule from completion time. SIGINT/SIGTERM close the scheduler, runner, Fastify and DB pool.

The scheduler supports registered handler kinds only. Currently these are `collect_news` and `daily_brief`. The collector uses existing per-source intervals/backoff and isolates feed failures. The daily brief uses the existing stored-news brief generation/reuse path. The running local app checked 8 due feeds during verification, with 1 reported failure; later passes found no feeds due. The daily delivery schedule is seeded, but a scheduled brief delivery was not observed during this verification. Email delivery is attempted only when all Resend settings are configured.

Scheduled delivery uses a unique `scheduled_deliveries` reservation before sending. This is deliberately at-most-once: it prevents automatic resend after an ambiguous crash/network result, but a crash after reservation and before external delivery can lose a message. It is not exactly-once delivery. Resend also receives an idempotency key; Telegram has no matching provider-side guarantee.

## Topic-watch lifecycle

The persistent `collect_news` job evaluates watches automatically; no separate command is required for scheduled matching. In `createJobHandlers().collect_news`, the handler awaits `checkDueSources()` and then calls `queueTopicWatcherMatches()`. The job is seeded at startup and recurs at `NEWS_COLLECTION_INTERVAL_SECONDS` (default 60 seconds), subject to its scheduler completion/retry behavior.

`queueTopicWatcherMatches()` selects enabled watches and the newest 500 `news_items` whose `first_seen_at` is within the preceding hour. It compares every selected story to every enabled watch using case-insensitive substring checks over `title + summary`; full article content is not fetched or searched. Matching `(watcher_id, news_item_id)` pairs are persisted in `topic_watcher_matches`. The unique constraint on that pair and `ON CONFLICT DO NOTHING` prevent duplicate records for the same story/watch pair.

The handler then claims up to 20 pending matches with `FOR UPDATE SKIP LOCKED`. It rechecks that the watch is still enabled and joins the stored story/source. Before calling Telegram, it reserves a unique delivery key `topic:<match-id>`. The notification contains the watch name, story title, source name, matched keywords, and original story URL.

Delivery is not retried automatically. A Telegram exception is sanitized, the delivery and match are marked `unknown`, and a duplicate delivery reservation also marks the match `unknown` rather than resending. A match left in `sending` for over five minutes is changed to `unknown` by a later claim pass. This avoids duplicate sends but can lose a notification after an ambiguous failure or process crash.

This is a partial rolling backfill, not “new stories only”: each pass can match any story first seen in the last hour, including a story stored before a watch was created. It does not scan older history. Because the query is capped at the newest 500 stories, and changed stories retain their original `first_seen_at`, some items may never be evaluated if the collector is delayed beyond the window or volume exceeds the cap. The manual `scripts/run-news-check-now.ts` calls `checkDueSources()` only; it does not run watch matching or notifications.

## Verification and remaining gaps

`scripts/test-scheduler-persistence.ts` passed with an explicit DB-test opt-in against the owner-confirmed development/test database. It covers timezone calculations, idempotent system-job seeding, concurrent disjoint claims, bounded retry/final failure, expired-lease recovery and multiple recurring interval runs with reset attempt counters. It does not kill/restart a real app process, test multi-process load, or exercise real provider delivery. `scripts/test-document-processing.ts` mocks Resend; no real email was sent.

`scripts/test-topic-matching.ts` verifies keyword normalization, title/summary substring matching, no-match results, and invalid keyword inputs. It is a pure deterministic test; there is no automated persistence/deduplication/Telegram-delivery lifecycle test for topic watches.

No operator status/retry/cancel API, separate worker process, global concurrency/rate limit, dead-letter UI, alerting/metrics, or persistent reminder handler exists. The DB run history is currently the inspection surface. Reminders, retention, opportunity deadlines and proactive actions remain unimplemented. The SSRF remediation and isolated scheduler checks preceded the worker wiring; continue treating isolated testing and security review as prerequisites for expanding automation. See [security](20-security-and-privacy.md), [testing](21-testing-and-quality-assurance.md), and [roadmap](02-roadmap.md).
