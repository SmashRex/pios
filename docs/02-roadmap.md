# PIOS 25-Layer Roadmap

Original phase groupings (MVP L1–12, V1 L13–19, V2 L20–24, V3 L25) remain intact. **PLANNED** scope is not current implementation; planned domain playbooks fail closed with explicit capability disclosures.

## Remediation roadmap status — 2026-12-28

| Phase | Focus | Status |
|---|---|---|
| 0 | Baseline inspection | Completed |
| 1 | Prevent unintended actions | Implemented, awaiting independent verification |
| 2 | Repair AI contract | Not started |
| 3 | Repair context and conversation state | Not started |
| 4 | Repair reminders | Not started |
| 5 | Enforce playbook architecture | Not started |
| 6 | Independent verification and CI | Preliminary CI preparation completed |
| 7 | Security and operational reliability | Not started |

The Phase 6 CI and lockfile preparation is independent of the destructive-action implementation scope of Phase 1.

## MVP — Layers 1–12

| # | Layer | Objective and expected functionality | Dependencies / data / integrations | Acceptance criteria | Current status |
|---:|---|---|---|---|---|
| 1 | Foundation: Fastify, configuration and logging | Reliable startup, validated config, logging, health endpoints, graceful shutdown. | Node/TypeScript, Fastify, Zod, Pino. | Invalid config fails without leaking values; health checks and graceful shutdown tested. | **IMPLEMENTED; locally & live verified (`/health`, `polling`)** |
| 2 | Database: PostgreSQL, Drizzle and migrations | Durable schema, reproducible migrations (`0000`–`0015`), ownership and backup plan. | PostgreSQL, Drizzle, migration journal. | Migration `0015` was applied and queried live; controlled insert/update/delivery passed and synthetic data was deleted. A Drizzle migration-history table was not found, and backup/restore & disposable CI DB remain outstanding. | **PARTIALLY VERIFIED; migration applied, history reconciliation/backup outstanding** |
| 3 | Telegram I/O | Owner-gated I/O (`TELEGRAM_OWNER_CHAT_ID1`), polling/webhook, duplicate suppression, delivery status telemetry. | Grammy, owner identity, message persistence. | The app prevents duplicate polling starts in one process and handles 409 polling conflicts explicitly. Live owner acceptance remains unverified; credential rotation is `DEFERRED: OWNER ACTION REQUIRED`. | **IMPLEMENTED IN CODE; LIVE OWNER ACCEPTANCE UNVERIFIED** |
| 4 | Memory: messages/entities & conversation context | Resolve explicit replies, preserve entity/message context (`telegram_message_contexts`) and style preferences (`conversation_context`). | `telegram_messages`, `telegram_message_entity_links`, `conversation_context`, `telegram_message_contexts`. | Explicit replies, FIFO chat concurrency, restart recovery, and style persistence tested. | **IMPLEMENTED for conversational/news/doc context; long-term profile memory & retention remaining** |
| 5 | AI layer: provider abstraction, Gemini, prompts & orchestrator | AI-first structured interpretation (`GEMINI_API_KEY1`), deterministic fallback/validation, active/planned playbook registry, programmatic quality gates. | `src/ai/`, `src/intelligence/`, `prompts/`, `playbooks/`, `toolbox/`. | Zod interpretation code and direct ordinary-conversation routing are implemented; live Gemini interpretation and RPM enforcement remain unverified. | **IMPLEMENTED IN CODE; LIVE AI & RPM UNVERIFIED** |
| 6 | Research engine: sources, collection, deduplication and evidence | Collect attributable RSS/Atom feeds and support stored, academic live, optional web live, and safe deep retrieval. | `news_sources`, `news_items`, acquisition providers, safe HTTP boundary. | Offline search/SSRF tests pass; arXiv/Crossref live probes and live feed watcher delivery remain separately evidenced. | **PARTIALLY IMPLEMENTED** |
| 7 | Intelligence briefs: daily briefs and topic watchers | On-demand/scheduled stored-news briefs, contextual follow-ups/links, and literal topic watchers. | News items, Gemini brief selection, Telegram, scheduler. | An owner-sent misspelled topic created a persisted literal watcher; the correctly spelled earlier request still returned an unassociated brief. Contextual story follow-up was unanswered; fresh article-to-watcher delivery remains unverified. | **IMPLEMENTED IN CODE; LIVE ACCEPTANCE FAILED / INCOMPLETE** |
| 8 | Scheduler: persistent jobs, retries and background tasks | Durable time-based jobs with PostgreSQL leases, `SKIP LOCKED`, retries, run history. | `scheduler_jobs`, `scheduler_job_runs`, `scheduled_deliveries`. | Offline/in-memory behavior and historical live telemetry exist; disposable PostgreSQL recovery is not currently run. | **PARTIALLY IMPLEMENTED** |
| 9 | Email: Resend and email digests | Optional owner-approved email delivery of briefs and alerts. | Resend adapter, preferences, delivery ledger. | Mocked tests pass; configured live credential probe returned HTTP 401 and no sender/domain verification or delivery was proven. | **UNVERIFIED** |
| 10 | Documents: uploads, extraction and search | Secure opt-in (`DOCUMENTS_ENABLED`) TXT/PDF/DOCX ingestion, SHA-256 dedup, phrase search, UUID deletion. | `documents`, PDF/DOCX parsers, Telegram file downloader. | Type/size/spoof rejection, extraction, DB storage/search/delete pass tests. | **PARTIALLY IMPLEMENTED; disabled by default; encryption, OCR & malware scan remaining** |
| 11 | Reminders, retention and cleanup | Persistent reminders (`Africa/Lagos`/owner TZ) and data lifecycle retention/cleanup jobs. | Scheduler, reminder schema/handlers, retention policies. | Offline create/list/edit/cancel/complete/recurrence/retry tests pass; disposable PostgreSQL/live Telegram delivery remain unverified. | **PARTIALLY IMPLEMENTED** |
| 12 | Hardening: testing, security and deployment | Test isolation, CI gates, SSRF boundary, telemetry, DB hygiene, backup/restore, deployment runbook. | `test-db-guard.ts`, offline/black-box suites, CI workflow. | Offline safety and lint/build pass; live Telegram acceptance is underway after intermittent DNS/database failures. Credential rotation is `DEFERRED: OWNER ACTION REQUIRED`; add redacted polling-error logging and regression coverage at an owner-approved restart. Disposable PostgreSQL, backup/restore rehearsal, and production deployment remain outstanding. | **PARTIALLY IMPLEMENTED** |

## Remaining MVP Completion Plan (Layers 1–12 before V1)

1. **Owner-approved DB hygiene:** Prepare a separate reversible cleanup plan for dead `NITDA`, legacy `conversation_contexts`, and synthetic `chat_id = 4242` rows.
2. **Layer 11 live verification:** Run isolated PostgreSQL tests for reminder restart recovery, recurrence, cancellation, retry, and duplicate delivery; verify retention policies execute only within approved boundaries.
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

## FUTURE INTELLIGENCE EXPANSION BACKLOG

- Advanced Google News and broad web-search discovery.
- Automated sitemap/publisher discovery and static/dynamic crawling.
- Crawlee/Playwright/browser automation, distributed workers, and adaptive collection frequencies.
- Reddit, YouTube, TikTok and other authorized social-platform intelligence.
- Semantic deduplication, event clustering, named-entity/relation extraction, claim evidence, and independent verification.
- Cross-source contradiction detection, historical source accuracy, trend detection, and personal relevance learning.
- MCP/external-agent interfaces and structured intelligence export.
- Monitoring dashboards, approval-gated proactive research, and autonomous event-driven workflows.

Each deferred capability requires a separate design decision covering dependencies, licensing/API terms, security, cost, owner approval, and verification. These items are preserved as future work and must not be reported as implemented.
