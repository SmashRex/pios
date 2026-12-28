# PIOS Engineering Handover

## Current engineering handover — 2026-12-28

### Repository state
- **Branch:** `main`
- **HEAD before documentation:** `0ba3626 feat: Add AI-first language understanding evaluation scripts and update related configurations`
- **Working tree:** Source, test, lockfile, and documentation changes are uncommitted.
- **Phase 1 status:** Implementation has been completed locally, but independent verification remains outstanding. It must not be treated as verified or production-ready.
- **Phase 6 status:** Preliminary CI and lockfile preparation is complete; independent verification and final CI acceptance remain outstanding.
- **Next roadmap item:** Do not begin phase 2 until explicitly approved.

### Latest implementation work
- Repaired the stale lockfile and added Node 24 project/CI alignment.
- Added explicit confirmation for document deletion, reminder cancellation, and topic-watch removal.
- Added negation and ambiguous-pronoun blocking.
- Added active-reminder collection filtering and explicit reminder-position extraction.
- Added fail-closed loading, capability, approval, and execution-persistence checks for destructive natural-language orchestration.
- Added independent mocked adversarial safety tests.

### Files changed in the latest implementation session
- `src/safety/destructive-confirmations.ts`
- `src/intelligence/interaction/conversation-service.ts`
- `src/intelligence/interaction/intent-resolver.ts`
- `src/ai/language-understanding.ts`
- `src/reminders/reminder-store.ts`
- `src/documents/store-document.ts`
- `src/telegram/bot.ts`
- `src/intelligence/playbooks/registry.ts`
- `scripts/test-adversarial-destructive-safety.ts`
- `scripts/test-layer11-reminders-retention.ts`
- `scripts/test-telegram-command-routing.ts`
- `package.json`
- `package-lock.json`
- `.nvmrc`

### Tests run
- `npm ci` passed after lockfile repair.
- `npm run lint` passed.
- `npm run test:safety` passed 12 Batch A adversarial checks.
- `npm run test:reminders` passed 6 checks.
- `npm run test:intelligence` passed 59 checks.
- `npm test` passed the complete offline suite.
- `npm run test:blackbox` passed 6 suites.
- `npm run build` passed.
- Existing owner-facing, Gemini, production PostgreSQL, and live Telegram tests were not run.

### Known bugs and unresolved risks
- Confirmations use PostgreSQL-backed storage when database persistence is configured, but migration and atomic-consumption integration remain unverified.
- Offline/mock confirmation state remains process-local and is lost on restart.
- `/confirm` routing now enters the conversation orchestrator, but live Telegram and isolated execution verification remain outstanding.
- A confirmation request can be superseded by restart or database migration state until integration is proven.
- The natural-language confirmation implementation has not been live-Telegram verified.
- Live database capability validation and document/watch existence checks are only partially verified by mocks.
- Phase 2 was not started.

### Issue tracker
Use [PIOS_REMEDIATION_ISSUE_TRACKER.md](PIOS_REMEDIATION_ISSUE_TRACKER.md) for the consolidated seven-phase status.

### Exact next task
Do not begin implementation. The next explicitly approved task is independent Phase 1 verification: isolated PostgreSQL confirmation lifecycle, restart/multi-instance consumption, stale-target injection, and Telegram/command routing with real shared orchestrator dependencies.

## Phase 1 remediation implementation — 2026-12-28

- Added shared negation/mixed-scope destructive protection across deterministic and AI conversion paths.
- Routed Telegram `/confirm` through the conversation orchestrator.
- Added target snapshot revalidation for documents, reminders, and topic watches.
- Added PostgreSQL confirmation schema/migration support and atomic consumption.
- Replaced arbitrary `parseInt` reminder-command target parsing with exact-position or title/query parsing.
- Verified `npm run lint`, `npm run test:safety`, `npm run test:reminders`, `npm run test:intelligence`, `npm test`, `npm run test:blackbox`, and `npm run build`.
- Independent PostgreSQL migration, restart, multi-instance, live Telegram, and live provider verification remain outstanding.
- Phase 1 remains **Implemented, awaiting independent verification**.

## Documentation correction — 2026-12-28

- Restored the exact seven-phase remediation table in [docs/02-roadmap.md](docs/02-roadmap.md).
- Phase 1 remains **Implemented, awaiting independent verification**.
- Phase 6 is recorded as **Preliminary CI preparation completed** for CI/lockfile work.
- Corrected [CHANGELOG.md](CHANGELOG.md), [HANDOVER.md](HANDOVER.md), [PIOS_REMEDIATION_ISSUE_TRACKER.md](PIOS_REMEDIATION_ISSUE_TRACKER.md), and [docs/23-development-status.md](docs/23-development-status.md) to separate implementation status from verification status.
- No application source, test, dependency, configuration, or Git-history files were changed by this documentation correction.
- Exact continuation point: perform only the next explicitly approved Phase 2 or confirmation-state design work; do not begin independent Phase 1 testing in this session.

## Phase 1 Batch A — 2026-12-28

- Added deterministic/AI destructive arbitration.
- Added malformed and oversized AI parameter fallbacks.
- Low-confidence destructive AI interpretations now require clarification.
- Negated, ambiguous, action-conflicting, and target-conflicting destructive decisions cannot create confirmations or invoke capabilities.
- Added mock side-effect tests for AI/deterministic disagreements, malformed parameters, unknown intents, low confidence, matching positive destructive requests, and valid non-destructive AI behaviour.
- Tests passed: `npm run test:safety` (12 checks), `npm run test:intelligence`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:blackbox` (6 suites), and `npm run build`.
- `npm run test:db` exited 1 at the repository guard because the disposable-test guard flags were not configured; no database connection or migration was attempted.
- Live Gemini, live Telegram, isolated PostgreSQL, restart, and multi-process verification remain outstanding.
- Phase 1 remains **Implemented, awaiting independent verification**.
- The next batch is not started; continue only with explicit approval.

## Phase 1 Batch B — 2026-12-28

- Topic-watch removal now uses exact watch IDs and rejects missing or duplicate names.
- Reminder cancellation revalidates exact ID, title, status, and due time before mutation.
- Document deletion revalidates exact ID, filename, SHA-256, and size before mutation.
- Confirmation lookup and target/playbook prerequisite checks now precede atomic confirmation consumption.
- Telegram `/confirm` remains routed through the shared conversation orchestrator.
- Tests passed: `npm run test:safety` (16 checks), `npm run test:reminders`, `npm run test:intelligence`, `npm run lint`, `npm test`, `npm run test:blackbox`, and `npm run build`.
- `npm run test:db` exited 1 at the repository guard and did not connect or migrate.
- Phase 1 remains **Implemented, awaiting independent verification**.
- The next permitted work is Batch C or another explicitly approved Phase 1 verification batch; do not start without approval.

## Phase 1 Batch C — 2026-12-28

- Applied and verified additive migration `0016_destructive_confirmations.sql` in the original authorized development `neondb` database.
- Verified table columns, primary/unique/chat-expiry indexes, and zero remaining synthetic confirmation fixtures.
- `npm run test:confirmations:db`: 8 PostgreSQL checks passed.
- Two independent PostgreSQL clients concurrently consumed the same confirmation; exactly one succeeded.
- Synthetic document, reminder, and topic-watch fixtures were executed through the orchestrator and cleaned exactly.
- `npm run test:db`: scheduler/document suites passed against the original authorized database.
- Live application restart, separate workers, live Telegram, Gemini, and provider-failure behavior remain unverified.
- No commit was created because the working tree contains mixed earlier batches and Batch C changes overlap previously modified files.
- Phase 1 remains **Implemented, awaiting independent verification**.

## General test-suite database-client repair — 2026-12-28

- Root cause: unit scripts set persistence-disabled test mode, while modules statically import `src/db/client.ts`.
- [src/db/client.ts](/C:/Users/chosen%20Joseph/Downloads/SMASH/personal-intelligence-os/src/db/client.ts) now retains fail-fast production behavior and uses an explicit test-only fail-on-use guard for persistence-disabled unit tests.
- It does not provide mock persistence, and no unit test or production path silently falls back to an empty database.
- `npm test` passed the complete general suite.
- `npm run test:safety`, `npm run test:intelligence`, `npm run lint`, `npm run test:blackbox`, and `npm run build` passed after the repair.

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

- **Strict DB isolation for automated tests:** Offline commands disable live DB persistence and external keys. DB-mutating scripts require explicit guard variables and positive target identification. The original application database may be used only under the explicit authorized development/test scope described for Batch C; no new database or migration may be assumed safe.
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
