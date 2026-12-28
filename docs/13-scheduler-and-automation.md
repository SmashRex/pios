# Scheduler and Automation

## Current state

**IMPLEMENTED (in-process worker):** Startup seeds idempotent jobs for due-feed collection, daily brief, weekly digest, reminder delivery, and retention cleanup.

- Jobs claim atomically via `FOR UPDATE SKIP LOCKED`, record `scheduler_job_runs` (`0008` allows multiple attempt rows across recurring runs), heartbeat leases, recover expired leases cleanly (confirmed in live DB telemetry after server restarts), and retry with bounded exponential backoff.
- Scheduled delivery reserves an at-most-once `scheduled_deliveries` row to prevent duplicate Telegram/Resend sends across ambiguous crashes.

## Topic-watch lifecycle & telemetry behavior

- After `checkDueSources()`, `collect_news` calls `queueTopicWatcherMatches()` over up to 500 `news_items` whose `first_seen_at` lies in the preceding 60 minutes. Because `queueTopicWatcherMatches()` uses a strict rolling 1-hour `first_seen_at` lookback, existing stories ingested *before* watchers are created produce 0 retrospective matches (`topic_watcher_matches` populates once fresh matching articles are first ingested after watcher creation).
- Telegram text deliveries update `playbook_executions.delivery_status` (`pending` -> `delivered` / `unknown` / `failed`) in `src/telegram/handle-text-message.ts`.

## Verification & remaining gaps

- `scripts/test-scheduler-persistence.ts` verifies concurrent claims, retries, expired-lease recovery, and local-time recurrence against a disposable test database (blocked against live `neondb` by `scripts/test-db-guard.ts`).
- **Remaining work:** Disposable-DB execution, operator retry/cancel inspection, live delivery verification, and backup/restore rehearsal.
