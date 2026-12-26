# PIOS 25-Layer Roadmap

Original phase groupings (MVP L1–12, V1 L13–19, V2 L20–24, V3 L25) remain intact. **PLANNED** scope is not current implementation; planned domain playbooks fail closed with explicit capability disclosures.

## MVP — Layers 1–12

| # | Layer | Objective and expected functionality | Dependencies / data / integrations | Acceptance criteria | Current status |
|---:|---|---|---|---|---|
| 1 | Foundation: Fastify, configuration and logging | Reliable startup, validated config, logging, health endpoints, graceful shutdown. | Node/TypeScript, Fastify, Zod, Pino. | Invalid config fails without leaking values; health checks and graceful shutdown tested. | **IMPLEMENTED; locally & live verified (`/health`, `polling`)** |
| 2 | Database: PostgreSQL, Drizzle and migrations | Durable schema, reproducible migrations (`0000`–`0011`), ownership and backup plan. | PostgreSQL, Drizzle, migration journal. | Fresh isolated DB migrates; constraints, guardrails, and backup/restore verified. | **IMPLEMENTED (17 tables, `0000`–`0011` applied); backup/restore & disposable CI DB remaining** |
| 3 | Telegram I/O | Owner-gated I/O (`TELEGRAM_OWNER_CHAT_ID1`), polling/webhook, duplicate suppression, delivery status telemetry. | Grammy, owner identity, message persistence. | Owner gate, duplicate guard, webhook secret, slash routing, and `delivery_status` updates pass. | **IMPLEMENTED; locally & live polling verified (webhook TLS external)** |
| 4 | Memory: messages/entities & conversation context | Resolve explicit replies, preserve entity/message context (`telegram_message_contexts`) and style preferences (`conversation_context`). | `telegram_messages`, `telegram_message_entity_links`, `conversation_context`, `telegram_message_contexts`. | Explicit replies, FIFO chat concurrency, restart recovery, and style persistence tested. | **IMPLEMENTED for conversational/news/doc context; long-term profile memory & retention remaining** |
| 5 | AI layer: provider abstraction, Gemini, prompts & orchestrator | Task-based Gemini adapter (`GEMINI_API_KEY1`), deterministic-first intent resolver, active/planned playbook registry, programmatic quality gates. | `src/ai/`, `src/intelligence/`, `prompts/`, `playbooks/`, `toolbox/`. | Task routing, schema validation, quality gates, and honest unsupported-feature degradation tested. | **IMPLEMENTED (Gemini adapter & orchestrator); RPM enforcement & multi-provider switch remaining** |
| 6 | Research engine: sources, collection, deduplication and evidence | Collect attributable RSS/Atom feeds via SSRF boundary and match stored news precisely. | `news_sources`, `news_items`, `safe-http-fetch.ts`, `stored-news-search.ts`. | SSRF checks, canonical dedup, word-boundary search ranking, and feed health verified. | **PARTIALLY IMPLEMENTED; RSS/Atom + word-boundary search working (`FMCIDE`/`TechCabal` added); semantic dedup & claim-level evidence remaining** |
| 7 | Intelligence briefs: daily briefs and topic watchers | On-demand/scheduled stored-news briefs, contextual follow-ups/links, and literal topic watchers. | News items, Gemini brief selection, Telegram, scheduler. | Brief reuse, numbered story follow-ups, canonical URL lookup, and watcher commands verified. | **IMPLEMENTED for stored-news briefs & literal watches; scheduled watcher delivery verification pending fresh post-watch matches** |
| 8 | Scheduler: persistent jobs, retries and background tasks | Durable time-based jobs (`collect_news`, `daily_brief`) with PostgreSQL leases, `SKIP LOCKED`, retries, run history. | `scheduler_jobs`, `scheduler_job_runs`, `scheduled_deliveries`. | Concurrency, retries, lease-expiration recovery, and `Africa/Lagos` daily recurrence verified. | **IMPLEMENTED; in-process worker + lease recovery verified live; operator retry/cancel UI remaining** |
| 9 | Email: Resend and email digests | Optional owner-approved email delivery of briefs. | Resend HTTP adapter, optional config. | Idempotent adapter request and safe disable behavior tested with mocked HTTP. | **PARTIALLY IMPLEMENTED; mocked transport verified, live email delivery untested** |
| 10 | Documents: uploads, extraction and search | Secure opt-in (`DOCUMENTS_ENABLED`) TXT/PDF/DOCX ingestion, SHA-256 dedup, phrase search, UUID deletion. | `documents`, PDF/DOCX parsers, Telegram file downloader. | Type/size/spoof rejection, extraction, DB storage/search/delete pass tests. | **PARTIALLY IMPLEMENTED; disabled by default; encryption, OCR & malware scan remaining** |
| 11 | Reminders, retention and cleanup | Persistent reminders (`Africa/Lagos`/owner TZ) and data lifecycle retention/cleanup jobs. | Scheduler, reminder schema/handlers, retention policies. | Due reminders survive restart; edit/cancel/delete and automated retention cleanup pass. | **NOT IMPLEMENTED; PLANNED (highest priority remaining MVP gap)** |
| 12 | Hardening: testing, security and deployment | Test isolation, CI gates, SSRF boundary, telemetry, DB hygiene, backup/restore, deployment runbook. | `test-db-guard.ts`, offline/black-box suites, security controls. | Zero-live-DB unit/black-box gates pass; disposable CI DB, DB hygiene & deployment pending. | **PARTIALLY IMPLEMENTED; test isolation & black-box acceptance complete; CI DB, DB cleanup & prod runbook remaining** |

## Remaining MVP Completion Plan (Layers 1–12 before V1)

1. **Owner-approved DB hygiene:** Disable dead `NITDA` source (`https://nitda.gov.ng/feed/`), drop unused empty `conversation_contexts` table, and clean legacy synthetic `chat_id = 4242` `playbook_executions` rows.
2. **Layer 11 implementation (Reminders & Retention):**
   - Schema/migration for `reminders` (due timestamp, owner timezone, recurrence, idempotent delivery key, status) and configurable retention windows.
   - Register persistent `deliver_reminders` and `run_retention_cleanup` handlers in `src/scheduler/jobs.ts`.
   - Implement active `reminder-management` intent/playbook/slash commands (`/remind`, list/cancel/snooze) and isolated DB tests.
3. **Layer 6 & 7 operational hardening:** Enforce Gemini per-minute (RPM) tracking alongside daily quotas; add `playbook_executions` inspection summary or `/system` stats; verify live `topic_watcher_matches` triggering cleanly on fresh Nigeria/AI feed cycles.
4. **Layer 12 release readiness:** Dedicated disposable PostgreSQL URL for `npm run test:db` in CI, backup/restore rehearsal, live end-to-end Telegram acceptance check on latest changes, and document encryption/OCR policy review.

## V1 — Career Intelligence, Layers 13–19 (NOT IMPLEMENTED; PLANNED)

| # | Layer | Objective and expected functionality | Current status |
|---:|---|---|---|
| 13 | Career Profile | Owner-approved master profile evidence store with provenance/history. | **NOT IMPLEMENTED; PLANNED** |
| 14 | GitHub integration + CV health check | Read-only repo/CV evidence assessment without claim invention. | **NOT IMPLEMENTED; PLANNED** |
| 15 | Job Sources | Poll/normalize/deduplicate job boards. | **NOT IMPLEMENTED; PLANNED** |
| 16 | Job Matching | Evidence-backed requirement/gap comparison. | **NOT IMPLEMENTED; PLANNED** |
| 17 | CV Intelligence | Evidence-traced tailored DOCX/PDF generation with owner approval. | **NOT IMPLEMENTED; PLANNED** |
| 18 | Application Tracker | Track applications, status, and idempotent follow-up reminders. | **NOT IMPLEMENTED; PLANNED** |
| 19 | Scholarship Intelligence | Official-page-verified scholarship discovery & eligibility checks (`scholarship-intelligence` playbook fails closed). | **NOT IMPLEMENTED; PLANNED** |

## V2 — Advanced Intelligence, Layers 20–24 (PLANNED)

| # | Layer | Objective and expected functionality | Current status |
|---:|---|---|---|
| 20 | Nigeria Intelligence | Policy version history, draft vs enacted status diffing for NITDA/FMCIDE/NDPC/CBN/NCC (`nigeria-intelligence` playbook fails closed for versioning; current Nigerian AI/tech news queries route to active `news-intelligence`). | **NEWS ROUTED TO ACTIVE SEARCH; POLICY DIFFING PLANNED** |
| 21 | Research Library | External paper discovery, DOI resolution, indexed passages (`research-library` planned; active `research-methodology` discloses stored-only evidence). | **NOT IMPLEMENTED; PLANNED** |
| 22 | Opportunity Radar | Goal-linked grants/projects/competitions discovery. | **SCAFFOLDED; PLANNED** |
| 23 | LinkedIn Intelligence | Compliant optional integration pending platform decision. | **NOT IMPLEMENTED; PLANNED** |
| 24 | Action Intelligence | Prioritized weekly review and evidence-linked action queue. | **NOT IMPLEMENTED; PLANNED** |

## V3 — Layer 25 (NOT IMPLEMENTED; PLANNED)

| # | Layer | Objective and expected functionality | Current status |
|---:|---|---|---|
| 25 | Proactive Intelligence and Autonomy | Bounded event-driven planning with explicit approval gates, budgets, undo, and audit trail. | **NOT IMPLEMENTED; PLANNED** |
