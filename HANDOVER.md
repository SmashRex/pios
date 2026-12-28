# PIOS Engineering Handover

## Latest architecture update — 2026-12-28

- Incoming natural-language text is sent through an AI-first structured interpretation stage before the orchestrator. Gemini availability is checked, the structured Zod contract is validated, and the deterministic resolver remains a fallback and backend validation aid.
- Ordinary conversation now bypasses specialized playbook execution. News, document, reminder, watch, and research workflows retain their registered playbook routing.
- Playbook architecture is documented in [PLAYBOOKS_AND_CAPABILITIES.md](docs/architecture/PLAYBOOKS_AND_CAPABILITIES.md).
- Migration `0015_execution_trace_correlation.sql` was applied to the configured `neondb` application database after confirming all six columns and the Telegram correlation index were missing. A live controlled insert/update/delivery test passed and the synthetic row was deleted.
- The live database has no discovered Drizzle migration history table, so the migration was applied transactionally as additive SQL. Repository migration history reconciliation remains pending rather than being falsified.
- The failed execution-start persistence issue is now distinguished at runtime: start persistence failures set `durablyRecorded=false`, are emitted with SQLSTATE/detail, and completion/delivery updates do not claim a durable execution record.
- Telegram startup now prevents duplicate polling starts within the same Node process and classifies 409 getUpdates conflicts as a competing-poller condition; it does not terminate processes or change webhooks.
- Telegram process inspection found both `npm run dev`/tsx watch and the application child process in the environment. The owner/manual terminal workflow must remain authoritative; no process was killed.
- Live Telegram owner testing verified greeting, capability introspection, Pidgin AI news, first-story follow-up, scholarship planned-capability rejection, destructive-delete clarification, and reminder create/cancel.
- Live AI-news routing initially resolved to planned `ai-intelligence` and was corrected to active `news-intelligence` by backend interpretation validation.
- Gemini live provider failures observed in owner testing included HTTP 503, invalid structured output, timeout, and later free-tier quota exhaustion.

**Latest review:** 2026-12-27
**Current implementation evidence:** `PIOS_CURRENT_HANDOVER_REPORT.md`

**Reviewed:** 2026-12-27
**Runtime mode:** `NODE_ENV=development`, `TELEGRAM_MODE=polling`, PostgreSQL via Drizzle (additive migrations `0000`–`0014`).

## Status at handover

- **Project:** Private, single-owner (`TELEGRAM_OWNER_CHAT_ID1`), Telegram-first Personal Intelligence OS.
- **Stage:** **MVP Layers 1–12 have implementation coverage**. Layer 11 reminders and retention are implemented in code and offline-tested but still require isolated PostgreSQL/live acceptance verification. V1–V3 (Layers 13–25) remain planned.
- **Latest verification:** 6 active / 6 planned playbooks; arXiv live discovery verified; Crossref live discovery verified on retry; Brave unavailable; live Resend probe returned 401. Actual Telegram acceptance is in progress: the owner's later terminal run answered a greeting, created a persisted watcher from a misspelled topic, and honestly declined an unsupported request after logs showed DNS/network failures and PostgreSQL timeouts. A token-help question received an unrelated runtime overview; earlier story, watch and inbound-persistence failures remain. See [PIOS Telegram Owner Acceptance Report](PIOS_TELEGRAM_OWNER_ACCEPTANCE_REPORT.md).
- **Credential status:** `DEFERRED: OWNER ACTION REQUIRED`. The exposed credential remains unsafe, but rotation is deferred by the owner and does not block unrelated engineering work. Preserve current credentials and polling process; the logging redaction follow-up is pending an owner-approved restart. The listener remained at the last process check, but the latest local health request failed; verify sustained DB connectivity/inbound persistence before calling the runtime stable.
- **Language evaluation:** 200-example baseline/final deterministic run; final accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%, clarification accuracy 89.5%. Gemini representative subset: 20 examples, 90.0% accuracy, 86.8% macro F1.
- **Core architecture:**
  - `src/telegram/`: Owner gate, per-chat update serialization, idempotent incoming/outgoing persistence (`telegram_messages`), explicit slash-command routing (`/start`, `/brief`, `/watch`, `/docsearch`, `/docdelete`), and natural-language delegation to the orchestrator.
  - `src/intelligence/`: Deterministic-first intent resolution with AI fallback (`intent-resolver.ts`), durable `conversation_context` & message-specific `telegram_message_contexts` (`context-resolver.ts`), precision word-boundary stored-news search (`stored-news-search.ts`), bounded runtime self-awareness (`system-introspection.ts`), per-chat conversational style preferences (`stylePreferences`), 6 active + 6 planned playbooks (`playbooks/`, `src/intelligence/playbooks/`), and execution/delivery telemetry (`playbook_executions` including `delivery_status` updated on Telegram send outcomes).
  - `src/news/` & `src/scheduler/`: SSRF-resistant feed/article HTTP boundary (`safe-http-fetch.ts`), PostgreSQL `FOR UPDATE SKIP LOCKED` job runner (`collect_news`, `daily_brief`) with lease expiration recovery, literal keyword `topic_watchers`, and optional Resend digest delivery.
  - `src/documents/`: Opt-in (`DOCUMENTS_ENABLED`) TXT/PDF/DOCX text extraction, SHA-256 deduplication, phrase search, and UUID deletion.

## Verified test & safety posture

- **Strict DB isolation for automated tests:** `npm test`, `npm run test:intelligence`, and `npm run test:blackbox` unconditionally disable live DB persistence (`PIOS_DISABLE_DB_PERSISTENCE=true`) and external AI/Telegram keys before loading modules. DB-mutating scripts (`test:db`, `test-message-context-db.ts`) fail closed via `scripts/test-db-guard.ts` unless `PIOS_ALLOW_DB_TESTS=true` AND an explicit disposable `PIOS_TEST_DATABASE_URL` (non-`neondb`) are supplied.
- **Feed coverage note:** `NITDA` (`https://nitda.gov.ng/feed/`) fails upstream (`unexpected response content type` because NITDA migrated to Next.js HTML `/media/news`). Verified live replacements `FMCIDE Nigeria` (`https://fmcide.gov.ng/feed/`, Tier 1 official) and `TechCabal` (`https://techcabal.com/feed/`, Tier 2 press) were added additively to `news_sources` (`onConflictDoNothing`). Disabling `NITDA` and removing legacy synthetic `chat_id = 4242` rows or the unused `conversation_contexts` table remain gated behind explicit owner SQL approval.

## First files to read

1. [README.md](README.md) and [development status](docs/23-development-status.md)
2. `src/index.ts`, `src/config.ts`, `src/db/schema.ts`, `drizzle/`
3. `src/telegram/bot.ts`, `src/telegram/handle-text-message.ts`
4. `src/intelligence/interaction/conversation-service.ts`, `intent-resolver.ts`, `stored-news-search.ts`, `context-resolver.ts`, `response-formatter.ts`, `system-introspection.ts`
5. `src/news/safe-http-fetch.ts`, `src/scheduler/worker.ts`

## Next engineering work (MVP completion order)

1. **Preserve current Telegram testing runtime:** Do not rotate credentials, modify secrets, restart, or interrupt polling for credential-related reasons. Rotation remains `DEFERRED: OWNER ACTION REQUIRED`; do not claim the incident resolved. See the exact priority and logging audit in [PIOS Telegram Owner Acceptance Report](PIOS_TELEGRAM_OWNER_ACCEPTANCE_REPORT.md).
2. **Telegram acceptance blocker:** Verify sustained PostgreSQL connectivity and inbound persistence in a bounded owner acceptance session. The owner run logged DNS failures and pool timeouts, then later completed turns and persisted a watcher; this suggests an intermittent network/DNS event, not a confirmed schema defect.
3. **Logging redaction:** The grammY runner and bot error handler can emit raw credential-bearing errors. Queue sanitized structured logging and a regression test for an owner-approved restart; do not modify watched source while preserving the active poller.
4. **Owner-approved DB hygiene:** Produce and execute a separate reversible plan to disable broken `NITDA`, drop empty legacy `conversation_contexts`, and purge historical synthetic `chat_id = 4242` rows.
5. **Layer 11 live verification:** Verify reminder persistence, retry/recovery, duplicate delivery prevention, and retention execution against a disposable PostgreSQL database.
6. **Layer 12 hardening:** Provision a dedicated disposable PostgreSQL test DB for CI (`npm run test:db`), continue live Telegram/Resend/web-search acceptance, verify backup/restore and operator scheduler inspection, and decide document encryption/OCR policy before enabling `DOCUMENTS_ENABLED=true`.
