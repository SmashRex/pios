# PIOS Documentation Verification and Review Report

**Review date:** 2026-12-26  
**Repository:** `personal-intelligence-os`, branch `master`  
**HEAD:** `2487ccade33146e9b663857702552a7d909dcb31`  
**Purpose:** independent evidence review of the current PIOS documentation baseline  
**Change scope:** this report only; no existing project files were changed during this review

**Follow-up:** a later documentation-only correction pass is recorded in [§16](#16-documentation-correction-follow-up). Findings in §§1–15 describe the original review-time state.

## Evidence labels and review limits

- **VERIFIED IN REPOSITORY** means supported by inspected source, configuration, migration, script, prompt or Git metadata. It does not prove deployed runtime behavior.
- **LOCALLY TESTED** means the exact command was executed in this review and its output was observed.
- **OWNER CONFIRMED** means the owner reported the fact; no independent test evidence was supplied.
- **OFFICIAL DOCUMENTATION** means a public provider reference was retrieved on the review date. It does not prove access for the owner's API project or account.
- **PLANNED** means a product/design intention, not an implemented feature.
- **UNVERIFIED** means this review did not exercise the relevant runtime, external service, database or deployment.

The repository's `.env` file was not read. Its Git-ignore status was checked without printing its contents. No key-authenticated Gemini or OpenRouter request, database query, Telegram request, live feed request, SSRF test or deployment test was made.

# 1. Executive Summary

The baseline contains a substantive project entry point, handover, changelog, placeholder configuration template and 26 topic documents under `docs/`. The documents cover the product vision and requirements, actual architecture and stack, local operations, database, Telegram, AI providers, prompts, collection/brief flow, security, testing, deployment posture, technical decisions and all 25 roadmap layers.

**Overall documentation assessment: substantially complete and generally consistent with the inspected repository.** The documents repeatedly distinguish implemented code from future plans and from owner-confirmed or unverified behavior. Their most important security warning—the redirect/DNS gap in article retrieval—is supported by the current source. The baseline is useful as the development reference **in this working tree**, but it is not an operational-readiness approval or proof that the application works end to end.

Several qualifications prevent unreserved approval:

1. The original Layer 14 wording includes **“GitHub integration + CV health check.”** The roadmap and career/CV docs cover GitHub and the later CV-tailoring workflow but do not define the promised CV health-check feature.
2. The phrase **“placeholder-only `.env.example`”** is imprecise. Secret-bearing entries are placeholders, but `NODE_ENV`, `PORT`, `LOG_LEVEL`, and `TELEGRAM_MODE` contain actual non-secret example defaults.
3. The audit's final handover calls Layer 8 the “exact next task,” while that audit's own prioritized roadmap, `HANDOVER.md`, and `docs/23-development-status.md` put SSRF remediation and an isolated test boundary first. The maintained docs recommend the safer order; the historical audit should not be treated as the active task list.
4. The Gemini runtime has `requestsPerMinute` values in its model table, but the local eligibility filter does not enforce RPM. The AI architecture doc describes the static quota table and its limits, but could say this implementation detail more explicitly.
5. The prompt catalogue includes a weekly review/action-approval prompt specification, but not a distinct prompt contract for proactive event detection/planning or a CV-health-check prompt.

No application source, schema, migration, dependency manifest/lockfile or existing documentation file was modified during this verification. At the start of the review, the worktree was **not clean**: the documentation baseline, `.env.example`, audit and `layer7-review-bundle.txt` appeared as untracked files. There were no tracked diffs at that point. The report records the review; it does not change the commit history.

**Development-reference readiness:** acceptable with the corrections and evidence gaps below kept visible. **Production readiness:** not established. There is no production deployment evidence, and the potential SSRF issue must be addressed before exposing article retrieval or broadening untrusted ingestion.

# 2. Complete Documentation Inventory

The inventory below describes the files actually present at review time, not files inferred from README links. The 26 numbered files are substantive documents, although future-domain documents are specifications rather than evidence of working features. Relative Markdown targets in the existing 30 Markdown files were checked; no broken relative links were found.

## Root-level files

| File | Purpose and inspected contents | Substance, repository support, omissions and link status |
|---|---|---|
| [`README.md`](README.md) | Product summary, current-state boundary, local startup, documentation navigation and source-of-truth guidance. | Substantive; its partial-Layer-7 description and commands align with code/config. The Node 20.6+ floor is inferred from `process.loadEnvFile`, not declared in `package.json`. “Replace every placeholder” is acceptable but should distinguish secret placeholders from non-secret defaults. Relative links resolve. |
| [`HANDOVER.md`](HANDOVER.md) | Current state, first files to inspect, request flows and prioritized engineering work. | Substantive and supported by source. It appropriately places SSRF remediation and isolated testing before the scheduler. Owner bot testing is explicitly attributed rather than presented as independently verified. Relative links resolve. |
| [`CHANGELOG.md`](CHANGELOG.md) | 2026-12-26 documentation-baseline entry and 2026-10-30 latest-code milestone, with a test-status caveat. | Substantive history summary, not runtime proof. Commit and test statements are supported by repository history and the commands run for this review. “Placeholder-only” is imprecise for `.env.example`. Relative links resolve. |
| [`.env.example`](.env.example) | Nine environment-variable entries for local development. | Present; contains no real credentials. Token/key/owner/URL values are replacement placeholders; environment mode, port, log level and Telegram mode are example defaults. Do not copy this file's placeholder DSN as a real connection. |
| [`PIOS_COMPREHENSIVE_PROJECT_AUDIT.md`](PIOS_COMPREHENSIVE_PROJECT_AUDIT.md) | 422-line dated audit covering vision, architecture, data, AI, Telegram, roadmap, testing, risks, history and recommendations; ends with a documentation-baseline amendment. | Substantive, generally corroborated by the present repository. It correctly labels most runtime claims unverified and points to maintained docs. It is historical, not a current implementation source. Its “exact next task” summary conflicts with its earlier priority ordering and the maintained handover/status docs. Relative links resolve. |

## Numbered topic documents

| File | Intended purpose and actual major sections | Substance and verification |
|---|---|---|
| [`docs/00-project-vision.md`](docs/00-project-vision.md) | Owner-provided identity, product principles, intelligence domains and vision/current-product distinction. | Substantive product intent; correctly labels the vision as planned and the current code as limited. |
| [`docs/01-product-requirements.md`](docs/01-product-requirements.md) | Actors, intelligence pipeline, career/opportunity behavior, CV non-fabrication and non-functional requirements. | Substantive requirements; future behavior is not claimed as implemented. Requirements are owner/product intent, not source-verifiable facts. |
| [`docs/02-roadmap.md`](docs/02-roadmap.md) | Original 25 layers grouped into MVP 1–12, V1 13–19, V2 20–24, V3 25; per-row objective, dependencies, acceptance criteria, status and cross-layer dependencies. | Substantive and phase counts verified. Statuses generally match source. Layer 14 omits the original CV-health-check scope; “AI/external/database/testing” are partly combined in the columns rather than broken out per layer. |
| [`docs/03-system-architecture.md`](docs/03-system-architecture.md) | Current request/data-flow diagram, module boundaries, planned architecture and operations caveats. | Substantive and consistent with the entry point and modules. It correctly says feed collection is not launched by app startup and flags unauthenticated DB-health detail. |
| [`docs/04-technology-stack.md`](docs/04-technology-stack.md) | Locked technology versions, local Node/npm observation, used stack, planned/evaluated dependencies and selection rationale. | Versions match `package-lock.json`; Node/npm match the local toolchain. The project does not declare an engine range. Planned dependencies are not presented as installed. |
| [`docs/05-repository-structure.md`](docs/05-repository-structure.md) | First-party inventory, directory map, important script groupings and untracked-artifact notes. | Counts match the inspected tracked tree (97 files: 37 `src`, 33 `scripts` including script config, 15 `drizzle`, 7 prompts, 5 root config/lock files). Clarify that the documentation baseline itself is currently untracked. |
| [`docs/06-local-development.md`](docs/06-local-development.md) | Requirements, setup commands, checks, build/start and the bounded owner-confirmed testing statement. | Commands and environment requirements match `package.json`/source. Setup/build are explicitly not claimed as run here. Scripts that mutate data or use live services are warned about. |
| [`docs/07-configuration-and-environment.md`](docs/07-configuration-and-environment.md) | Environment-variable table, validation/defaults, migration warning and polling/webhook/provider cautions. | Variable names and defaults match `src/config.ts`; `.env` ignore status was verified. Phrase “`.env.example` contains placeholders only” should instead say credentials are placeholders and other values are example defaults. |
| [`docs/08-database-and-data-model.md`](docs/08-database-and-data-model.md) | PostgreSQL pool, eight table descriptions, migration history and future data requirements. | Eight tables and seven migrations match schema/migration files. It appropriately says live DB state, ownership and retention are unverified or absent. |
| [`docs/09-telegram-integration.md`](docs/09-telegram-integration.md) | Owner-chat middleware, deduplication, polling/webhook modes, commands, reply behavior, owner-confirmed test and limits. | Substantive and corroborated by bot/server/store. It does not overclaim the BotFather/local test. Exact webhook and every command remain unverified. |
| [`docs/10-ai-provider-and-model-architecture.md`](docs/10-ai-provider-and-model-architecture.md) | Gemini runtime, planned provider-independent architecture, model research, OpenRouter, fallback policy and outstanding decisions. | Substantive; hardcoded IDs, API method and project-specific uncertainty are accurately described. Public model claims were checked against official pages on the review date. RPM values being unused locally and provider-specific error-code policy deserve more explicit treatment. |
| [`docs/11-prompt-engineering-and-ai-behaviour.md`](docs/11-prompt-engineering-and-ai-behaviour.md) | Prompt loader behavior, runtime call sites, safety/validation limits and proposed versioning practice. | Source-backed. It accurately notes unresolved placeholders, delimiter collisions and lack of semantic validation for generic chat/explanations. |
| [`docs/12-rss-and-research-engine.md`](docs/12-rss-and-research-engine.md) | Feed collector pipeline, brief selection/storage/reply flow, article-fetch security issue and planned evidence architecture. | Collector and brief details match source. The redirect/DNS SSRF warning is accurate. Trust labels are correctly distinguished from claim verification. |
| [`docs/13-scheduler-and-automation.md`](docs/13-scheduler-and-automation.md) | No-scheduler status, proposed persistent jobs/leases/retries and acceptance tests. | Substantive planned design; no scheduler code or job table exists. Manual source backoff is not incorrectly called a scheduler. |
| [`docs/14-career-and-job-intelligence.md`](docs/14-career-and-job-intelligence.md) | Current absence, planned profile evidence, job pipeline, GitHub access, data and tests. | Substantive future specification. No profile/job/GitHub implementation was found. Add the original roadmap's CV health-check scope explicitly. |
| [`docs/15-cv-and-document-intelligence.md`](docs/15-cv-and-document-intelligence.md) | No-current-feature statement, non-fabrication rule, planned ingestion-to-rendering workflow, provenance/security and acceptance tests. | Substantive and correctly future-labeled. Covers preserving originals, job analysis, evidence matching, tailoring, diff/explanation, DOCX/PDF, versions, deletion and human approval. No code supports these workflows yet. |
| [`docs/16-scholarship-and-opportunity-intelligence.md`](docs/16-scholarship-and-opportunity-intelligence.md) | Existing-state boundary, discovery, source evidence, eligibility states, deadlines and future storage/tests. | Substantive future specification; no scholarship/opportunity entity or eligibility implementation was found. |
| [`docs/17-nigeria-and-technology-intelligence.md`](docs/17-nigeria-and-technology-intelligence.md) | Generic scaffolding boundary, planned Nigerian source monitoring, policy lifecycle/versioning and test requirements. | Substantive and appropriately cautious; category labels and a candidate NITDA source are not represented as a monitor. |
| [`docs/18-research-and-knowledge-management.md`](docs/18-research-and-knowledge-management.md) | No-library statement and planned paper discovery, metadata, evidence, search, corrections and tests. | Substantive future design; generic news/entity records are not represented as a research library. |
| [`docs/19-personal-memory-and-productivity.md`](docs/19-personal-memory-and-productivity.md) | Current message/reply context, planned owner-controlled memory, reminders, timezone, deletion and acceptance criteria. | Substantive and correctly distinguishes stored interaction context from persistent personal profile memory. |
| [`docs/20-security-and-privacy.md`](docs/20-security-and-privacy.md) | Implemented access/secrets controls, SSRF, prompt-injection/data-flow issues, privacy/cost and planned controls. | Substantive and source-backed. It clearly distinguishes the code-level SSRF gap from an unperformed exploit test. |
| [`docs/21-testing-and-quality-assurance.md`](docs/21-testing-and-quality-assurance.md) | Package commands, four local scripts, historical/owner-confirmed results, other risky scripts and quality gaps. | Substantive. The four scripts and two typechecks passed again in this review. It correctly warns that script assertions do not reliably fail the process. |
| [`docs/22-deployment-and-operations.md`](docs/22-deployment-and-operations.md) | Local-only status, current modes and minimum future release controls. | Substantive; no production manifest, URL, CI, monitoring, backup/restore or deployment evidence was found. |
| [`docs/23-development-status.md`](docs/23-development-status.md) | Status vocabulary, implemented boundary, phase summary, history, stopping point, next work and source-of-truth order. | Substantive and consistent with current source and commit. It recommends SSRF and test isolation before the scheduler, consistent with the handover. |
| [`docs/24-technical-decisions.md`](docs/24-technical-decisions.md) | Decisions visible in code, open design choices and documentation maintenance checklist. | Substantive; it avoids inventing rationale. Observed provider/database/runtime choices match inspected files. |
| [`docs/25-prompt-catalog.md`](docs/25-prompt-catalog.md) | Active/unused prompt and fixture inventory, future prompt requirements and maintenance policy. | All seven files under `prompts/` are represented and every entry's role was checked. Future list covers the major domains; add explicit CV-health-check and proactive event/planning contracts. |

### Coverage table

“Verified” below means claims about existing repository behavior were compared with current repository evidence. Planned product requirements cannot be verified as implemented behavior.

| Document | Exists | Substantive | Verified against repository | Issues |
|---|---:|---:|---|---|
| `README.md` | Yes | Yes | Yes, current-state/setup | Node floor inferred; `.env` wording can be clearer |
| `HANDOVER.md` | Yes | Yes | Yes | Next-work order is safer and more current than audit summary |
| `CHANGELOG.md` | Yes | Yes | Yes, commits/tests | `.env` placeholder wording |
| `.env.example` | Yes | Yes | Yes, keys/defaults | Credential entries are placeholders; ordinary defaults are real example values |
| `PIOS_COMPREHENSIVE_PROJECT_AUDIT.md` | Yes | Yes | Mostly; historical | Next-task priority conflict; preserve as snapshot |
| `docs/00-project-vision.md` | Yes | Yes | Vision correctly marked planned | Owner intent, not implementation evidence |
| `docs/01-product-requirements.md` | Yes | Yes | Scope boundary checked | Requirements are intentionally prospective |
| `docs/02-roadmap.md` | Yes | Yes | Yes, 25 rows/statuses | CV health check omitted from Layer 14 |
| `docs/03-system-architecture.md` | Yes | Yes | Yes | None material found |
| `docs/04-technology-stack.md` | Yes | Yes | Yes, lockfile/toolchain | Node minimum not declared upstream |
| `docs/05-repository-structure.md` | Yes | Yes | Yes, file counts | State clearly docs are untracked |
| `docs/06-local-development.md` | Yes | Yes | Yes, commands/config | Setup is not a tested deployment |
| `docs/07-configuration-and-environment.md` | Yes | Yes | Yes | Clarify defaults vs credential placeholders |
| `docs/08-database-and-data-model.md` | Yes | Yes | Yes, schema/migrations | Live schema unverified as stated |
| `docs/09-telegram-integration.md` | Yes | Yes | Yes, implementation paths | Runtime flows unverified as stated |
| `docs/10-ai-provider-and-model-architecture.md` | Yes | Yes | Yes, code and official docs | RPM enforcement/error classification can be more explicit |
| `docs/11-prompt-engineering-and-ai-behaviour.md` | Yes | Yes | Yes, loader/callers | None material found |
| `docs/12-rss-and-research-engine.md` | Yes | Yes | Yes, collector/brief code | No claim-level verification; accurately flagged |
| `docs/13-scheduler-and-automation.md` | Yes | Yes | Yes, no implementation found | Planned only |
| `docs/14-career-and-job-intelligence.md` | Yes | Yes | Yes, no implementation found | Add CV health-check scope |
| `docs/15-cv-and-document-intelligence.md` | Yes | Yes | Yes, no implementation found | Planned only; strong requirements coverage |
| `docs/16-scholarship-and-opportunity-intelligence.md` | Yes | Yes | Yes, no implementation found | Planned only |
| `docs/17-nigeria-and-technology-intelligence.md` | Yes | Yes | Yes, scaffolding only | Planned only |
| `docs/18-research-and-knowledge-management.md` | Yes | Yes | Yes, no implementation found | Planned only |
| `docs/19-personal-memory-and-productivity.md` | Yes | Yes | Yes, current limited context | Planned personal-memory features |
| `docs/20-security-and-privacy.md` | Yes | Yes | Yes, source-level findings | No exploit or production audit performed |
| `docs/21-testing-and-quality-assurance.md` | Yes | Yes | Yes; tests rerun | Correctly notes weak exit-code behavior |
| `docs/22-deployment-and-operations.md` | Yes | Yes | Yes, repository searched | Runtime/deployment not independently observed |
| `docs/23-development-status.md` | Yes | Yes | Yes, code/history | None material found |
| `docs/24-technical-decisions.md` | Yes | Yes | Yes, code/config | Rationale intentionally not invented |
| `docs/25-prompt-catalog.md` | Yes | Yes | Yes, all prompt files | Add health-check/proactive prompt specifications |

# 3. Technical Accuracy Audit

## Technologies and versions

Versions below were read from `package-lock.json`; the package manifest uses version ranges. Local runtime versions were queried directly.

| Component | Locked/local version | Repository evidence |
|---|---:|---|
| Node.js / npm | `v24.14.0` / `11.9.0` locally | `process.loadEnvFile()` in `src/config.ts`; no `engines`, `.nvmrc` or Volta pin in the repository |
| TypeScript | `7.0.2` | `tsconfig.json`, `scripts/tsconfig.json` |
| Fastify | `5.12.5` | `src/server.ts` |
| PostgreSQL driver | `pg 8.23.1` | `src/db/client.ts` and scripts |
| Drizzle ORM / Kit | `0.45.4` / `0.31.11` | `src/db/schema.ts`, `drizzle.config.ts`, migrations |
| Zod | `4.6.5` | `src/config.ts`, classifier and brief parsers |
| Grammy / runner | `1.46.0` / `2.0.3` | `src/telegram/`, `src/index.ts`, `src/server.ts` |
| Feed/parser and page extraction | `fast-xml-parser 5.11.2`, `cheerio 1.2.0` | `src/news/` |
| TypeScript runner | `tsx 4.23.15` | package scripts and manual utilities |
| Other relevant dev packages | `pino-pretty 13.2.0`, `@types/node 26.6.4`, `@types/pg 8.23.1` | lockfile |

No Gemini/OpenRouter SDK, Resend, scheduler, document/CV, vector-search, GitHub, LinkedIn, job or scholarship integration dependency is installed. The Gemini provider uses built-in `fetch`.

## Architecture, routes and lifecycle

- `src/index.ts` builds one Grammy bot and Fastify server, listens on `0.0.0.0`, then starts long polling only for `TELEGRAM_MODE=polling`. No graceful shutdown path was found.
- `src/server.ts` defines `GET /health`, `GET /health/db`, and conditionally `POST /webhooks/telegram`. There is no route that calls Telegram `setWebhook`; webhook URL registration is external/manual.
- `/health/db` is unauthenticated and returns database error code/cause in its error response (`src/server.ts`, around lines 20–38).
- Config is Zod-validated at module startup. It requires `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET` and `GEMINI_API_KEY` even if a particular request would not use each integration (`src/config.ts`, around lines 10–28).
- Main boundaries are `src/telegram/`, `src/brief/`, `src/news/`, `src/ai/` and `src/db/`. Feature handlers directly depend on DB and Gemini fallback; the code is not yet a provider/domain-independent service architecture.

## Telegram commands and persistence

- Bot framework: Grammy (`src/telegram/bot.ts`).
- Registered commands are `/start` and `/brief`; other recognized updates are `message:text` (around lines 53–91). No `/help`, source-management, watcher, save, schedule, job or reminder command was found.
- Middleware compares `ctx.chat.id` exactly with `TELEGRAM_OWNER_CHAT_ID`, serializes updates per chat, stores incoming messages, and stops when the database insert conflicts (around lines 14–50). This is a single-chat gate, not a general identity/authorization system.
- `telegram_messages` stores incoming and outgoing text, message/chat IDs, optional update/reply IDs and timestamps. Unique constraints on update ID and chat/message pair provide duplicate resistance (`src/telegram/store.ts`, `src/db/schema.ts`, migration `0001`).
- Outgoing messages are persisted after Telegram sends them. Brief messages receive a generic entity link; replies can retrieve saved text and brief context.
- The only owner-confirmed runtime statement is that the owner created/configured the bot and tested it locally. It does not identify command, DB, duplicate, webhook or deployment coverage.

## Database tables and relationships

Eight schema tables are present in `src/db/schema.ts`: `users`, `telegram_messages`, `telegram_message_entity_links`, `gemini_model_daily_usage`, `news_sources`, `news_items`, `briefs`, and `brief_items`.

- `users` is not currently used by application workflows and has no FK ownership path to messages.
- Entity links use text entity IDs and have no domain FK.
- `news_items.source_id` references `news_sources` with source-delete cascade; canonical URL is unique.
- `brief_items.brief_id` cascades on brief deletion; `news_item_id` becomes null on item deletion while copied source/title/URL remain.
- Uniqueness constraints support message deduplication, canonical feed item deduplication and per-brief item position. No explicit secondary index was found.
- Seven SQL migrations (`drizzle/0000` through `0006`) and seven version-7 snapshots plus `_journal.json` are present. They describe declared schema, not the live DB. Current connection, migration state and backup/restore were not tested.

## AI provider and model execution

- Runtime provider is Google Gemini through direct REST `fetch` to `.../v1beta/models/{model}:generateContent` (`src/ai/gemini-provider.ts`, around lines 20–42).
- Hardcoded IDs: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.8-flash`, `gemini-3.6-flash` (`src/ai/available-gemini-models.ts`, around lines 12–26). The code also hardcodes RPM/RPD values reportedly read from AI Studio on 2026-10-12.
- `requestsPerMinute` is not enforced by `filterModelsWithRoom`; the filter checks local daily request count and a five-minute cooldown after a recorded rate limit (`src/ai/count-model-requests.ts`). Counts are DB estimates, not reservations or cost accounting; concurrent callers can race.
- Network/timeout and selected 502–504 errors receive one short retry. HTTP 429 becomes a rate-limit error and model fallback; 404 and server errors become unavailable; other non-success responses throw rather than trying other IDs. Usage is recorded after success; DB usage/cooldown write failures are logged.
- JSON mode sets `responseMimeType: "application/json"`; classifier and story-pick outputs are subsequently parsed and Zod-validated. The request does not send a JSON Schema. Generic chat and explanation output is not semantically validated.
- An `AiProvider` interface exists, but the default provider is Gemini and there is no runtime provider switch, capability-based model registry, dynamic catalogue, or universal spend/privacy policy. Adding another provider would require adapter and runtime-selection changes; the documentation correctly labels provider independence as planned.

## Feed collection and brief workflow

1. Sources are DB rows; `scripts/add-test-news-sources.ts` inserts a fixed example list. No source-management command or current DB source state was verified.
2. `scripts/run-news-check-now.ts` calls `checkDueSources()`. This is not wired to app startup or a scheduler. Due-source selection applies a failure backoff only when the script runs.
3. Feed fetch uses HTTP validators, timeout, redirects and size check; parses RSS, Atom and RDF; normalizes URLs, drops linkless/duplicate entries and fingerprints title/summary changes (`src/news/`).
4. New/changed/unchanged items and source health are persisted. The body is buffered with `res.text()` before the character cap is checked.
5. Brief candidate query selects enabled, dated stories in the requested window, orders by trust tier/date and excludes items already linked to a brief (`src/brief/find-stories-for-brief.ts`).
6. Gemini selects up to seven distinct stories and assigns category/line; Zod validates output. The brief and copied items save transactionally. `/brief` supports a 1–168-hour range and reuses a daily brief for six hours.
7. Replies to a stored brief can return its link or fetch/explain the story. Trust tiers are labels, not fact verification; briefs do not have claim-level evidence, independent corroboration or semantic duplicate review.

No current code establishes scheduled collection, topic watchers, evidence records, research-paper indexing, source-change alerts or current truth verification.

## Material discrepancies or qualifications

| Severity | Documentation statement / implication | Repository evidence and assessment |
|---|---|---|
| **MODERATE** | Layer 14 is described as GitHub intelligence, with no CV health-check requirement. | Original roadmap wording includes “GitHub integration + CV health check”; `docs/02-roadmap.md` Layer 14 and `docs/14-career-and-job-intelligence.md` omit health-check functionality. Add a planned scope/acceptance requirement; no such implementation exists. |
| **MINOR** | `.env.example` described as “placeholders only.” | It has credential placeholders but valid local defaults for non-secret settings. No credentials were found. Clarify wording in maintained docs when authorized; no existing file was edited for this report. |
| **MINOR** | Model quota table includes RPM values that can be read as enforced limits. | RPM is declared but current local filter does not check it. Docs already warn values are historical and non-authoritative, but should explicitly say RPM is not enforced. |
| **MODERATE** | Audit final handover calls Layer 8 the exact next task. | Audit §23 prioritizes SSRF, then isolated testing, then scheduler; §25/final summary elevates scheduler. `HANDOVER.md` and `docs/23-development-status.md` use the safer security/test-first sequence. The historical audit amendment correctly says it is not current source of truth. |
| **LOW** | “No database indexes” may be interpreted as no indexes at all. | No explicit secondary index declarations were found; primary-key and unique constraints create database indexes. `docs/08` says no explicit secondary indexes beyond primary/unique constraints, which is precise. |
| **LOW** | Product documents may be read as claims of completed features. | The docs repeatedly use PLANNED/NOT IMPLEMENTED labels and README/roadmap boundaries. No material overclaim of implementation was found. |

# 4. Current Implementation and 25-Layer Roadmap

No layer is COMPLETE under the requested standard. A few layers have meaningful code, but none was end-to-end runtime verified in this review. The exact last code commit is `2487cca` (2026-10-30), Layer 7 part 5. Development is at **partial Layer 7: on-demand brief with stored items and reply-to-link/explain**, not at a complete MVP.

| # | Layer | Actual state and relevant evidence | Missing scope / runtime evidence | Roadmap accuracy |
|---:|---|---|---|---|
| 1 | Foundation (Fastify, config, logging) | **PARTIALLY COMPLETE / UNVERIFIED.** Fastify server, Zod config, Pino logger and health routes: `src/index.ts`, `src/server.ts`, `src/config.ts`. | No graceful shutdown; public DB-health error detail; startup/health not exercised against the configured runtime. | Accurate partial status. |
| 2 | Database (Postgres, Drizzle, migrations) | **PARTIALLY COMPLETE / UNVERIFIED.** `pg` pool, Drizzle schema and seven migrations. | No verified DB identity, migration application, restore, retention or ownership relations. | Accurate partial status. |
| 3 | Telegram in/out, webhook and dedup | **PARTIALLY COMPLETE / OWNER CONFIRMED, NOT FLOW-VERIFIED.** Grammy, `/start`, `/brief`, text/reply handlers, polling and conditional webhook, owner chat gate, persisted messages and unique keys. | No `setWebhook`; no independent live command, DB, duplicate, webhook or deployment verification. Owner reported some local bot testing only. | Accurate with proper owner-confirmed caveat. |
| 4 | Message/entity memory | **PARTIALLY COMPLETE / UNVERIFIED.** Message store, generic entity link and brief-reply resolution. | No long-term profile/knowledge memory, retention, deletion policy or durable cross-domain entity model. | Accurate if read as interaction context, not personal memory. |
| 5 | AI provider abstraction, Gemini, prompts | **PARTIALLY COMPLETE / UNVERIFIED.** Gemini REST, hardcoded IDs/fallback, prompt loader, validated classifier/brief-pick JSON. | No runtime provider switching, capabilities, dynamic catalog, budget or live model/project check; generic response not schema checked. | Accurate; model method/access caveat is documented. |
| 6 | Research engine, sources, dedup, evidence | **PARTIALLY COMPLETE / UNVERIFIED.** RSS/Atom/RDF parser, canonical-URL dedup, content fingerprint, source-state persistence, manual checker. | No scheduler, research evidence/provenance store, semantic dedup, fact verification or live feed evidence. | Accurate partial status. |
| 7 | Daily brief and topic watchers | **PARTIALLY COMPLETE / UNVERIFIED.** On-demand `/brief`, AI pick validation, persisted brief/items, six-hour daily reuse, reply links/explanations. | No scheduled delivery, watcher subscriptions/management or end-to-end DB/Gemini/Telegram verification. | Accurate partial status. |
| 8 | Persistent scheduler, retries | **NOT IMPLEMENTED.** No job table, worker, scheduler or durable task runner. | All scheduler functionality remains planned. | Accurate. |
| 9 | Email / Resend digest | **NOT IMPLEMENTED.** No email provider, code, templates or delivery configuration. | All email flow remains planned. | Accurate. |
| 10 | Document upload, extraction, search | **NOT IMPLEMENTED.** No upload route, document store/schema, extractor, OCR or search. | All document ingestion/search remains planned. | Accurate. |
| 11 | Reminders, retention, cleanup | **NOT IMPLEMENTED.** No reminder schema/commands or retention/cleanup job. | Timezone-aware scheduling and deletion remain planned. | Accurate. |
| 12 | Hardening (tests, security, deploy) | **PARTIALLY COMPLETE / UNVERIFIED.** Strict typechecks, ad hoc local scripts, owner gate and webhook secret exist. | No standard test runner/CI, complete security controls, deployment/backup/restore evidence, graceful shutdown or rate/cost limits. | Accurate partial status. |
| 13 | Master career profile and CV versions | **NOT IMPLEMENTED.** No profile/CV schema, evidence workflow or versions. | Owner-approved profile and provenance remain planned. | Accurate. |
| 14 | GitHub integration + CV health check | **NOT IMPLEMENTED.** No GitHub API/client, CV-health analysis or relevant domain model. | Both authorized GitHub evidence and CV health checks remain missing; the docs omit the CV-health-check requirement. | Status accurate; stated Layer 14 scope incomplete. |
| 15 | Job sources, polling, dedup | **NOT IMPLEMENTED.** No job-source tables/adapters, poller or vacancy dedup. | Entire job discovery pipeline remains planned. | Accurate. |
| 16 | Job matching and alerts | **NOT IMPLEMENTED.** Classifier has a `job_search` intent only; handler says job searches are not built. | No job requirements, profile match, explanation or alerts. | Accurate. |
| 17 | CV tailoring and DOCX/PDF | **NOT IMPLEMENTED.** No CV/document or render pipeline. | Evidence-backed tailoring, diffs, job-specific versions, output and approval are planned in `docs/15`. | Accurate. |
| 18 | Application tracker | **NOT IMPLEMENTED.** No application records or workflow. | Status, follow-up and outcome tracking remain planned. | Accurate. |
| 19 | Scholarship/deadline/eligibility | **NOT IMPLEMENTED.** No scholarship entity, eligibility engine or deadline job. | Discovery, evidence and alerts remain planned. | Accurate. |
| 20 | Nigeria/government intelligence and change detection | **SCAFFOLDED.** Generic feed pipeline, Nigeria category/interests and an NITDA candidate source exist. | No verified Nigeria-specific source registry, policy lifecycle/version monitoring or change detector. | Accurate scaffolding label. |
| 21 | Research library/deep research | **NOT IMPLEMENTED.** Generic news and an entity-type string only. | No paper catalog, search, evidence passages or synthesis workflow. | Accurate. |
| 22 | Opportunity radar/build ideas | **SCAFFOLDED.** Generic brief category and hardcoded interests only. | No opportunity records, ranking, profile linkage or alerts. | Accurate scaffolding label. |
| 23 | LinkedIn intelligence | **NOT IMPLEMENTED.** No LinkedIn integration or model. | Consent-compliant source approach remains a decision/planned item. | Accurate. |
| 24 | Action queue/weekly review/skill gaps | **NOT IMPLEMENTED.** No action/task/skill-gap domain or weekly review. | Evidence-linked prioritization remains planned. | Accurate. |
| 25 | Proactive autonomy | **NOT IMPLEMENTED.** No planner, approval/action framework or scheduled proactive job. | Bounded autonomy, audit and approval controls depend on prior layers. | Accurate. |

**Verification distinctions:** Typechecks and four local scripts passed; these are not end-to-end application runtime tests. Telegram testing is owner-confirmed only. No integration test, production deployment or live DB/provider state was verified. Reasonable next checkpoint: close article-fetch SSRF and build safe regression/integration infrastructure first; then implement Layer 8 persistent scheduling and connect collection/briefs.

# 5. AI Provider and Model Strategy Audit

## A. Current Gemini implementation

`src/ai/gemini-provider.ts` calls Gemini `generateContent` with `GEMINI_API_KEY`, text/system instruction and optional JSON MIME type. Current configured IDs are `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.8-flash`, and `gemini-3.6-flash`; their tier/order/RPM/RPD values are hardcoded in `src/ai/available-gemini-models.ts`.

Fallback behavior is implemented but limited:

- One retry for network/timeout and selected 502–504 responses.
- Rate-limit, unavailable and empty-response errors can move to another candidate.
- Other non-success client errors do not get the same fallback path.
- Daily count/cooldown state is in PostgreSQL; RPM is declared but not enforced. There is no atomic reservation, dynamic account-quota lookup, universal spend cap or reserved capacity.
- JSON mode asks for JSON MIME output; Zod/parser validation is done by specific task callers. It does not send a JSON Schema through the current REST request.
- `AiProvider` is an interface used for fake providers in tests, not proof of runtime provider selection. Production default is Gemini-only.

## B. Google Gemini public documentation

Official references checked on 2026-12-26:

- [Gemini models](https://ai.google.dev/gemini-api/docs/models), [API model list](https://ai.google.dev/api/models), [deprecations](https://ai.google.dev/gemini-api/docs/deprecations), [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [structured outputs](https://ai.google.dev/gemini-api/docs/structured-output).
- Individual current model pages: [Carbon](https://ai.google.dev/gemini-api/docs/models/gemini-4-carbon), [Neon](https://ai.google.dev/gemini-api/docs/models/gemini-4-neon), [Hydrogen](https://ai.google.dev/gemini-api/docs/models/gemini-4-hydrogen), [Helium](https://ai.google.dev/gemini-api/docs/models/gemini-helium), [3.8 Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash), [3.6 Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.6-flash), [3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite), [3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite).

The current official model docs give model IDs and AI Studio “Try” links; this is stronger evidence than an announcement alone, but it is not proof that the owner's project can invoke each endpoint. The public API's `GET /v1beta/models` is documented to list models available to an authenticated project and includes `supportedGenerationMethods`. The PIOS code calls `generateContent`; candidate support must be checked against that exact method. No authenticated project-list request was made.

| Name | Public exact ID and status checked | Public capabilities/free-tier evidence | What remains unverified |
|---|---|---|---|
| Carbon | `gemini-4-carbon`; model page labels Stable; AI Studio “Try” link present. | Text/image/video/audio/doc inputs; structured outputs and function calling listed. No Free tier. | Owner project/API access and `generateContent` listing. |
| Neon | `gemini-4-neon`; Stable; AI Studio link. | Text/image/video/audio/doc inputs; structured outputs and function calling listed. No Free tier. | Owner project/API access and method listing. |
| Hydrogen | `gemini-4-hydrogen`; Stable; AI Studio link. | Free tier listed; free-tier inputs marked “used to improve our products”; paid tier marked “No.” Structured outputs/function calling listed. | Owner project/quota/method availability and account privacy settings. |
| Helium | `gemini-helium`; Stable; AI Studio link. | Free tier listed; free-tier inputs marked “used to improve our products”; paid tier marked “No.” Structured outputs/function calling listed. | Owner project/quota/method availability and account privacy settings. |
| Argon | `gemini-4-argon`; deprecated and no longer selectable in AI Studio. | Official deprecation page says eligible existing-project requests route to Carbon at Carbon rates from 2026-12-15; new projects cannot call Argon. | No reason to add it as a candidate; owner project behavior was not queried. |
| Gemini 3.8 Flash | `gemini-3.8-flash`; Stable; AI Studio link. | Text/image/video/audio/PDF; structured output/function calling; free tier. Free-tier use is marked product-improvement eligible. Official page lists paid-price change effective 2027-01-01. | Owner project quota/access; re-check pricing at change date. |
| Gemini 3.6 Flash | `gemini-3.6-flash`; Stable and production-available in its official page. | Multimodal inputs and structured outputs/function calling listed; free tier shown. | Per-project quota/access; documentation does not replace authenticated list. |
| Gemini 3.5 Flash-Lite | `gemini-3.5-flash-lite`; Stable; AI Studio link. | Free tier; structured output/function calling listed; free-tier product-improvement terms apply. | Project quota/access. |
| Gemini 3.1 Flash-Lite | `gemini-3.1-flash-lite`; Stable. | Free tier; structured output/function calling listed; free-tier product-improvement terms apply. | Earliest shutdown date listed as 2027-05-07, replacement recommendation is 3.5 Flash-Lite; project access still unverified. |

Google's public rate-limit page says limits vary by model, project and usage tier; RPM, input TPM and RPD are common measures, RPD resets at midnight Pacific, and AI Studio displays the project's current limits. It also describes tier-specific spend-based limits. Published limits are not guaranteed capacity. Thus the static October owner-account table in code is not authoritative. Free access is not equivalent to private processing; the terms should be checked before sending CV or other sensitive data.

## C. OpenRouter public documentation

Official references checked on 2026-12-26: [docs](https://openrouter.ai/docs), [catalogue](https://openrouter.ai/models), [free collection](https://openrouter.ai/collections/free-models), [free router](https://openrouter.ai/docs/guides/routing/routers/free-router), [limits](https://openrouter.ai/docs/api_reference/limits), [structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs), [tool calling](https://openrouter.ai/docs/guides/features/tool-calling).

- OpenRouter exposes a unified API/catalogue, including `GET /api/v1/models`, pricing/context/modalities and supported parameters; it is another processor and selected upstream provider, not a privacy-neutral pass-through.
- `openrouter/free` dynamically/randomly routes among currently available free endpoints that match required features. The response identifies the model actually selected. Model choice, capacity, latency and capability availability can change.
- The current public free-variant rate table says 20 requests/minute and 50/day below $10 lifetime credits purchased; 20/minute and 1,000/day at/above $10. The higher daily tier can activate at $9 because of rounding. Account/endpoint exceptions and BYOK behavior apply; check `GET /api/v1/key` rather than treating this as a universal quota.
- Free collection membership and `:free` model IDs change. During this review the collection showed a different ranked set (including `nvidia/nemotron-3.5-super-vl:free`) than the prior dated examples. This validates treating it as a snapshot, not a fixed shortlist.
- Tool calling and JSON Schema structured output are only supported on eligible model/provider endpoints. The OpenRouter docs advise checking supported parameters and requiring them in routing preferences. Paid fallbacks/plugins may incur costs; an explicit free-only policy must exclude paid candidates and account for plugin charges.
- OpenRouter documents distinct credit/budget/rate-limit failures (including 402, 403 and 429) and response metadata/headers. The PIOS design doc recommends normalization/fail-closed behavior but does not yet map each class to a concrete retry/fallback policy.

No OpenRouter key, adapter, package or authenticated request exists in this review. Free availability, endpoint terms and privacy remain external, changing account/model properties.

## D. Recommended architecture and implementation status

**Recommendation:** use a provider-neutral task interface with separate provider adapters, capability metadata, task-level constraints, privacy class, price ceiling, explicit free-only policy, owner-approved paid fallback, usage/cost ledger and test fixtures. Store/return the actual selected model ID and classify provider-specific errors rather than equating invalid output with rate limits.

Already implemented: a narrow `AiProvider` interface, one Gemini adapter, model tiers/order, basic retry/fallback, DB request-count/cooldown state, JSON MIME request and task-specific validation.

Only documented/planned: OpenRouter adapter; dynamic model catalogue; provider-neutral task/capability selection; model lifecycle tracking; usage/cost/budget ledger; privacy-based routing; explicit paid-fallback approval; deterministic test/evaluation gates. No business feature can currently choose Gemini versus OpenRouter through normal runtime configuration.

# 6. Prompt Engineering and Prompt Catalogue Audit

Every file under `prompts/` was inventoried and runtime references were searched. Prompt loader: `src/ai/load-prompt.ts`; it requires frontmatter/version and replaces supplied `{{key}}` strings, but does not enforce all placeholders, reject unknown variables, protect delimiter collisions or persist a prompt hash.

| Exact path | Purpose / active owner | Inputs and expected output | Validation, untrusted-content handling and documentation |
|---|---|---|---|
| `prompts/system/core-agent.md` | **ACTIVE**; general chat and story explanation (`src/telegram/handle-text-message.ts`, `src/brief/explain-brief-item.ts`). | System behavior; concise plain text, honesty and feature boundaries. | Says user/reply content is untrusted and should not override rules. No output schema. Catalogued. |
| `prompts/tasks/answer-chat-message.md` | **ACTIVE**; normal text answer (`src/telegram/handle-text-message.ts`). | `current_time`, `message`, `replied_text`; expects plain answer. | Prompt marks text regions, no semantic validation; caller caps input and output. Catalogued. |
| `prompts/tasks/classify-user-message.md` | **ACTIVE**; intent/complexity classifier (`src/ai/classify-user-message.ts`). | `message`, `is_reply`, `replied_text`; JSON `intent`, `complexity`, `reason`. | Zod schema and reply-consistency check; prompt says message/reply are untrusted. Catalogued. |
| `prompts/tasks/choose-brief-stories.md` | **ACTIVE**; story selection (`src/brief/choose-stories-for-brief.ts`). | Hardcoded interests and feed stories; JSON picks with ID/category/line. | Zod bounds, ID range, uniqueness and category validation; prompt explicitly treats web stories as untrusted. Catalogued. |
| `prompts/tasks/explain-brief-item.md` | **ACTIVE**; brief item explanation (`src/brief/explain-brief-item.ts`). | Current time, story/source/trust/date/summary/page text; plain-language explanation. | Prompt says web text is untrusted and source claims should be attributed; no semantic/schema validation. Catalogued. |
| `prompts/tasks/classify-user-message-chatgpt.md` | **UNUSED VARIANT**; no runtime reference found. | Alternate classifier JSON contract. | Includes untrusted-input instructions; same parser could validate if manually selected. Misleading provider-specific filename in a Gemini-only runtime. Catalogued as unused. |
| `prompts/tests/classify-user-message-cases.json` | Test fixture consumed by `scripts/compare-prompt-versions-on-test-cases.ts`, not loaded by runtime. | Message/reply/expected-intent cases. | Data fixture; no model-independent test runner. Catalogued. |

Future prompt specifications in `docs/25-prompt-catalog.md` are correctly labeled **PLANNED**: news classification, brief selection/summarization, article explanation, source-aware research, job-description extraction/matching, career-profile analysis, CV tailoring, skill gaps, scholarship eligibility, Nigerian intelligence, paper analysis, opportunity detection, personal-memory extraction and weekly review. No such future prompts are active. Add a CV-health-check prompt and a distinct proactive event detection/planning/recommendation contract; the existing weekly-review entry only partially covers that area.

Current prompt safety uses instructions and markers, not a technical trust boundary. The model cannot itself execute tools in the current code, but prompt injection can still distort model-generated answers or picks. Only selected structured tasks are validated; plain chat/explanation claims are not checked against evidence.

# 7. RSS, Research and Intelligence Pipeline

The source-backed pipeline is documented accurately as a **basic feed collector and on-demand brief flow**, not a research engine:

- Feed rows contain URL, trust tier, enabled/check cadence and ETag/Last-Modified/check status. A helper inserts a fixed source list, but no current database state was verified.
- Manual `scripts/run-news-check-now.ts` calls source checks. No scheduler is wired.
- RSS/Atom/RDF parse; link/title/date cleanup; HTTPS canonicalization and tracking-parameter removal; duplicate canonical URLs dropped; SHA-256 title/summary fingerprint for edits.
- Feed check has timeout, user-agent, conditional requests, up to 50 items and an 8,000,000-character limit checked after the response body is fully read. Redirects are followed.
- Brief candidate selection includes only enabled, dated items in the requested window; it orders by trust tier then date and excludes items already attached to a brief.
- AI selects up to seven unique candidate IDs and returns category/one-line text; the output is schema-checked. Brief and copied items are saved transactionally; the default daily brief is reused for six hours. The bot stores a message link to the brief for reply-based link/explanation.
- Article reading extracts page text with Cheerio and caps it after fetching/buffering. The brief trust label indicates source class, not claim accuracy. There is no independent corroboration, claim-level evidence or semantic dedup.

**SSRF finding remains unresolved.** `src/news/read-story-page.ts` rejects some initial hostnames/literal IP forms, calls `fetch(... redirect: "follow")`, and checks `res.url` only after redirects have already completed. It does not resolve and reject private/link-local/reserved addresses or validate each hop before connecting. Thus post-fetch final-URL validation cannot prevent a request to a prohibited target during redirect handling. This is a code-level risk; no exploit was attempted. `src/news/check-one-source.ts` also follows feed redirects without equivalent destination validation; feed-source control is currently operator-side but should not be assumed safe.

Recommended before broadening: constrain protocol/port, resolve and block prohibited IPv4/IPv6 ranges, bind validated resolution to the connection to resist rebinding, validate each redirect before connecting, stream-cap bytes, limit redirect count and test only through a controlled local mock. Do not use the existing URL predicate as proof of SSRF protection.

# 8. Telegram Integration Verification

- Framework: Grammy and `@grammyjs/runner`.
- Commands: `/start` (returns status/chat ID) and `/brief` with optional 1–168-hour window. Text messages go to classifier then ordinary Gemini answer or explicit “not built” response for schedule/save/job search. Replies to brief messages support links and explanations.
- Owner gate: exact `ctx.chat.id === TELEGRAM_OWNER_CHAT_ID`; other chats are ignored. It does not check a sender identity separately or provide a general user/role model.
- Polling: default; started after Fastify listen in `src/index.ts`.
- Webhook: conditional `POST /webhooks/telegram` and Grammy secret-token validation. No `setWebhook` call or public webhook URL.
- Dedup: unique DB keys on Telegram update ID and chat/message pair; incoming insert conflict short-circuits middleware. Outgoing sends are stored afterward.
- Errors: `/brief` catches and logs, then sends a friendly retry message; text path catches model availability/general errors; bot catch logs. Typing-action errors are swallowed. No full workflow/restart test was performed.
- Owner report: BotFather creation/configuration and some local bot testing are **OWNER CONFIRMED**. Exact command and outcome evidence was not provided. Do not mark any particular flow as runtime-verified on that basis.

# 9. Security and Privacy Review

| Severity | Finding | Implemented control vs gap | Evidence/verification |
|---|---|---|---|
| **HIGH** | Article-fetch redirect/DNS SSRF risk; feed fetch follows redirects too. | Initial article hostname/literal checks, timeouts, content-type and size checks exist. No per-hop redirect check or resolved-IP/private-range policy; final URL is checked too late. | Verified in `src/news/read-story-page.ts` and `check-one-source.ts`; no exploitation/network test. |
| **MEDIUM** | Unauthenticated `/health/db` returns database error cause. | Error is logged, but response also includes code/cause; no route authentication or deployment exposure check. | Verified in `src/server.ts`; route not tested externally. |
| **MEDIUM** | No enforced application spend ceiling or reliable RPM limiter. | Hardcoded daily counts and five-minute cooldown exist; RPM values are unused; provider fallbacks can consume another model. | Verified in `src/ai/available-gemini-models.ts` and `count-model-requests.ts`; no live quota use. |
| **MEDIUM** | Untrusted feed/page/message text reaches model prompts. | Prompts instruct the model to ignore embedded instructions; selected JSON is parsed/validated. Delimiters are not isolation, and generic answer/explanation has no semantic evidence validator. | Verified in prompt files and callers; no prompt-injection test in current review. |
| **MEDIUM** | Telegram authorization is narrow and stored message text has no retention/deletion feature. | Single configured chat ID gate and update dedup exist. No general user model, per-user ownership FK, retention job or deletion/export workflow. | Verified in Telegram middleware/schema; no data-retention runtime test. |
| **MEDIUM** | Provider privacy varies by model/tier. | Current code sends prompt content to Google; no provider privacy selector. OpenRouter would add routing/upstream parties. | Provider terms were reviewed publicly; owner account policy/settings were not inspected. |
| **LOW/MEDIUM** | Secrets management, logs and recovery are incomplete. | `.env` is ignored; config requires credentials; message bodies are not routinely logged by bot. No secret rotation, encrypted backup/restore, retention, CI security scan or production redaction policy was found. `console.*` and provider/database error logging remain. | `.gitignore` and source inspected; no secret value or local `.env` content read. |
| **NO FINDING / NOT FORMALLY AUDITED** | SQL injection. | Application queries use Drizzle parameterized expressions; no interpolated user value into raw SQL was identified in inspected paths. This is not a formal exhaustive security certification. | Static source review only. |

Implemented controls must not be confused with planned safeguards. Uploaded CV/document security, provider-data policy, backup encryption, rate limits, API authentication, retention and deletion are future requirements, not current protections.

# 10. Testing and Runtime Verification

There is no package `test`, lint or CI script. Existing checks are ad hoc `tsx` scripts. Current-review results:

| Command executed in this review | Result | Meaning / exit behavior |
|---|---|---|
| `npm run typecheck` | **PASS, exit 0** | TypeScript no-emit application check only. |
| `npm run typecheck:scripts` | **PASS, exit 0** | TypeScript no-emit scripts check only. |
| `.\node_modules\.bin\tsx.cmd scripts\test-feed-parsing.ts` | **20 PASS lines; exit 0** | URL cleanup, RSS/Atom parse, dates and content hash; local fixture only. |
| `.\node_modules\.bin\tsx.cmd scripts\test-brief-message-format.ts` | **9 PASS lines; exit 0** | Brief formatting and length; no DB/network. |
| `.\node_modules\.bin\tsx.cmd scripts\test-brief-reply-parsing.ts` | **14 PASS lines; exit 0** | Reply intent/item parsing; no DB/network. |
| `.\node_modules\.bin\tsx.cmd scripts\test-overlapping-message-tracking.ts` | **6 displayed results matched expected values; exit 0** | Prints scenarios but does not assert/fail automatically. |

The four scripts above are local/ad hoc, not a standard automated test suite. Their `failures` counters only change printed output; they do not consistently set a nonzero process exit status. The overlap script prints expected values without a failure counter. The observed results were reviewed directly.

Other test-like scripts inspected; **not executed in this review**:

| Exact file / typical invocation | Purpose and risk | Current-review status; exit reliability |
|---|---|---|
| `scripts/test-classify-user-message.ts` / `npx tsx scripts/test-classify-user-message.ts` | Parser cases, then real Gemini classifications; imports DB/provider config. | Not run; external API/config required; printed expectations are not a reliable failure exit. |
| `scripts/test-choose-brief-stories.ts` | Parser fixtures, then DB stories and Gemini choice. | Not run; DB and model; parser failures print rather than consistently failing process. |
| `scripts/test-brief-saving-and-reuse.ts` | Reads live stories, creates brief/items, verifies reuse, deletes created brief. | Not run; mutates DB; printed expectations do not reliably fail process. |
| `scripts/test-brief-reuse-rules.ts` | Creates test briefs, calls real query/reuse behavior, deletes rows. | Not run; DB writes; printed expectations do not reliably fail process. |
| `scripts/test-reply-finds-the-right-entity.ts` | Inserts/finds/deletes generic entity link. | Not run; DB write/delete; output-based, no assertion framework. |
| `scripts/test-model-request-counting.ts` | Pure quota-filter example plus DB insert/update/read/delete. | Not run; DB writes; output-based. |
| `scripts/test-ask-ai-with-fallback.ts` | Fake-provider paths, DB quota rows and a real Gemini request. | Not run; DB/API and consumes real model quota; output-based. |
| `scripts/test-telegram-webhook-locally.ts` | Posts fake update to local webhook, checks secret/dedup and cleans message rows; text path may call classifier/Gemini. | Not run; running server, DB and provider configuration required; prints status rather than asserting. |
| `scripts/test-new-and-edited-stories-are-detected.ts` | Deletes/edits actual stored news rows, fetches source, attempts cleanup. | Not run; unsafe against unknown/non-disposable DB and live source; cleanup is not a safety boundary. |
| `scripts/test-reading-story-pages.ts` | Local URL/extraction checks, then reads stored brief URLs from DB and fetches external pages. | Not run; the combined script is not offline or SSRF coverage; assertions only print. |
| `scripts/dup-test.ts` | Inserts same fake Telegram update twice and deletes test row. | Not run; DB mutation; output-based. |

Additional integration/security gaps: isolated migration/schema tests; owner-gate and webhook behavior; DB persistence/recovery; controlled Gemini adapter/error/method tests; full feed-check and brief delivery; scheduler/retry/concurrency; job/CV/document security and provenance; redirect/DNS SSRF mock tests; rate/cost enforcement; deletion/retention. No network, database, Gemini, Telegram or deployment test was executed in this review.

## Other scripts and utilities inventoried

These are not a test suite and may use live state/services. None was executed here:

- `scripts/add-test-news-sources.ts` — inserts fixed feed sources and lists rows (DB write).
- `scripts/ask-gemini-one-question.ts`, `scripts/call-one-gemini-model-and-show-errors.ts` — direct Gemini probes.
- `scripts/check-which-news-feeds-work.ts` — external feed probes.
- `scripts/compare-prompt-versions-on-test-cases.ts` — sends fixture cases to Gemini, waits between cases, reports classification; requires prompt names.
- `scripts/db-test.ts`, `scripts/db-tables.ts`, `scripts/db-messages.ts` — DB connectivity/table/message inspection.
- `scripts/list-gemini-models-for-my-key.ts` — authenticated model-list request; not used because it sends a credential to Google.
- `scripts/run-news-check-now.ts` — manually fetches feeds and writes source/items state.
- `scripts/show-current-date-and-time.ts`, `scripts/show-model-order-and-quota-day.ts` — local date/model-order inspection.
- `scripts/show-gemini-usage-today.ts`, `scripts/show-saved-briefs.ts`, `scripts/show-saved-news.ts`, `scripts/show-stories-published-in-last-24-hours.ts` — query configured DB.
- `scripts/telegram-me.ts` — authenticated Telegram `getMe` request.

# 11. Local Development and Configuration Review

- `package.json` scripts: `dev`, `build`, `start`, `typecheck`, `db:generate`, `db:migrate`, `typecheck:scripts`; no `test` or lint script.
- Node requirement: README says Node 20.6+ because `process.loadEnvFile()` is used. This is an inferred minimum; no manifest `engines` range pins it.
- `.env.example` includes `NODE_ENV`, `PORT`, `LOG_LEVEL`, `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_MODE`, and `GEMINI_API_KEY`. Names/defaults match `src/config.ts`; required secret fields are placeholders.
- Config requires PostgreSQL, Telegram and Gemini values at startup. Default Telegram mode is polling. Webhook secret is required even in polling mode.
- `npm ci`, migrations, `npm run dev`, production build/start, and integration tests were not run in this review. `npm run db:migrate` changes the selected DB and must not target an unknown or production DB.
- `.env` exists in this workspace and `git check-ignore` reports it ignored (`!! .env`). Its content was not read or printed. No credentials were found in scanned docs/example files; the only connection-string-shaped example is a placeholder.

# 12. Future PIOS Product Requirements

The documents preserve most of the supplied vision as future scope: personal intelligence/context, technology, Nigerian technology/policy, scholarships/opportunities, career/jobs, GitHub, CV/documents, applications, research papers/library, productivity/reminders, opportunity radar, action intelligence and bounded autonomy. `docs/00`, `01`, `02`, and domain specifications explicitly separate vision from implementation.

CV scope is comparatively thorough in `docs/01-product-requirements.md` and `docs/15-cv-and-document-intelligence.md`: owner-approved master facts and provenance; preserve original; job-description extraction; evidence-backed matching and genuine gaps; no fabricated claims; tailored versions with diff/explanation; DOCX/PDF; review and approval before use/submission; deletion/export and tests. None is implemented.

**Missing requirement:** Layer 14 in the original roadmap includes a CV health check alongside GitHub integration. The current roadmap row and `docs/14` do not define what the health check evaluates, its evidence/input, output, quality measure or acceptance test. Add it as a planned requirement before calling the baseline a complete record of the original scope. Also decide whether CV health checks are a profile layer (13/14) or a document/CV feature (17).

# 13. Documentation Consistency Review

- **Layer counts/status:** README, roadmap, development status and handover consistently say partial through Layer 7; 12/7/5/1 phase grouping verified. Layer 20/22 are scaffolds only.
- **Stack/version:** package lock matches `docs/04`; manifest has no engine range as documented.
- **Provider/model:** `docs/10` matches the four configured IDs and explains Gemini-only runtime; official model research is dated. Project access is not asserted.
- **Environment:** environment names/defaults agree across config, README, `.env.example`, docs/06–07 and Telegram docs. Replace “placeholder-only” with “credentials are placeholders; ordinary defaults are examples.”
- **Routes/commands:** docs show `/health`, `/health/db`, optional `/webhooks/telegram`, `/start`, `/brief` and text/replies; these match source search.
- **Tables/migrations:** eight table definitions and seven migrations agree with docs/08 and status docs. No live schema is claimed.
- **Local startup:** commands align with package scripts and runtime mode; migration and external-service risks are cautioned.
- **Security:** maintained docs consistently classify article-fetch redirect/DNS handling as a risk. The current source confirms the final-URL check happens after automatic redirects.
- **Roadmap sequence:** docs/23 and HANDOVER prioritize SSRF and safe tests, then scheduler. The audit's final exact-next-task line elevates scheduler despite its own priority list. Use maintained docs, retain audit as historical and reconcile that summary when authorized.
- **CV:** master profile, job matching and CV tailoring are covered; CV health-check requirement is missing.
- **Prompts:** all seven files are catalogued; planned prompt tasks remain clearly distinguished from active templates.
- **Relative links:** no broken relative Markdown links found across the 30 existing Markdown files checked. External links were selectively fetched for Gemini/OpenRouter research; this was not a full link-availability crawl.

# 14. Git and Change-Scope Verification

At the start of this review:

- `git rev-parse HEAD` returned `2487ccade33146e9b663857702552a7d909dcb31`; branch was `master`.
- `git diff --name-status` was empty; no tracked files were modified.
- `git status --short` showed untracked `.env.example`, `CHANGELOG.md`, `HANDOVER.md`, `PIOS_COMPREHENSIVE_PROJECT_AUDIT.md`, `README.md`, `docs/`, and `layer7-review-bundle.txt`.
- The documentation files/audit were already present as untracked at review start. The `layer7-review-bundle.txt` was pre-existing and was not opened, changed or deleted.
- `.env` is ignored. Its values were not inspected.

During this review, source, schema, migration, dependency, lockfile, environment, prompt and existing documentation files were not modified. The only new repository file created is this verification report. The report itself is expected to appear as untracked until the owner chooses to add it.

# 15. Final Findings and Approval Recommendation

## A. What is correct and ready?

- Product vision and planned requirements are explicitly separated from current implementation.
- Current architecture, endpoints, config names, database tables/migrations, Telegram flows, Gemini IDs and feed/brief behavior are substantially consistent with the inspected code.
- Planned V1–V3 domains are not represented as implemented.
- Security, provider privacy, testing, deployment and operational limitations are described with appropriate caveats.
- All 26 topic files and all seven prompt/fixture files exist; all internal relative links checked resolve.
- Typechecks and four safe local scripts passed during this review.

## B. What needs correction?

1. Add the missing **CV health check** requirement and acceptance criteria to the Layer 14/career documentation and prompt plan.
2. Describe `.env.example` as containing credential placeholders plus non-secret example defaults—not placeholders only.
3. Reconcile the historical audit's “exact next task” wording with its own security-first priority list; do not promote Layer 8 ahead of SSRF/test safety without an explicit decision.
4. Explicitly note in AI docs that current code does not enforce its declared RPM values; specify error-class/retry policy before adding OpenRouter.
5. State prominently that all baseline docs are currently untracked in this workspace; commit/publish them if they are to be the shared source of truth. No such change was made in this review.

## C. What needs additional evidence?

- Live PostgreSQL connection/schema/migration state and isolated DB lifecycle.
- Each Telegram command, owner gate, duplicate behavior, webhook secret and outgoing persistence.
- Current Gemini project model availability, `supportedGenerationMethods`, quotas, terms and account tier; no authenticated API request was made.
- Current feed source configuration, network collection and complete `/brief` path.
- Deployment, monitoring, backups/restore, secrets rotation and production network boundaries.
- Any scheduler, job/CV/document/scholarship/research/proactive feature—the repository currently has no such implementation.
- Any claim that the bot has a specific passing command-level test; only the owner’s general local-test statement is available.

## D. What should be fixed first?

1. **Security:** implement and test per-hop redirect plus DNS/IP protection for article/feed retrieval; ensure prohibited private destinations are never contacted. Do not attempt this against production or real internal services.
2. **Testing boundary:** provide a disposable DB, safe fixtures/cleanup, assertions that set nonzero exit status, and CI for deterministic tests. Add isolated redirect/security tests.
3. **Documentation:** add the CV-health-check scope, correct `.env.example` wording, and reconcile next-step guidance.
4. **Layer 8:** implement persistent scheduler/worker, idempotency, bounded retries, restart recovery and observability, then schedule source checks and daily briefs/watchers.

## E. Approval decision

**APPROVED WITH MINOR CORRECTIONS — as a development reference for the current local prototype only.** The key qualification is that the docs are mostly evidence-based and candid, but the CV-health-check omission and a few phrasing/priority inconsistencies should be corrected before calling the baseline complete against the original roadmap. This is **not** production approval, security certification, or proof that any live integration works.

## F. Recommended next development checkpoint

Close the article-fetch/feed-fetch SSRF boundary and establish isolated tests first. The current article reader automatically follows redirects and validates the final URL afterward; this control gap should be closed before exposing the flow or expanding sources. Then implement Layer 8 in a disposable test environment and connect scheduled collection/brief delivery. Do not silently skip the security and test prerequisites just to advance the layer number.

## Review metadata and limitations

- **Review date:** 2026-12-26.
- **Repository commit:** `2487ccade33146e9b663857702552a7d909dcb31` (`master`).
- **Working tree clean before inspection?** No. It already contained untracked docs/template/audit files and the pre-existing `layer7-review-bundle.txt`; tracked diff was empty.
- **Tests executed during this review:** `npm run typecheck`, `npm run typecheck:scripts`, `scripts/test-feed-parsing.ts`, `scripts/test-brief-message-format.ts`, `scripts/test-brief-reply-parsing.ts`, and `scripts/test-overlapping-message-tracking.ts`. All typechecks and printed cases passed; the ad hoc scripts do not all fail the process on a failed assertion.
- **Files/resources inspected:** all five root baseline files listed in §2; all 26 `docs/00`–`docs/25` files; `package.json`, `package-lock.json`, `tsconfig.json`, `scripts/tsconfig.json`, `drizzle.config.ts`, `.gitignore`, `.env.example` (not `.env` contents); all seven prompt/fixture files; all seven SQL migrations, seven Drizzle snapshots and `_journal.json`; current Git status/history; application config/server/entrypoint, DB client/schema, AI adapter/model/fallback/prompt loader/validation/counting, Telegram bot/store/handlers/entity/reply/overlap, news parser/cleanup/fetch/check modules, brief selection/build/format/persistence/reply modules; and the project scripts inventory. Test and operational script paths are enumerated in §10.
- **Limitations:** no live DB/provider/Telegram/feed/deployment state was checked; no authenticated provider request was made; no security exploit was attempted; no production logs/config were inspected. The working tree contains untracked baseline documentation that is not in the current commit. This report records static/code/config review and the specifically listed local test results only.

# 16. Documentation Correction Follow-up

This follow-up records the documentation-only corrections made after the original review. It does not re-audit application behavior or change the evidence boundaries in §§1–15.

| Finding from original review | Correction and current boundary |
|---|---|
| Layer 14 omitted “CV health check.” | Restored the original Layer 14 name in the roadmap and added a planned specification for inputs, evaluation, output, evidence/provenance, and acceptance criteria in `docs/14-career-and-job-intelligence.md`; `docs/15-cv-and-document-intelligence.md` links to the scope, and `docs/25-prompt-catalog.md` defines the future prompt contract. No CV health-check functionality is implemented. |
| `.env.example` was described as placeholder-only. | Updated maintained setup/configuration/security/repository/changelog text: credentials and sample DSN values are replacement placeholders; non-secret configuration values are example defaults. No environment file or values were changed. |
| RPM configuration could imply enforcement. | `docs/10-ai-provider-and-model-architecture.md` now explicitly states that configured RPM values are not enforced by the current runtime eligibility filter. No application code changed. |
| Historical audit's exact-next-task wording conflicted with safer current sequencing. | Current maintained docs prioritize SSRF remediation and isolated testing before Layer 8. The historical audit's original findings and exact-next-task conclusion remain unchanged; a clearly dated follow-up explains current sequencing without claiming implementation. |
| Baseline Git state needed to be explicit. | Current documentation states that baseline files are untracked and unstaged as of 2026-12-26. Git status at this follow-up showed no tracked or staged changes; the pre-existing `layer7-review-bundle.txt` remains untouched. |

## Files changed in the documentation follow-up

`README.md`, `HANDOVER.md`, `CHANGELOG.md`, `PIOS_COMPREHENSIVE_PROJECT_AUDIT.md`, `docs/02-roadmap.md`, `docs/05-repository-structure.md`, `docs/07-configuration-and-environment.md`, `docs/10-ai-provider-and-model-architecture.md`, `docs/13-scheduler-and-automation.md`, `docs/14-career-and-job-intelligence.md`, `docs/15-cv-and-document-intelligence.md`, `docs/20-security-and-privacy.md`, `docs/23-development-status.md`, `docs/24-technical-decisions.md`, and `docs/25-prompt-catalog.md`. This report was also updated. No application code, dependency manifest/lockfile, configuration, environment file, schema, migration, or `layer7-review-bundle.txt` was changed.

