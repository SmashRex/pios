# Changelog

This summarizes repository changes, migrations, and the exact verification scope (offline unit/black-box, isolated DB, or live probe) for each milestone.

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
