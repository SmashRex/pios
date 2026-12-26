# PIOS 25-Layer Roadmap

The original phase grouping and layer names are preserved. **PLANNED** scope is not current implementation. Current code through Layer 7 is partial and not wholly runtime verified. See [dependencies](#cross-layer-dependencies) and the [status legend](23-development-status.md).

## MVP — Layers 1–12

| # | Layer | Objective and expected functionality | Dependencies / data / integrations | Acceptance criteria | Current status |
|---:|---|---|---|---|---|
| 1 | Foundation: Fastify, configuration and logging | Reliable process startup, validated config, request/error logging, health and shutdown. | Node/TypeScript, Fastify, Zod, Pino. | Invalid config fails without leaking values; health behavior and graceful shutdown tested. | **PARTIALLY IMPLEMENTED; shutdown path added, production lifecycle NOT RUNTIME VERIFIED** |
| 2 | Database: PostgreSQL, Drizzle and migrations | Durable schema, reproducible migrations, ownership and backup plan. | PostgreSQL, Drizzle, migration journal. | Fresh isolated DB migrates; constraints/rollback and restore procedure verified. | **PARTIALLY IMPLEMENTED; additive 0007 applied to owner-confirmed dev/test DB; no backup/restore verification** |
| 3 | Telegram I/O | Owner-gated incoming/outgoing messages, polling/webhook, safe duplicate handling. | Grammy, owner identity, message persistence. | Local tests for owner gate, duplicate update, webhook secret and outgoing persistence. | **PARTIALLY IMPLEMENTED; routing/owner/duplicate/document tests pass; live new commands NOT RUNTIME VERIFIED** |
| 4 | Memory: messages/entities | Resolve replies and preserve useful entity context. | Telegram messages, entity links; future profile/memory entities. | Reply context is correct, owner-scoped, retained/deleted by policy. | **PARTIALLY IMPLEMENTED** |
| 5 | AI layer: provider abstraction, Gemini, prompts | Provider-independent task API, model catalogue/policy, validated prompts/results. | Provider adapters, capability metadata, usage controls. | Features request tasks/capabilities; provider switch needs no feature rewrite; schema failures handled. | **PARTIALLY IMPLEMENTED; explicit Gemini task preferences added; still Gemini-only and quota policy incomplete** |
| 6 | Research engine: sources, collection, deduplication and evidence | Collect attributable sources and preserve evidence/provenance. | Sources/items and eventual evidence records; RSS/Atom/web integrations. | Repeatable fetch, canonical/semantic dedup tests, edits tracked, source evidence retained. | **PARTIALLY IMPLEMENTED; scheduled RSS/Atom collection and keyword matching; no claim-level verification or semantic dedup** |
| 7 | Intelligence briefs: daily briefs and topic watchers | On-demand/scheduled evidence-backed briefs and subscriptions. | News items, owner interests, AI, Telegram; scheduler from L8. | Brief references source evidence; schedules/reuse are idempotent; watchers can be managed. | **PARTIALLY IMPLEMENTED; scheduled stored-news briefs and owner-managed keyword watches; no live search or claim verification** |
| 8 | Scheduler: persistent jobs, retries and background tasks | Durable and recoverable time-based work. | Jobs/attempts/leases, PostgreSQL, worker process. | Restart recovery, concurrent claim safety, retry caps, timezone and failure visibility tested. | **PARTIALLY IMPLEMENTED; PostgreSQL leases, SKIP LOCKED claims, bounded retries, run history, recurrence and shutdown; one in-process worker** |
| 9 | Email: Resend and email digests | Optional owner-approved email delivery of briefs. | Resend provider, delivery preferences and templates. | Verified recipient, retry/idempotency, unsubscribe/disable and preview tests. | **PARTIALLY IMPLEMENTED; optional Resend plain-text delivery/outbox; credentials/recipient and live delivery not verified** |
| 10 | Documents: uploads, extraction and search | Securely ingest, index and retrieve owner documents. | Document metadata, private storage, parser/OCR, search. | Type/size validation, malware/content risks, deletion and retrieval tested. | **PARTIALLY IMPLEMENTED; owner-only TXT/text-PDF/DOCX extraction, DB text search and deletion; disabled by default, no OCR/encryption** |
| 11 | Reminders, retention and cleanup | Persistent reminders and data lifecycle enforcement. | Jobs, reminder/retention schema, timezone rules. | Due reminders survive restart; edits/cancel/deletion and retention tests pass. | **NOT IMPLEMENTED; PLANNED** |
| 12 | Hardening: testing, security and deployment | Safe operations, CI, recovery, privacy and secure deployment. | Prior layers and operational environment. | Security review, test gates, backup restore, secrets rotation and deployment runbook. | **PARTIALLY IMPLEMENTED; NOT RUNTIME VERIFIED** |

## V1 — Career Intelligence, Layers 13–19

| # | Layer | Objective and expected functionality | Key data/integrations | Acceptance criteria | Current status |
|---:|---|---|---|---|---|
| 13 | Career Profile | Owner-approved master skills/experience/education/project evidence with provenance and history. | Profile, evidence, source documents. | Every claim links to owner-confirmed evidence; edit/export/delete works. | **NOT IMPLEMENTED; PLANNED** |
| 14 | GitHub integration + CV health check | Connect authorized repositories for verifiable project/activity evidence and assess owner-provided CV versions for evidence-backed quality and target-role fit. | GitHub OAuth/API, repository snapshots, owner-approved CV/profile evidence; optional target job description. | Explicit GitHub permissions/revocation; CV findings cite CV/profile/job evidence, expose uncertainty, and never invent claims or promise ATS outcomes; owner reviews the read-only report. | **NOT IMPLEMENTED; PLANNED** |
| 15 | Job Sources | Poll configured job boards/feeds, normalize and deduplicate vacancies. | Job source/item tables and source adapters. | Preserve original listing; detect edits/expiry; respect source terms. | **NOT IMPLEMENTED; PLANNED** |
| 16 | Job Matching | Compare job requirements with evidence-backed profile and alerts. | Job requirement extraction, match rationale, preferences. | Explain evidence per match, uncertainty and gaps; no invented skills. | **NOT IMPLEMENTED; PLANNED** |
| 17 | CV Intelligence | Tailor reviewed CV versions and produce DOCX/PDF outputs. | Profile/document provenance, extraction, renderers, approvals. | Every generated claim traces to evidence; preserve original; human approval; output validation. | **NOT IMPLEMENTED; PLANNED** |
| 18 | Application Tracker | Track saved roles, application status, follow-ups and outcomes. | Applications, job links, reminders. | Owner can create/update/archive; reminders are idempotent and auditable. | **NOT IMPLEMENTED; PLANNED** |
| 19 | Scholarship Intelligence | Discover awards/programmes, assess eligibility and deadlines. | Opportunity records, criteria, evidence, reminders. | Eligibility states evidence/unknowns; dates/source are traceable; no false eligibility claim. | **NOT IMPLEMENTED; PLANNED** |

## V2 — Advanced Intelligence, Layers 20–24

| # | Layer | Objective and expected functionality | Key data/integrations | Acceptance criteria | Current status |
|---:|---|---|---|---|---|
| 20 | Nigeria Intelligence | Monitor Nigerian tech, government, policy, NITDA and digital infrastructure changes. | Verified official/local source registry, changes/evidence. | Preserve versions and links; distinguish proposal from enacted policy. | **SCAFFOLDED; PLANNED** |
| 21 | Research Library | Discover papers, store notes/evidence, search and synthesize topics. | Paper metadata, source snapshots, search/index. | Search results cite source passages; dedup and retraction/correction process. | **NOT IMPLEMENTED; PLANNED** |
| 22 | Opportunity Radar | Surface projects, grants, competitions and build ideas tied to goals. | Opportunity/evidence and goal/profile links. | Explain relevance, status, prerequisites and dates with source evidence. | **SCAFFOLDED; PLANNED** |
| 23 | LinkedIn Intelligence | Optional, compliant career-network intelligence. | Approved integrations/data source and consent. | Document platform terms, data access, privacy, revocation; no scraping assumptions. | **NOT IMPLEMENTED; PLANNED; DECISION REQUIRED** |
| 24 | Action Intelligence | Prioritized action queue, weekly review and genuine skill gaps. | Goals, tasks, evidence, applications, schedule. | Every recommendation has provenance, effort/priority rationale and owner control. | **NOT IMPLEMENTED; PLANNED** |

## V3 — Layer 25

| # | Layer | Objective and expected functionality | Dependencies | Acceptance criteria | Current status |
|---:|---|---|---|---|---|
| 25 | Proactive Intelligence and Autonomy | Detect events, plan bounded actions and notify/request approval. | Scheduler, evidence, policy/permissions, audit trail, all domain layers. | No consequential action without explicit approval; safe retries, budgets, undo and audit. | **NOT IMPLEMENTED; PLANNED** |

## Cross-layer dependencies

- L1–L3 underpin every user-facing workflow.
- L4 memory requires ownership/retention rules before personal document/profile content.
- L5 must become provider/capability based before task-specific AI expansion.
- L6 source provenance feeds L7 briefs, L19 opportunities, L20 policy monitoring and L21 research.
- L8 is needed for scheduled L7/9/11/15/19/20/21/24/25 work.
- **Implementation priority:** the feed/article SSRF boundary is now implemented and deterministically tested, and scheduler/document persistence tests ran against the owner-confirmed dev/test database before Layer 8 was wired. Keep CI isolation, security review and recovery testing as continuing gates; layer numbering does not override them. See [security](20-security-and-privacy.md), [testing](21-testing-and-quality-assurance.md), and [development status](23-development-status.md).
- L10 document provenance and L13 profile evidence are prerequisites for safe L17 CV tailoring.
- L12 security/testing/recovery should advance continuously, not be postponed until all features are built.
- L25 depends on explicit approval gates across every action-producing layer.
