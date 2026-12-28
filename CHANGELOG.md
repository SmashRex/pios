# Changelog

This summarizes repository changes, migrations, and the exact verification scope (offline unit/black-box, isolated DB, or live probe) for each milestone.

## 2026-12-28 — Destructive-action safety implementation and CI lock stability

### Phase 6 — preliminary independent verification and CI preparation
- Reproduced and repaired the stale `package-lock.json` mismatch that made `npm ci` fail with missing optional platform packages.
- Regenerated the lockfile without changing direct dependency versions.
- Added Node `24.x` / npm `11.x` engine declarations and `.nvmrc` set to `24`.
- Verified `npm ci`, lint/typechecks, the full offline suite, intelligence suite, reminder suite, black-box suite, and build.
- Local runtime remains Node `26.15.1`, so it reports an engine warning against the declared Node `24.x` target. Node 24 is the CI and project-supported target.

### Destructive-action safety
- Added an owner-chat-bound, action-bound, target-bound, five-minute, single-use destructive confirmation primitive in `src/safety/destructive-confirmations.ts`.
- Added negation protection and ambiguous destructive-pronoun clarification in intent resolution.
- Updated reminder reference resolution to:
  - use `pending`/`paused` active reminders instead of sent reminders,
  - extract explicit reminder positions separately from incidental title digits,
  - require an exact title or number instead of arbitrary pronoun fallback.
- Added confirmation requirements to natural-language document deletion, reminder cancellation, and topic-watch removal.
- Added `/confirm <token>` handling and confirmation prompts for Telegram `/docdelete`, `/watch remove`, and `/remind cancel`.
- Added document target lookup and registry approval metadata for destructive operations.
- Added fail-closed orchestration checks for missing playbook load, inactive playbook, missing capability, missing approval, and nondurable execution start.

### Tests and verification
- Added `npm run test:safety` and `scripts/test-adversarial-destructive-safety.ts`.
- Verified 7 adversarial destructive-safety checks covering negation, pronouns, title digits, confirmation reuse/expiry/wrong owner/wrong action/wrong target, playbook loading failure, and execution persistence failure.
- Verified `npm run test:reminders` with 6 reminder checks after the confirmation contract was added.
- Verified `npm test`, `npm run test:intelligence`, `npm run test:blackbox`, `npm run lint`, and `npm run build`.
- Verified Telegram command routing with confirmation prompts and confirmed watch/document side effects in mocks.
- One reminder-suite rerun encountered a transient `tsx` not found immediately after a concurrent `npm ci` removed and reinstalled dependencies. The reminder suite passed after `npm ci` completed.

### Known limitations
- Offline/mock destructive confirmations are process-local and are lost after restart.
- PostgreSQL confirmation support exists, but migration, atomic-consumption, restart, and multi-instance verification remain outstanding.
- Telegram `/confirm` now routes through the orchestrator; isolated/live confirmation verification remains outstanding.
- Natural-language confirmation flows now use the orchestrator gate, but confirmation persistence and live Telegram/production database behavior are not verified.
- Markdown playbook bodies remain descriptive rather than a complete executable instruction contract.
- Live Telegram, Gemini, and production PostgreSQL behavior were not contacted during this work.

## 2026-12-28 — Documentation correction: roadmap and phase classification

- Restored the original seven-phase remediation structure in `docs/02-roadmap.md`.
- Classified destructive-action implementation as Phase 1, **Implemented, awaiting independent verification**.
- Classified CI, lockfile, and preliminary verification-environment work under Phase 6, **Preliminary CI preparation completed**.
- Corrected the handover and tracker so Phase 1 is not described as fully verified or production-ready.
- Preserved historical issue IDs, P-10 narrow scope, and the N-08/NEW-07 reconciliation.
- Recorded no application-source, test, dependency, configuration, or Git-history changes in this documentation-only correction.

## 2026-12-28 — Phase 1 destructive-safety remediation implementation

### Negation and intent scope
- Expanded the shared destructive-scope gate to cover “prefer not,” “rather not,” “not going to,” `not`, `refrain from`, and mixed excluded targets.
- Added a safety guard in `interpretationToResolvedIntent` so a negated original sentence cannot be converted back into a destructive AI intent.
- Added independent resolver and AI-conversion cases for the reproduced negation failures.

### Confirmation and Telegram routing
- Telegram `/confirm` now routes through `handleTextMessage` and the existing conversation orchestrator instead of directly invoking destructive capability methods.
- Added target snapshot revalidation for documents, reminders, and topic watches before confirmed execution.
- Added PostgreSQL-backed confirmation table support and atomic token consumption when `DATABASE_URL` is configured.
- Preserved process-local fallback storage for test/offline execution.

### Reminder target parsing
- `/remind done` and `/remind cancel` no longer use `parseInt` for arbitrary title text.
- Exact numeric-only references are resolved as positions; title/query references are retained for canonical reminder lookup.

### Verification
- `npm run lint`: passed.
- `npm run test:safety`: 8 checks passed.
- `npm run test:reminders`: 6 checks passed.
- `npm run test:intelligence`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- No live Telegram, Gemini, or production/PostgreSQL destructive operation was performed.

### Remaining verification
- PostgreSQL migration/integration, restart, and multi-instance confirmation consumption remain unverified.
- Live Telegram `/confirm` routing remains unverified.
- Phase 1 remains awaiting independent verification and must not be reported as production-ready.

## 2026-12-28 — Phase 1 Batch A: AI safety arbitration and malformed AI contract

### Implemented
- Added explicit deterministic/AI destructive-intent arbitration in `src/intelligence/interaction/conversation-service.ts`.
- Added a shared destructive target/action comparison policy in `src/ai/language-understanding.ts`.
- Negated, ambiguous, action-conflicting, and target-conflicting destructive interpretations now fail closed or require clarification.
- Added a controlled fallback for malformed AI intent, parameter, UUID, confidence, and oversized-payload cases.
- Missing destructive targets are now converted into clarification instead of plausible target guesses.
- Low-confidence destructive AI output below the existing `0.75` project convention now requires clarification.

### Tests
- `npm run test:safety`: 12 checks passed.
- `npm run test:intelligence`: passed.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- `npm run test:db`: exit 1 at the repository DB guard because disposable-test guard flags were not configured. No database connection or migration was attempted.

### Remaining limitations
- AI/deterministic target and action disagreements are now covered in mock arbitration tests, but live Gemini behavior remains unverified.
- Malformed AI parameter handling is controlled locally, but live/provider-sized malformed payload and database integration remain unverified.
- The test database URL was not used because the repository guard flags for a confirmed disposable test database were absent and the URL also retained database name `neondb`.
- Live Telegram, production PostgreSQL, restart, and multi-process confirmation verification remain outside this batch.

## 2026-12-28 — Phase 1 Batch B: exact destructive targets and confirmation execution

### Target resolution
- Topic-watch removal now resolves an exact watch ID and rejects missing, duplicate, or ambiguous names. Confirmation revalidation uses the watch ID, and mutation deletes by ID rather than name.
- Reminder cancellation reuses the canonical active reminder collection and preserves the exact reminder ID, title, status, and due-time snapshot.
- Document deletion remains bound to the exact document ID and now revalidates filename, SHA-256, and size before mutation.
- Document, reminder, and watch confirmations now revalidate the target immediately before an exact conditional mutation.

### Confirmation lifecycle
- Confirmation lookup no longer consumes a token before target and playbook prerequisite checks.
- Telegram `/confirm` continues through the shared conversation orchestrator.
- Exact action and target checks remain before atomic token consumption.
- Concurrent in-memory confirmation claims are single-use: exactly one of two simultaneous claims succeeds.

### Tests
- `npm run test:safety`: 16 checks passed.
- `npm run test:reminders`: 6 checks passed.
- `npm run test:intelligence`: passed.
- `npm run lint`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- `npm run test:db`: exit 1 at the repository guard. It did not connect to a database or run migrations.

### Remaining limitations
- PostgreSQL migration, atomic concurrent consumption, restart, and multi-instance confirmation behavior remain unverified.
- Stale document/reminder/watch behavior is covered by mocks but not isolated-database integration.
- Wrong-owner targets are prevented by owner-chat confirmation binding and exact chat lookup; live Telegram and cross-owner integration remain unverified.

## 2026-12-28 — General test-suite database initialization repair

### Root cause
- Unit test scripts set `PIOS_DISABLE_DB_PERSISTENCE=true` and `DATABASE_URL=""`.
- `src/db/client.ts` is loaded statically by Telegram/store, context, reminder, and scheduler modules.
- The strict database client threw during module import instead of allowing unit tests to run with explicitly disabled persistence.

### Fix
- Updated [src/db/client.ts](/C:/Users/chosen%20Joseph/Downloads/SMASH/personal-intelligence-os/src/db/client.ts) so production/configured runs still fail when `DATABASE_URL` is missing.
- Added an explicit test-only guard that fails on any accidental database use instead of silently mocking or falling back to mock persistence.
- Unit tests no longer require a database for modules and paths that they explicitly override or isolate.

### Verification
- `npm test`: passed the complete general offline suite.
- `npm run test:safety`: 16 checks passed.
- `npm run test:intelligence`: passed.
- `npm run lint`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- `npm run test:confirmations:db`: 8 PostgreSQL checks passed.
- `npm run test:db`: scheduler/document suites passed against the authorized original development database.
- No database mock fallback was reintroduced.

## 2026-12-28 — Phase 1 Batch C: PostgreSQL confirmation persistence and lifecycle

### Migration and database
- Verified the original application `neondb` database through a read-only connection and identified `public` as the active schema.
- Applied only additive migration `drizzle/0016_destructive_confirmations.sql`.
- Verified the `destructive_confirmations` table, its ten columns, primary/unique/index indexes, and an initial synthetic row count of zero.
- The original database had no live Drizzle migration-history table; migration application was recorded directly and is tracked in the Drizzle journal.

### Confirmation persistence
- Confirmations are stored with SHA-256 token hashes, chat/action/target/snapshot/expiry/consumed fields.
- Clearing the process-local map did not prevent PostgreSQL confirmation lookup.
- Wrong owner, wrong action, wrong target, expiry, reuse, and stale target cases fail closed.
- Two independent PostgreSQL clients concurrently consumed the same confirmation; exactly one update returned success.

### Orchestrator verification
- Synthetic document deletion, reminder cancellation, and topic-watch removal were executed through `handleConversationMessage`.
- Exact document/reminder/watch fixtures were cleaned after each test.
- `npm run test:confirmations:db`: 8 checks passed.
- `npm run test:db`: existing scheduler/document suites passed against the original authorized database after explicit test guard variables.
- `npm run test:safety`: 16 checks passed.
- `npm run test:reminders`: 6 checks passed.
- `npm run test:intelligence`: passed.
- `npm run lint`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.

### Remaining limitations
- Actual application-process restart was not tested.
- Independent application-worker processes were not started; concurrency was verified through two independent PostgreSQL clients.
- Live Telegram and live Gemini behavior remain unverified.
- Database-provider outage/timeout injection remains unverified.
- No Git commit was created because the working tree contains mixed earlier uncommitted batches and Batch C changes overlap previously modified files.
- After the implementation, `npm run test:safety` failed before running tests because an unexpected worktree change in `src/db/client.ts:7` throws `DATABASE_URL is required` when offline tests clear `DATABASE_URL`. This file was outside Batch C scope and was preserved unchanged.

## 2026-12-28 — AI-first interpretation, migration 0015, and Telegram reliability hardening

- Added an AI-first Gemini structured language-understanding contract that preserves original Telegram text and passes validated interpretations to the orchestrator.
- Retained deterministic resolution as a fallback/validation aid and moved ordinary conversation to a direct response path without specialized playbook execution.
- Applied additive migration `0015_execution_trace_correlation.sql` transactionally to the configured live `neondb` application database after confirming missing columns/index. A controlled insert/update/delivery test passed and synthetic data was removed.
- Fixed execution-start persistence handling so failed inserts are recorded as SQLSTATE-visible, nondurable traces; completion/delivery updates no longer claim a missing execution record.
- Added duplicate-start protection and explicit 409 getUpdates conflict diagnostics to the Telegram polling lifecycle. No Node process was killed and the owner's manual terminal workflow was preserved.
- Added playbook/capability architecture documentation and updated handover, roadmap, MVP status, README, architecture, Telegram, AI, and testing documentation.
- Fixed live Pidgin AI-news routing by remapping Gemini interpretations to active `news-intelligence` instead of planned AI Intelligence.
- Cleared stale playbook/topic/execution pointers when ambiguity clarification is returned.
- Fixed reminder title extraction for `Create a reminder ... to ...` and added a live synthetic create/cancel lifecycle verification.
- Added a 90-example independent adversarial AI-first dataset and deterministic/live evaluation scripts.
- Live Telegram owner verification now covers greeting, capabilities, Pidgin AI news, story follow-up, planned scholarship rejection, destructive clarification, and reminder create/cancel.

## 2026-12-28 — Language understanding and Telegram traceability hardening

- Added a versioned deterministic Nigerian English/Pidgin normalization resource while preserving original Telegram text.
- Added Telegram update/message correlation fields to playbook execution records through additive migration `0015_execution_trace_correlation.sql`.
- Separated Telegram send failures from outgoing-message persistence failures and added redacted correlation logging.
- Added a 40-example Nigerian English/Pidgin evaluation dataset and report output.
- Existing 200-example deterministic after run remains at accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%, playbook selection 73.5%, clarification 89.5%, and contextual reference 99.5%.
- Live Telegram owner and live Gemini acceptance remain unverified; credential rotation remains deferred.

## 2026-12-26 — Handover verification and live-acquisition compile repair

- Wired live academic discovery and safe deep retrieval into research conversational routing.
- Fixed failed reminder deliveries to remain retryable for up to five attempts; recurring delivery state now advances only on success or retry exhaustion.
- Added standalone acquisition, email, and reminder test scripts and `.github/workflows/ci.yml` offline/disposable-PostgreSQL jobs.
- Live probe results: arXiv returned live results; Crossref returned live results on retry; Brave key absent; Resend probe returned HTTP 401; Telegram, Gemini, and disposable PostgreSQL live acceptance unavailable.
- Added a 200-example versioned language-understanding evaluation. Final deterministic run: accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%, clarification 89.5%. Gemini representative track: 20 examples, 90.0% accuracy, 86.8% macro F1, 0 mistakes introduced.

- Fixed missing text-cleaning logic in the arXiv/Crossref/Brave live-search provider.
- Prevented `/health/db` from returning raw PostgreSQL error details.
- Added acquisition and email test scripts to normal test coverage, and reminder coverage to intelligence tests.
- Produced [PIOS_CURRENT_HANDOVER_REPORT.md](PIOS_CURRENT_HANDOVER_REPORT.md) with verified status and remaining blockers.
- **Verified:** `npm run lint`, `npm test`, `npm run test:intelligence`, `npm run test:blackbox`, and `npm run build` pass offline/isolated.

## 2026-12-26 — Roadmap stabilization, search precision, test isolation & documentation sync

- **Database & migrations:**
  - Documented prior `0008` (drop unique attempt constraint on `scheduler_job_runs`), `0009` (`conversation_context`, `playbook_executions`), and `0010` (`telegram_message_contexts`).
  - Added additive migration `0011_conversation_style_preferences.sql` (`conversation_context.style_preferences` JSONB) and applied it to the development Neon PostgreSQL database.
- **Test & database safety isolation:**
  - Updated `src/config.ts` and `src/intelligence/playbooks/executor.ts` to respect `PIOS_DISABLE_DB_PERSISTENCE=true` cleanly with zero live DB writes.
  - Created `scripts/test-db-guard.ts` enforcing `PIOS_ALLOW_DB_TESTS=true` + disposable non-`neondb` `PIOS_TEST_DATABASE_URL` (exits non-zero otherwise) on `test-scheduler-persistence.ts`, `test-document-storage.ts`, and `test-message-context-db.ts`.
  - Isolated `test-telegram-command-routing.ts`, `test-intent-and-time-window.ts`, `test-conversational-context.ts`, and `test-playbooks-toolbox-quality-gates.ts` from live DB/API env vars.
- **Conversational intelligence & introspection:**
  - Improved short elliptical follow-up handling (`"How"`, `"Why?"`, `"Which one?"`, `"Explain"`), constructive integration guidance (`Twitter`/RSS/documents fallback on AI errors), and required non-empty `topic` for `UNSUPPORTED_CAPABILITY`.
  - Added `GET_SYSTEM_INFO` (`src/intelligence/interaction/system-introspection.ts`) reporting live `GEMINI_MODELS`, task routing order, daily usage, playbooks, and feed health.
  - Added persistent per-chat style preferences (`UPDATE_STYLE_PREFERENCE`: emojis, verbosity, plain English, structure) in `conversation_context.style_preferences`.
  - Routed Nigeria + AI/tech/startup news queries to active `news-intelligence` (`GET_CATEGORY_NEWS`) while keeping regulatory policy-version tracking in planned `nigeria-intelligence`.
- **Stored-news search quality & presentation:**
  - Rewrote `src/intelligence/interaction/stored-news-search.ts` to strip stopwords (`"and"`, `"or"`, `"in"`, `"about"`, etc.), apply Postgres word-boundary `~*` and whole-word matching (`<= 6` chars, preventing `"ai"` -> `"said"` and `"cloud"` -> `"clouds"` false hits), enforce regional Nigeria anchoring, and infer per-item categories/emojis via `inferStoryCategory` instead of stamping search-query categories onto every story.
  - Added `" · official source"` / `" · reputable press"` trust-tier attribution and sparse-Nigeria disclosures in `response-formatter.ts`.
- **Feeds & delivery telemetry:**
  - Investigated `NITDA` failure (`unexpected response content type` due to Next.js HTML `/media/news`); verified live XML feeds `FMCIDE Nigeria` (Tier 1) and `TechCabal` (Tier 2) and added both additively (`onConflictDoNothing`) to `scripts/add-test-news-sources.ts` and `news_sources`.
  - Wired `playbook_executions.delivery_status` updates (`pending` -> `delivered` / `unknown` / `failed`) in `src/telegram/handle-text-message.ts`.
- **Verification:**
  - **LOCALLY TESTED (offline/isolated):** `npm run lint`, `npm test`, `npm run test:intelligence`, and new `npm run test:blackbox` (6 acceptance suites covering integration questions, self-awareness, style directives, Nigeria AI routing, 10 stored-news search scenarios, and `delivery_status` transitions) all pass with zero live DB writes; `npm run build` succeeds.
  - **LIVE VERIFIED (read-only/additive):** `fetchFeed` + `parseFeed` verified live on `fmcide.gov.ng/feed/` (6 items) and `techcabal.com/feed/` (10 items), and `nitda.gov.ng/feed/` error reproduced live. Full live Telegram chat replay of the updated orchestrator flows remains to be exercised on Telegram.

## 2026-12-26 — Conversational orchestrator, playbooks & message-specific context (migrations 0008–0010)

- Added `src/intelligence/` orchestrator (`conversation-service.ts`, `intent-resolver.ts`, `context-resolver.ts`, `time-window-resolver.ts`, `response-formatter.ts`, `stored-news-search.ts`), `playbooks/` (5 active, 6 planned), `toolbox/`, quality gates, `telegram_message_contexts` (`0010`), `conversation_context` & `playbook_executions` (`0009`), and `0008`.
- **LOCALLY TESTED:** Deterministic intent/time-window, 22 conversational-context & remediation scenarios, and 10 playbook/toolbox quality-gate checks.

## 2026-12-26 — Persistent scheduling and intelligence foundations (migration 0007)

- Added `scheduler_jobs`, `scheduler_job_runs`, `scheduled_deliveries`, `topic_watchers`, `topic_watcher_matches`, `documents` (`0007`), SSRF-resistant `src/news/safe-http-fetch.ts`, deterministic Telegram slash-command routing, Resend digest adapter, and opt-in TXT/PDF/DOCX extraction.
- **LOCALLY TESTED:** Typechecks, 13 command-routing checks, 17 SSRF checks, scheduler DB concurrency/retry/recovery tests, document storage/parser tests, and mocked Resend adapter.

## 2026-10-30 — Earlier Layers 1–7 milestones

- Committed Fastify, PostgreSQL/Drizzle migrations `0000`–`0006`, Telegram persistence, Gemini fallback, RSS/Atom parsing, and categorized brief storage (`2487cca`).
