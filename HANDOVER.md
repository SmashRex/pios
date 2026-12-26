# PIOS Engineering Handover

**Reviewed:** 2026-12-26  
**Runtime mode:** `NODE_ENV=development`, `TELEGRAM_MODE=polling`, PostgreSQL via Drizzle (Neon development DB with additive migrations `0000`–`0011`).

## Status at handover

- **Project:** Private, single-owner (`TELEGRAM_OWNER_CHAT_ID1`), Telegram-first Personal Intelligence OS.
- **Stage:** **MVP Layers 1–10 implemented/stabilized + partial Layer 12**; **Layer 11** (reminders, timezone reminder scheduling, retention/cleanup) remains unimplemented; **V1–V3 (Layers 13–25)** remain planned.
- **Core architecture:**
  - `src/telegram/`: Owner gate, per-chat update serialization, idempotent incoming/outgoing persistence (`telegram_messages`), explicit slash-command routing (`/start`, `/brief`, `/watch`, `/docsearch`, `/docdelete`), and natural-language delegation to the orchestrator.
  - `src/intelligence/`: Deterministic-first intent resolution with AI fallback (`intent-resolver.ts`), durable `conversation_context` & message-specific `telegram_message_contexts` (`context-resolver.ts`), precision word-boundary stored-news search (`stored-news-search.ts`), bounded runtime self-awareness (`system-introspection.ts`), per-chat conversational style preferences (`stylePreferences`), 5 active + 6 planned playbooks (`playbooks/`, `src/intelligence/playbooks/`), and execution/delivery telemetry (`playbook_executions` including `delivery_status` updated on Telegram send outcomes).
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

1. **Owner-approved DB hygiene:** Execute owner-approved SQL to disable broken `NITDA`, drop empty legacy `conversation_contexts`, and purge historical synthetic `chat_id = 4242` rows from `playbook_executions`.
2. **Layer 11 (Reminders & Retention):** Add `reminders` table/migration, register persistent reminder scheduler job handler (`Africa/Lagos` + owner-timezone local recurrence), natural-language/command creation/cancel/list workflows, and configurable message/brief/document retention cleanup jobs.
3. **Layer 12 hardening:** Provision a dedicated disposable PostgreSQL test DB for CI (`npm run test:db`), exercise live Telegram end-to-end smoke checks for style preferences/self-awareness/Nigeria AI news, verify backup/restore and operator scheduler inspection endpoints, and decide document encryption/OCR policy before enabling `DOCUMENTS_ENABLED=true` on sensitive files.
