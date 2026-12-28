# System Architecture

## Current architecture (VERIFIED IN CODE)

```text
Telegram ──long polling (TELEGRAM_MODE=polling) OR webhook POST──> Grammy bot
  ├─ owner chat gate (TELEGRAM_OWNER_CHAT_ID1)
  ├─ FIFO per-chat serialization (@grammyjs/runner) + overlap tracking
  ├─ idempotent message store (telegram_messages, update_id & (chat_id, message_id) unique)
  ├─ explicit slash commands (routed BEFORE natural language):
  │    ├─ /start
  │    ├─ /brief [hours] ──> PostgreSQL stored news + Gemini selection
  │    ├─ /watch add|list|remove ──> PostgreSQL topic_watchers
  │    └─ /docsearch, /docdelete, uploads ──> bounded doc extraction/search
  └─ natural-language text & replies ──> AI language-understanding + src/intelligence/ orchestrator:
       ├─ preserve original text
       ├─ Gemini-first structured interpretation (Zod validated)
       ├─ bounded persisted context for references and prior meaning
       ├─ deterministic resolver and strict backend policy as fallback/validation
       ├─ ordinary conversation bypasses specialized execution
       ├─ playbook resolver & registry (6 active, 6 planned) + quality gates
       ├─ execution audit ledger (playbook_executions + Telegram delivery_status updates)
       └─ response formatter (clean Unicode, per-item emoji/trust badge, style preferences)

Fastify ──> /health, /health/db, conditional /webhooks/telegram
PostgreSQL (migrations 0000–0014) <── persistent scheduler (FOR UPDATE SKIP LOCKED)
  ├─ periodic due-feed collection + topic watcher evaluation (collect_news)
  └─ daily Africa/Lagos brief (daily_brief) ──> Telegram / optional Resend
Gemini Developer API <── task-routed Gemini REST adapter (GEMINI_API_KEY1)
RSS/Atom feeds ──> SSRF-resistant fetch/parse/dedup ──> PostgreSQL news_sources / news_items
```

`src/index.ts` validates configuration, seeds idempotent recurring scheduler jobs (`collect_news`, `daily_brief`, `weekly_digest`, `deliver_reminders`, `run_retention_cleanup`), starts Fastify on `0.0.0.0:${PORT}`, starts the in-process scheduler worker, and launches the Grammy runner when `TELEGRAM_MODE=polling`. In webhook mode Fastify registers `POST /webhooks/telegram` with secret-token verification (Telegram `setWebhook` is not invoked automatically).

## Modules and boundaries

- `src/server.ts`: Fastify health (`/health`, `/health/db`) and conditional Telegram webhook routes.
- `src/telegram/`: owner authorization middleware, per-chat serialization, duplicate protection, slash commands, reply resolution (`find-what-a-reply-refers-to.ts`), and `handle-text-message.ts` (orchestrator wiring + `delivery_status` telemetry).
- `src/intelligence/interaction/`:
  - `intent-contract.ts`, `intent-resolver.ts`, `time-window-resolver.ts`
  - `context-resolver.ts` (`conversation_context`, `telegram_message_contexts`, style preferences)
  - `stored-news-search.ts` (stopword removal, word-boundary regex/SQL filtering, regional Nigeria anchoring, `inferStoryCategory`)
  - `system-introspection.ts` (`GET_SYSTEM_INFO` bounded runtime self-awareness)
  - `response-formatter.ts` (clean Telegram HTML, trust-tier badges, style preference application)
  - `conversation-service.ts` (orchestrator pipeline + execution telemetry)
- `src/intelligence/playbooks/` & `playbooks/` & `toolbox/`: declarative playbook frontmatter loader, registry (6 active, 6 planned), quality gates, and approved toolbox manifest.
- `src/brief/`: daily brief selection, reuse, persistence (`briefs`, `brief_items`), and article explanation.
- `src/news/`: RSS/Atom/RDF parser, HTML entity cleanup, SSRF-resistant HTTP boundary (`safe-http-fetch.ts`), feed scheduler check, and literal topic watchers.
- `src/ai/`: Gemini REST adapter, `GEMINI_MODELS`, task-based model selection, daily usage tracking, and prompt loader (`prompts/`).
- `src/scheduler/`: PostgreSQL `FOR UPDATE SKIP LOCKED` claims, lease heartbeats, expired-lease recovery, exponential backoff retries, `scheduler_job_runs`, and at-most-once `scheduled_deliveries`.
- `src/documents/`, `src/email/`: opt-in (`DOCUMENTS_ENABLED`) TXT/PDF/DOCX extraction and search; optional Resend plain-text delivery.
- `src/db/`: `pg` pool (`DATABASE_URL`) and Drizzle schema for scheduler, reminders, retention, email, acquisition, Telegram, news, documents, and intelligence context.
