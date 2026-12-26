# PIOS Infrastructure Implementation Report

**Verification date:** 2026-12-26  
**Scope:** Incremental infrastructure work for the existing PIOS application. This does not implement the future career, job, scholarship, research-library, reminder, or autonomous-action layers.

## Executive summary

PIOS now has a PostgreSQL-backed scheduler wired into the existing Fastify/Telegram process, periodic due-feed collection, a locally scheduled stored-news brief, literal-keyword topic watches, optional Resend delivery, opt-in TXT/PDF/DOCX extraction and local document search, and task-specific Gemini model ordering. The existing RSS parser, news persistence, brief-generation, Telegram reply and SSRF-protected HTTP paths were reused rather than replaced.

Live-runtime inspection found a recurring-job defect that isolated tests had missed: a successful recurrence resets `scheduler_jobs.attempts` to zero, while `scheduler_job_runs` incorrectly required `(job_id, attempt)` to be globally unique. The next execution collided with the previous run's attempt number. Migration `0008` removes that incorrect constraint, and a database regression now completes two recurrences of the same job. The migration was applied to the owner-confirmed development/test database.

## Delivered functionality

### Scheduler and news automation

- Added durable PostgreSQL job and run-history records, idempotent startup seeding, transactional `FOR UPDATE SKIP LOCKED` claims, leases/heartbeats, expired-lease recovery, bounded retry/backoff, and graceful process shutdown.
- Registered two handlers: `collect_news` and `daily_brief`. Collection reuses the existing due-source service and respects each source's interval/backoff; the daily brief reuses the existing stored-news workflow and runs at the configured owner-local time.
- Added a database-backed recurring-job test for interval and daily recurrence, concurrent claims, retries, lease recovery, and repeated successful runs after the retry counter resets.
- The scheduler is in the web process, not a separate worker service. There is no operator status/retry/cancel API, global concurrency/rate limit, alerting, or dead-letter UI.

### Topic watches and email

- Added owner-managed keyword watches, literal matching against stored titles/summaries, persisted match records, and Telegram notification attempts.
- The `collect_news` handler evaluates enabled watches after `checkDueSources()`. It scans up to 500 stories first seen in the previous hour, checks case-insensitive substrings in title and summary only, and persists matches under a unique watcher/story pair. This is a rolling one-hour lookback, not a full history backfill; `run-news-check-now.ts` does not invoke matching.
- Up to 20 pending matches are claimed each collection run. Automatic notifications contain the watch name, story title, source, matched keywords, and original URL. Failures become `unknown` and are not retried automatically; stale `sending` records older than five minutes are also marked `unknown`.
- Added optional plain-text Resend delivery. It is enabled only when API key, sender, and recipient are all configured. No live email was sent.
- Delivery reservations are intentionally **at-most-once**, not exactly-once: a crash after reservation but before sending can lose a delivery. Resend also receives an idempotency key; Telegram has no equivalent provider guarantee.

#### Read-only development-database snapshot

All five requested watches were present and enabled: **AI Agents**, **Backend Careers**, **Nigeria Tech**, **Quantum AI**, and **Scholarships**. Each had zero persisted match rows; the scheduled-deliveries table had no rows. The one-hour candidate query returned one story, and evaluating that story with the existing matcher produced zero matches for all five watches. No watch records were changed.

### Document extraction and search

- Added owner-only Telegram document intake for bounded TXT, text-based PDF, and DOCX extraction, SHA-256 deduplication, extracted-text storage, phrase search, and deletion.
- Document processing is disabled by default (`DOCUMENTS_ENABLED=false`). Extracted text is stored as plaintext in PostgreSQL; original file bytes are discarded. OCR, malware scanning, comprehensive archive-bomb defense, retention, and secure backup deletion are not implemented.

### Gemini and existing security boundary

- Added task-specific model ordering for routine/classification, brief, and heavy tasks. No new AI provider or paid AI service was added; Resend remains an optional email integration. RPM values in model configuration are not enforced by the current runtime eligibility filter.
- The existing SSRF-safe feed/article HTTP boundary remains in place. Its deterministic tests use mocked DNS and HTTP; this work did not weaken it.
- `.env.example` distinguishes credential replacement placeholders from non-secret example defaults; it contains no usable credentials.

## Database changes

| Migration | Purpose | Applied locally |
|---|---|---|
| `drizzle/0007_complex_miek.sql` | Adds scheduler jobs/runs, scheduled deliveries, topic watchers/matches, and documents. | Yes |
| `drizzle/0008_special_lucky_pierre.sql` | Drops the invalid unique constraint on scheduler run `(job_id, attempt)`, allowing recurrence after attempt counters reset. | Yes |

The configured database reported `neondb`; the owner had confirmed this development/test database is disposable. The DB tests use unique fixture rows and clean them up. The test opt-in flag alone does not prove that an arbitrary configured database is disposable.

## Verification results

| Command/check | Result |
|---|---|
| `npm test` | Passed. Includes task/model routing, document parser and mocked Resend tests, topic matching, 13 Telegram routing/security cases, and 17 SSRF checks. |
| `$env:PIOS_ALLOW_DB_TESTS='true'; npm run test:db` | Passed against the owner-confirmed development/test DB. Includes concurrent claims, retry/recovery, repeated interval recurrence, daily recurrence, and document storage/search/delete. |
| `npm run typecheck` | Passed. |
| `npm run typecheck:scripts` | Passed. |
| `npm run build` | Passed. |
| Existing feed parsing, brief formatting/reply parsing, overlap, and brief-reuse regressions | Passed earlier in this implementation session; the overlap script reports expected cases rather than providing the same assertion-based failure guarantee as the new routing/security tests. |
| `/health` and `/health/db` | Both returned HTTP 200. |
| Runtime log / job history | Fastify listened on port 3000, Telegram polling started, and the scheduler ran. The `collect_news` job has 35 successful runs and 1 recovered lease-expired run; it checked 8 due feeds with 1 failure, and later passes found 0 feeds due. This does not certify every feed or article as fresh/healthy. |
| Scheduled outbound delivery | The read-only topic-watch inspection found no scheduled-delivery rows. No live Telegram notification/brief or email delivery was observed or sent during verification. |
| Topic-watch state | All five requested watches were enabled; zero match rows per watch. One eligible story was checked in memory and matched none. |

`npm audit --omit=dev` still reports **9 production advisories** in the Cheerio/htmlparser2/parse5 article-HTML parsing dependency path (1 moderate, 8 high). A forced downgrade would be breaking, so it was not applied. The full audit also reports development-dependency advisories. See the exact audit output for current details.

## Script and package-command inventory

Run scripts from the repository root. Package-managed commands are in `package.json`; other TypeScript scripts are invoked with `npx tsx scripts/<name>.ts`. These scripts are not all interchangeable: many are exploratory tools that use real credentials, live APIs, a running server, or mutable database rows.

### Package scripts

| Command | Effect / boundary |
|---|---|
| `npm run dev` | Starts `tsx watch src/index.ts`; opens the backend and Telegram polling when configured. |
| `npm run build` | Compiles to `dist/`; verified above. |
| `npm start` | Runs the compiled backend. |
| `npm run typecheck` / `npm run typecheck:scripts` | Type-check application / scripts without running them. |
| `npm test` | Runs `test-ai-task-routing.ts`, `test-document-processing.ts`, `test-topic-matching.ts`, `test-telegram-command-routing.ts`, and `test-safe-http-fetch.ts`; these tests use local fixtures/mocks and do not send Telegram messages or call Gemini. |
| `$env:PIOS_ALLOW_DB_TESTS='true'; npm run test:db` | Runs scheduler persistence and document-storage tests against `DATABASE_URL`; it writes and cleans uniquely identified test rows. Use only with a confirmed disposable test database. |
| `npm run db:generate` / `npm run db:migrate` | Generates or applies Drizzle migrations. Migration application changes the configured database. |

### Added deterministic tests

| Script | Invocation | Environment, side effects, and app connectivity |
|---|---|---|
| `test-ai-task-routing.ts` | Included in `npm test` | Pure model-order policy assertions; no Gemini or DB request. |
| `test-document-processing.ts` | Included in `npm test` | In-memory TXT/PDF/DOCX fixtures; Resend transport mocked; no DB or provider request. |
| `test-topic-matching.ts` | Included in `npm test` | Pure keyword-matching fixtures; no DB or Telegram request. |
| `test-telegram-command-routing.ts` | Included in `npm test` | grammY middleware with injected DB/provider/reply/download dependencies; verifies `/start`, `/brief`, arguments, unsupported commands, generic text, owner authorization, duplicate updates, watcher/document commands, and safe empty/failure responses. No app server, Telegram API, or DB connection. |
| `test-safe-http-fetch.ts` | Included in `npm test` | Mocked DNS/Undici responses; no live URL, database, or app request. Covers address classes, DNS pinning, redirect validation, size/time limits, content types, and feed/article callers. |
| `test-scheduler-persistence.ts` | Included in guarded `npm run test:db` | Requires `PIOS_ALLOW_DB_TESTS=true`; directly writes/removes unique scheduler rows. Does not connect through Fastify or Telegram. |
| `test-document-storage.ts` | Included in guarded `npm run test:db` | Requires `PIOS_ALLOW_DB_TESTS=true`; directly inserts/searches/deletes a unique document fixture. Does not connect through the app. |

### Existing regression and integration-style scripts

| Scripts | Invocation and safety |
|---|---|
| `test-feed-parsing.ts`, `test-brief-message-format.ts`, `test-brief-reply-parsing.ts`, `test-overlapping-message-tracking.ts` | `npx tsx scripts/<name>.ts`; local/pure checks. Some legacy scripts only print expected results and may not exit nonzero for every mismatch. |
| `test-brief-reuse-rules.ts`, `test-brief-saving-and-reuse.ts` | Direct DB reads/writes and cleanup; use only with a disposable DB. The first was run against the owner-confirmed development/test DB. |
| `test-reply-finds-the-right-entity.ts`, `test-model-request-counting.ts`, `dup-test.ts` | Direct DB fixture writes/deletes; not protected by the new DB-test opt-in. Use only after inspecting their fixture IDs and target DB. |
| `test-new-and-edited-stories-are-detected.ts` | Fetches feeds and modifies/deletes news rows; cleanup is attempted but this is unsafe for production/shared data. |
| `test-reading-story-pages.ts` | Mixes local parser cases with DB reads and external article fetches. |
| `test-classify-user-message.ts`, `test-choose-brief-stories.ts` | Exercise real Gemini classification/brief generation as well as local cases; consume API quota and may query the DB. |
| `test-ask-ai-with-fallback.ts` | Includes fake-provider checks, DB writes, and a real Gemini generation; consumes quota and mutates usage records. |
| `test-telegram-webhook-locally.ts` | Requires a running local backend and valid webhook secret; sends HTTP and writes/deletes synthetic DB rows. Not run here. |

### Operational and diagnostic scripts

| Scripts | Invocation and safety |
|---|---|
| `add-test-news-sources.ts` | Writes source rows to the configured DB; inspect target before use. |
| `run-news-check-now.ts`, `check-which-news-feeds-work.ts` | Contact configured/external feed URLs; the former can update source and news rows. |
| `ask-gemini-one-question.ts`, `call-one-gemini-model-and-show-errors.ts`, `compare-prompt-versions-on-test-cases.ts`, `list-gemini-models-for-my-key.ts` | Contact Google/Gemini APIs with configured credentials; may consume quota. Do not paste or log credentials. |
| `telegram-me.ts` | Calls Telegram `getMe` with the configured bot token; does not send a message. |
| `db-test.ts`, `db-tables.ts`, `db-messages.ts`, `show-saved-briefs.ts`, `show-saved-news.ts`, `show-stories-published-in-last-24-hours.ts`, `show-gemini-usage-today.ts` | Direct DB diagnostics; can reveal personal message/news/usage content in terminal output. |
| `show-model-order-and-quota-day.ts`, `show-current-date-and-time.ts` | Local configuration/time diagnostics; no message send. |

The script directory also contains `tsconfig.json`, which configures script type-checking and is not an executable test.

## File and Git summary

Implementation files include:

- Modified existing application files: `src/ai/ai-provider.ts`, `src/ai/ask-ai-for-valid-json.ts`, `src/ai/ask-ai-with-fallback.ts`, `src/ai/available-gemini-models.ts`, `src/ai/classify-user-message.ts`, `src/brief/choose-stories-for-brief.ts`, `src/brief/explain-brief-item.ts`, `src/config.ts`, `src/db/schema.ts`, `src/index.ts`, `src/news/check-one-source.ts`, `src/news/read-story-page.ts`, `src/telegram/bot.ts`, and `src/telegram/handle-text-message.ts`.
- Added feature modules: `src/scheduler/`, `src/documents/`, `src/email/`, and `src/news/{fetch-feed.ts,safe-http-fetch.ts,topic-matching.ts,topic-watchers.ts}`.
- Added migrations/tests: `drizzle/0007_complex_miek.sql`, `drizzle/0008_special_lucky_pierre.sql`, matching Drizzle metadata, and the seven deterministic test scripts above.
- Dependency/config files: `package.json`, `package-lock.json`, and `.env.example`.
- Added `mammoth` 1.13.1, `pdfjs-dist` 4.10.38, and dev-only `jszip` 3.10.2. Compatible security updates resolved to Fastify 5.12.10, fast-xml-parser 5.12.2, and Zod 4.6.7. Resend uses the existing native `fetch`; it added no package.
- Updated maintained docs: root `README.md`, `HANDOVER.md`, and `CHANGELOG.md`; and `docs/02-roadmap.md`, `03-system-architecture.md`, `04-technology-stack.md`, `05-repository-structure.md`, `06-local-development.md`, `07-configuration-and-environment.md`, `08-database-and-data-model.md`, `09-telegram-integration.md`, `10-ai-provider-and-model-architecture.md`, `12-rss-and-research-engine.md`, `13-scheduler-and-automation.md`, `15-cv-and-document-intelligence.md`, `20-security-and-privacy.md`, `21-testing-and-quality-assurance.md`, `22-deployment-and-operations.md`, `23-development-status.md`, and `24-technical-decisions.md`.

At the final Git check, 17 tracked files were modified (**1,099 insertions / 153 deletions** in `git diff --stat`); 61 files were untracked, including baseline documentation/reports, this report, and `layer7-review-bundle.txt`. The diff stat does not include untracked-file contents. No changes were staged or committed. The historical `PIOS_COMPREHENSIVE_PROJECT_AUDIT.md` and `layer7-review-bundle.txt` were not edited.

## Remaining limitations

- The scheduler is single-process and lacks operator controls, alerting, and global rate/concurrency limits.
- Scheduled collection was observed, but only one local pass reported source outcomes; this is not feed freshness certification. The daily brief's scheduled delivery and real email delivery were not observed.
- Keyword matching is literal substring matching, not semantic retrieval, claim verification, or a guarantee of complete coverage.
- Document text is plaintext in the DB, and document ingestion has no OCR, malware scanner, retention policy, or secure backup erasure.
- The remaining production dependency advisories need a compatible parser-stack upgrade or an explicit accepted-risk decision.
- Reminders/retention cleanup, CV intelligence, jobs, scholarships, research library/deep research, and proactive autonomy remain out of scope and unimplemented.
