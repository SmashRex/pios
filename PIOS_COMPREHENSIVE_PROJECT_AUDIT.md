# PIOS Comprehensive Project Audit

**Audit date:** 2026-12-26  
**Repository examined:** `personal-intelligence-os` (Git branch `master`)  
**Scope:** Tracked first-party files, root configuration, all source modules, scripts, prompts, Drizzle migrations and schema snapshots, Git history, and the existing untracked `layer7-review-bundle.txt`. Dependencies under `node_modules` were treated as installed third-party packages, not first-party application code.

## 1. Executive Summary

PIOS is a TypeScript/Node.js application whose implemented product surface is currently a single-owner Telegram bot. It has a Fastify server, PostgreSQL/Drizzle data access, a Gemini-backed chat path, RSS/Atom collection utilities, and an on-demand news brief flow with stored brief items and reply-based links/explanations.

The repository does **not** establish that the advertised MVP is complete. The newest code commit is a Layer 7 brief-format/schema update. Layers 1–7 have code, but end-to-end runtime verification was not performed; Layers 8–25 are absent or, in a few cases, represented only by labels or generic scaffolding. There is no scheduler, email sender, document/CV pipeline, jobs or scholarship model, user career profile, application tracker, or proactive agent loop.

**Verified in this audit:** both TypeScript no-emit checks passed; four isolated local scripts reported all their checks passing (feed parsing, brief formatting, brief-reply parsing, and overlap tracking). These results do not verify the live database, Gemini, Telegram, feed retrieval, deployment, or the complete user workflow.

**Current development stage:** partial Layer 7: an on-demand brief and related interaction paths exist in code. The repository is not a verified production deployment or complete MVP.

**Important security observation:** article retrieval checks a URL before fetching but follows redirects and checks the final URL only after the request. Because feed-supplied article URLs can reach this path, private-network access is a potential SSRF risk. This is a code-level finding; no exploit or deployment reachability was tested.

The audit is discovery-only. No source, migration, configuration, or existing documentation files were changed. This report is the requested new deliverable. The pre-existing untracked `layer7-review-bundle.txt` was left untouched.

## 2. Original Project Vision

**DOCUMENTED — user-provided project brief, not evidence of implementation.** PIOS is intended to be private, proactive personal intelligence infrastructure, primarily operated through Telegram. Its intended domains include technology and AI, Nigerian policy and technology, scholarships and opportunities, career/jobs/CVs, research intelligence, and personal memory/productivity.

The intended system should gather and assess source material, relate it to personal goals, preserve useful knowledge, identify opportunities, and support decisions. The aspirational CV workflow includes evidence-backed tailoring, downloadable DOCX/PDF versions, version history, genuine skill-gap reporting, and user approval without fabricating qualifications. The current repository does not implement that workflow (see Sections 11–12).

## 3. Product Goals and Intended Features

The roadmap in the user-provided brief divides 25 layers into MVP (1–12), V1 (13–19), V2 (20–24), and V3 (25). That roadmap is treated here as the planned scope. Repository evidence—not roadmap labels or commit titles—determines implementation status.

The strongest current product path is:

1. Receive an owner Telegram message through polling or a configured webhook.
2. Store the incoming message and ignore duplicate updates.
3. For ordinary text, ask Gemini to classify intent, then either say a classified feature is not built or generate a general answer.
4. For `/brief`, select recent feed items, ask Gemini to choose and summarize a limited number, save a brief and its items, then send it.
5. When the owner replies to a linked brief, return stored links or fetch and explain an article page.

This is a useful prototype but not the wider personal intelligence infrastructure described in the brief.

## 4. Current Repository Structure

The repository has 97 tracked files: 37 under `src/`, 33 under `scripts/`, 15 under `drizzle/` (SQL migrations plus metadata), 7 under `prompts/`, and 5 root configuration/lock files. Relevant first-party layout:

| Area | Contents |
|---|---|
| Root | `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `drizzle.config.ts` |
| `src/` | `index.ts`, `server.ts`, `config.ts`, `current-date-and-time.ts` |
| `src/ai/` | Gemini provider, model fallback/quota tracking, prompt loading, classification and JSON validation |
| `src/brief/` | candidate selection, AI selection, formatting, persistence/reuse, and reply parsing/explanation |
| `src/db/` | PostgreSQL pool and Drizzle schema |
| `src/news/` | feed parsing/cleanup, feed fetching, and article-page retrieval |
| `src/telegram/` | bot construction, persistence, message handling, entity links, reply resolution and overlap tracking |
| `prompts/` | system/task prompts and classifier examples |
| `drizzle/` | seven SQL migrations and seven generated snapshots plus journal |
| `scripts/` | manual operations, integration probes, and ad hoc checks/tests |

No tracked README, architecture document, changelog, ADR, test-runner configuration, CI workflow, Dockerfile, compose file, or deployment manifest was found. `node_modules/` exists locally. A local `.env` exists but is ignored by Git; only variable names are recorded in this report, never values.

`layer7-review-bundle.txt` is an untracked snapshot/bundle containing copies of selected Layer 7 files. It is not a tracked source of truth and was not edited.

## 5. Actual Technical Architecture

### Backend and request lifecycle

- Runtime: Node.js with TypeScript, ECMAScript modules, strict TypeScript configuration.
- Framework: Fastify 5; Pino logging, pretty transport in development.
- Entry point: `src/index.ts` constructs the Telegram bot and Fastify server, listens on `0.0.0.0`, then starts Grammy long polling only in `polling` mode.
- HTTP routes: `/health`, `/health/db`, and conditional `POST /webhooks/telegram`. No other application API is registered (`src/server.ts`, `buildServer`; webhook registration at lines 41–47).
- `GET /health/db` executes a simple database query; its error response includes database error code/cause text.
- Errors in Telegram handlers are generally logged and converted to brief user-facing fallbacks. Several components use `console.*` rather than one structured logger.
- No process shutdown hooks for closing the PostgreSQL pool, bot runner, or Fastify server are visible.

### Architecture diagram (observed paths)

```text
Telegram
  ├─ long polling (default mode) ──────┐
  └─ webhook POST /webhooks/telegram ──┤
                                       v
                             Grammy middleware/handlers
                             ├─ owner chat gate
                             ├─ deduplicate + persist message
                             ├─ /start
                             ├─ /brief ──> brief candidate query
                             │              └─ Gemini selection/format
                             │                   └─ PostgreSQL briefs/items
                             └─ text/reply ──> Gemini classifier/answer
                                              └─ optional linked brief lookup
                                                   └─ article-page fetch
PostgreSQL <────────────────────────────────────────┘
Gemini API <──────────────── classification, answers, brief selection/explanation

Manual script ──> RSS/Atom source fetch ──> parse/deduplicate/update ──> PostgreSQL
                  (not wired to the running app or a scheduler)
```

### Deployment and configuration

Configuration is parsed with Zod in `src/config.ts`; required settings include `DATABASE_URL`, Telegram token/owner chat ID/webhook secret, and Gemini API key. The file attempts to load `.env` and otherwise expects platform-provided variables. There is no checked-in `.env.example` or environment-variable documentation. `.gitignore` excludes `.env`, `node_modules`, and `dist`.

`drizzle.config.ts` also loads `.env` and requires a database URL. The driver is generic PostgreSQL; a historical commit message says migrations were applied to Neon, but the current live provider/database state was not queried or verified. No deployment/backup/recovery configuration was found.

## 6. Database and Data Model Audit

The application uses `pg` with a PostgreSQL pool (maximum five connections) and Drizzle ORM. Eight tables are represented in `src/db/schema.ts`:

| Table | Observed purpose and limits |
|---|---|
| `users` | UUID, display name, optional unique Telegram chat ID. No application lookup or user ownership relationships were found. |
| `telegram_messages` | Direction, chat/message/update IDs, reply-to ID, optional text, timestamp. Unique update ID and chat/message pair provide duplicate prevention. |
| `telegram_message_entity_links` | Generic entity type/ID attached to one chat/message pair. No foreign key to domain entities. |
| `gemini_model_daily_usage` | Model/day request count and last rate-limit timestamp. |
| `news_sources` | Feed URL, trust tier, enabled flag, polling interval, HTTP validators, last-check/error/backoff state. |
| `news_items` | URL/canonical URL, title/summary, publish time, content hash, setup flag and observation times. Canonical URL unique; source foreign key cascades. |
| `briefs` | Brief kind/text, stories offered, model/prompt versions, creation time. |
| `brief_items` | Ordered copies of story title/source/URL/date plus optional category/line/legacy `why`; brief deletion cascades and source story deletion sets its ID null. |

Seven migrations evolve the schema from `users` through messages, entity links, Gemini usage, news, briefs, and later brief category/line columns. Snapshot summaries match the same eight-table progression. Migrations show no explicit secondary indexes beyond primary/unique constraints; there are no tables for persistent jobs, reminders, documents, CVs, jobs, applications, scholarships, research library, watchers, or action queues.

No live database inspection or migration execution was performed. The repository contains no foreign-key relationship between messages and users, and `users` is not used by the observed Telegram flow. Brief/source ownership is effectively global to this one-owner deployment. No retention or cleanup path was found.

## 7. AI Integration Audit

`src/ai/ai-provider.ts` defines provider/request/result interfaces and typed rate-limit/unavailable errors. The runtime provider wired into `askAiWithFallback` is `geminiProvider`; model fallback is across configured Gemini model IDs, not across multiple providers. The optional provider parameter is used to enable test doubles.

Observed behaviors:

- `src/ai/gemini-provider.ts` calls the Gemini HTTP API with an API-key header, applies an abort timeout, retries selected network/overload failures once, and returns text/token counts.
- `available-gemini-models.ts` defines routine/heavy tiers and daily/RPM limits. `count-model-requests.ts` persists daily counts and five-minute rate-limit cooldowns. The RPM field is not enforced by the observed filter; daily counts/cooldowns are estimates and not concurrency-safe reservations.
- `ask-ai-with-fallback.ts` tries eligible models and logs request/cooldown tracking failures without suppressing a usable answer.
- `classify-user-message.ts` validates classifier JSON with Zod; brief selection likewise validates structured AI output and item IDs.
- Chat answers and story explanations are free text truncated before Telegram delivery; no schema, citation verifier, factuality checker, or general response validation is present.
- Prompt templates use YAML-like `id`/`version` headers, and `load-prompt.ts` substitutes exact `{{key}}` strings. Brief records retain model and prompt version; chat calls only log them.
- The runtime classifier loads `classify-user-message.md`. `classify-user-message-chatgpt.md` is a second, more detailed prompt file with no discovered runtime reference.
- `OWNER_INTERESTS` is hardcoded and explicitly temporary pending Layer 13. The system prompt itself tells the model not to claim access to personal records that it does not have.

No externally hosted Gemini call, quota behavior, model availability, cost, or answer quality was tested. Token counts are returned by the provider but not persisted as cost/usage analytics beyond request counts.

## 8. Telegram Integration Audit

`src/telegram/bot.ts` applies an exact configured owner-chat-ID gate, marks messages overlapping before per-chat sequentialization, stores incoming updates, and stops duplicate updates when the insert returns no row. `store.ts` sends and stores bot replies. Database unique constraints enforce update/message idempotence.

`/start` returns an online message and chat ID. `/brief` accepts an optional 1–168 hour window (default 24), obtains a brief and sends it. `handleTextMessage` classifies normal text and answers via Gemini; schedule/reminder, save, and job-search intents are explicitly mapped to “not built” responses.

Both webhook and polling code exist. Polling is the config default. In webhook mode Fastify registers Grammy’s webhook callback with the configured secret token; no call to Telegram’s `setWebhook` API or deployment URL setup is implemented. The local webhook script is not an isolated test: it requires a running server and configured database and writes/deletes test rows. It was not run.

The bot stores plain text and reply IDs but no broader data ownership linkage. It handles only text messages in the generic route. No Telegram integration test against a test bot was run.

## 9. Research Engine Audit

The implementation is a basic RSS/Atom news collector, not a full research/evidence engine:

- `parse-feed.ts` recognizes RSS, Atom, and RDF items, canonicalizes URLs, extracts basic text/date fields, and drops linkless/duplicate items.
- `feed-item-cleanup.ts` strips common tracking parameters, normalizes URLs to HTTPS, removes simple HTML markup, caps text, and fingerprints title/summary.
- `check-one-source.ts` fetches one source with timeout, user-agent, ETag/Last-Modified support, an 8 MB text cap and 50-item limit; it classifies new/changed/unchanged items and updates source health state.
- `check-due-sources.ts` checks enabled/due sources sequentially, spaces requests by one second, and exponentially increases the next check interval up to eight times the configured base interval.
- `run-news-check-now.ts` is the only discovered caller of the collector; it is a manual script. There is no running service hook or scheduler to invoke it automatically.
- `read-story-page.ts` extracts headings/paragraphs/list text from HTML when explaining a brief item. It does not provide a general document ingestion/search service.

Canonical URL uniqueness is database-enforced. Content changes are identified by title/summary hash; no semantic deduplication, research classification pipeline, evidence graph, relevance scoring outside brief prompt selection, source claim verification, or citation store exists. Source trust tiers are labels supplied in the prompt, not verification of each claim.

The local parser test passed. Actual feeds, source records, scheduled checks, and collected story quality were not verified against a live database or network.

## 10. Scheduler and Automation Audit

No scheduler library, persistent jobs table, worker, cron configuration, `setInterval` loop, background queue, or retry/dead-letter mechanism for application tasks was found. Source polling has a persisted last-check/failure counter and backoff **when the manual collector is invoked**, but that is not a scheduler. Daily brief delivery, feed polling, watchers, retries across restarts, and timezone-aware scheduled tasks are not operationally wired.

`current-date-and-time.ts` formats dates in `Africa/Lagos`; Gemini quota dates use `America/Los_Angeles`. These are formatting/quota helpers, not timezone-aware job scheduling.

## 11. Career and Job Intelligence Audit

No career-profile table, GitHub integration, job-source collector, job model, job matching/scoring, job alert, or application tracker was found. The message classifier recognizes `job_search`, but `handle-text-message.ts` responds that job searches are not built. Generic entity-link types mention jobs as a future possible entity only.

## 12. CV Intelligence and Document Management Audit

**CV tailoring is NOT IMPLEMENTED.** The repository does not contain a master career profile, CV/document table, upload route, file storage, extraction pipeline, job-description processor, CV comparison/tailoring workflow, generated-document pipeline, approval/review flow, or version history.

There are no DOCX/PDF-generation or upload/storage dependencies in `package.json`. The only file-related functionality is reading local prompt files and fetching external HTML for a brief explanation. There is no document search or persistent personal document store. AI prompts do not connect to CV or job data and therefore cannot perform evidence-backed tailoring. The system prompt directs the chatbot not to claim access to records, but this is not an implementation safeguard for a future CV feature.

Required CV capabilities that remain absent include source-grounded matching to a master profile, non-fabrication constraints validated against evidence, genuine skill-gap analysis, user review/approval, downloadable DOCX/PDF output, and preserving original/versioned documents.

## 13. Scholarship and Opportunity Intelligence Audit

No scholarship/opportunity entity, eligibility rules, deadline model, source polling workflow specific to opportunities, alerting, or persistence was found. “Opportunities” is a generic brief category and scholarship/programmes appear in hardcoded owner interests and prompt guidance. Those labels do not provide eligibility or deadline intelligence.

## 14. Personal Memory and Productivity Audit

The system persists Telegram message text and generic links from messages to arbitrary entity IDs. Reply handling can retrieve the saved text of a replied-to message. Brief messages link to stored brief records, and reply parsing allows the owner to request a link or explanation for a numbered story.

This supports limited conversation context and “expand this” for brief items, not a personal knowledge graph or profile. There is no semantic/vector search, memory extraction, profile memory, schedule, calendar, tasks, reminders, progress tracking, retention/cleanup, or document retrieval.

## 15. Complete 25-Layer Roadmap Status

Statuses reflect repository evidence and the checks in Section 18. “Partially complete” is used when code exists but scope or operational verification is incomplete. Commit titles and the user-provided roadmap are historical/planning evidence, not proof of deployed functionality.

| # | Layer / planned responsibilities | Status | Evidence and limitations |
|---:|---|---|---|
| 1 | Foundation: Fastify, config, logging | **PARTIALLY COMPLETE** | Fastify entry/server, Zod config and Pino exist (`src/index.ts`, `src/server.ts`, `src/config.ts`). Typechecks pass; runtime startup/health routes were not exercised; shutdown handling is absent. |
| 2 | PostgreSQL, Drizzle, migrations | **PARTIALLY COMPLETE** | Pool, eight-table schema, seven migrations/snapshots exist (`src/db/`, `drizzle/`). No live DB or migration was verified; historical Neon mention is only a commit message. |
| 3 | Telegram input/output, webhook, deduplication | **PARTIALLY COMPLETE** | Polling/webhook branches, secret callback, owner gate, stored messages and unique duplicate protection exist (`src/telegram/bot.ts`, `src/telegram/store.ts`, `src/server.ts`). No live Telegram/webhook verification or automatic webhook registration. |
| 4 | Message/entity memory; “expand this” | **PARTIALLY COMPLETE** | Message history and generic entity links/reply resolution exist. Brief-item links/explanations are implemented in code. No durable profile/knowledge memory; DB-backed end-to-end behavior unverified. |
| 5 | AI provider abstraction, Gemini, prompts | **PARTIALLY COMPLETE** | Gemini integration, model fallback, prompts and checked classifier/brief JSON exist. Runtime is Gemini-only; no provider switching, general answer validation or live model verification. |
| 6 | Research engine: sources, deduplication, evidence | **PARTIALLY COMPLETE** | RSS/Atom parser, canonical-URL dedup, content hashes, source health and manual fetch script exist. Local parser checks pass. No scheduler, research evidence model, semantic dedup, fact verification, or live feed verification. |
| 7 | Daily brief and topic watchers | **PARTIALLY COMPLETE** | On-demand `/brief`, item selection/storage/reuse, and reply links/explanations exist. No scheduled delivery or topic-watcher subscriptions/alerts. DB/Gemini/Telegram workflow not verified. |
| 8 | Persistent scheduler, retries, background jobs | **NOT IMPLEMENTED** | No job schema, worker, scheduler, or durable task retry path. Source failure backoff is only applied when manually checking feeds. |
| 9 | Resend email digests | **NOT IMPLEMENTED** | No Resend/email dependency, integration, templates, or delivery flow. |
| 10 | Document upload, extraction, search | **NOT IMPLEMENTED** | No upload route, storage, extraction, document schema, or search. |
| 11 | Reminders, retention and cleanup | **NOT IMPLEMENTED** | No reminder model/commands or retention job. Feed text-cleanup helpers do not implement data cleanup. |
| 12 | Testing, security and deployment hardening | **PARTIALLY COMPLETE** | Strict TS checks, selected local scripts, Telegram owner gate, webhook secret and basic URL checks exist. No standard test runner/CI/deploy/backup config; major operational and security work remains. |
| 13 | Master career profile and CV versions | **NOT IMPLEMENTED** | No profile/CV schema or workflow. Hardcoded interests are temporary. |
| 14 | GitHub integration and CV health checks | **NOT IMPLEMENTED** | No GitHub client, repository workflow, or CV health analysis. |
| 15 | Job sources, polling and deduplication | **NOT IMPLEMENTED** | No job sources/model/collector. Generic RSS is not job discovery. |
| 16 | Job matching and alerts | **NOT IMPLEMENTED** | No job scoring, criteria, matches, or alerts; classifier explicitly reports job search unavailable. |
| 17 | CV tailoring and DOCX/PDF output | **NOT IMPLEMENTED** | No CV/job workflow, document libraries, output generation, review, or versioning. |
| 18 | Application tracker | **NOT IMPLEMENTED** | No applications schema or user workflow. |
| 19 | Scholarship deadlines and eligibility | **NOT IMPLEMENTED** | No scholarship records, deadline engine, or eligibility logic. |
| 20 | Nigeria intelligence and change detection | **SCAFFOLDED** | Generic source/feed support and Nigeria brief category exist; an NITDA candidate appears in `scripts/add-test-news-sources.ts`. No Nigeria-specific monitored domain or change-detection product. |
| 21 | Research library and deep research | **NOT IMPLEMENTED** | Generic news items and entity-link type are not a research library; no research domain tables or deep-research flow. |
| 22 | Opportunity radar and build ideas | **SCAFFOLDED** | Generic “Opportunities” brief category and hardcoded interests only; no radar, idea model, or scoring workflow. |
| 23 | LinkedIn intelligence | **NOT IMPLEMENTED** | No LinkedIn integration or related data model. |
| 24 | Action queue, weekly review, skill gaps | **NOT IMPLEMENTED** | No actions, weekly review, progress, or skill-gap functionality. |
| 25 | Proactive intelligence and autonomy | **NOT IMPLEMENTED** | No autonomous planner/agent loop, scheduled proactive jobs, or approval/action framework. |

## 16. Development History and Milestones

Git history contains 22 commits on `master`, from 2026-10-12 through 2026-10-30. Commit messages document a sequential build:

| Date | Recorded milestone (commit messages; DOCUMENTED history) |
|---|---|
| 2026-10-12 | Layer 1 Fastify/config/logging; Layer 2 PostgreSQL/Drizzle and users; Layer 3 polling bot, message storage/deduplication and webhook; Layer 4 message/entity links and reply resolution. |
| 2026-10-13 | Layer 5 model order/quota tracking, Gemini fallback, classifier and AI chat connection. |
| 2026-10-14 | Layer 5 per-chat queue/overlap handling; Layer 6 news tables, feed parsing/fetching/change detection. |
| 2026-10-15 | Layer 7 first part: `/brief`, AI story selection and message formatting. |
| 2026-10-19 | Layer 7 brief persistence/reuse, reply linking, story-page reading and explanations. |
| 2026-10-30 | Layer 7 model-order update and brief category/one-line text/schema changes (latest commit `2487cca`). |

No tracked handover, changelog, TODO/FIXME-heavy backlog, ADR, or explicit next-task document was found. Current source labels Layer 13 profile integration as future work, but no repository document states the next task. The original user-supplied roadmap makes Layer 8 the next numbered layer after Layer 7; finishing Layer 7’s scheduled delivery/watchers still depends on scheduler capability.

**Last identifiable development milestone:** commit `2487cca` (“Layer 7 (part 5): one-line brief with categories, new brief_items columns”), dated 2026-10-30 10:33 (+01:00). No later commit is present on the inspected branch/history.

## 17. Existing Commands and User Workflows

### `/start`

Registered in `src/telegram/bot.ts`. Replies that PIOS is online and displays the Telegram chat ID. It does not create or look up a `users` row.

### `/brief` and `/brief <hours>`

`/brief` defaults to 24 hours; an integer from 1 to 168 selects a custom window. It calls `getBrief`, sends “nothing worth your attention” for an empty result, or sends the built/reused message and links that sent Telegram message to the stored brief.

The underlying path queries enabled sources/items for dated stories in the time window, orders by trust tier and publication date, and excludes news items already associated with a previous brief. Gemini selects up to seven stories and returns category/line fields validated with Zod. The brief and copied numbered items are stored transactionally. The default daily brief can be reused for six hours. Custom windows always build afresh.

An existing daily brief within the reuse window is returned before newly found candidates are compared with it; newly collected items can therefore wait until the reuse window expires before being reflected in a newly built daily brief.

### Replies to brief messages

Replies such as “link for 2” use stored title/URL. A numbered explanation loads saved item information, attempts to fetch the external article page, and asks Gemini to explain from supplied evidence. If page reading fails, the prompt is limited to saved headline/summary and the bot appends the URL. Local reply parser/format checks passed; external article fetch and AI explanation were not tested.

### Ordinary text

The bot classifies the message. Schedule/reminder, saving, and job-search intents get explicit “not built” responses. Other requests get a general Gemini answer, with prior reply text passed as context when available. There is no retrieval-augmented access to user documents, jobs, calendar, or profile.

### Feed collection

Feed collection is invoked manually with `scripts/run-news-check-now.ts` (optionally `--force`). It is not a Telegram command or background job. No operational source-management command is registered in the running bot.

## 18. Testing and Verification Results

### Commands run

| Exact command | Result |
|---|---|
| `npm run typecheck` | Exit code 0; `tsc --noEmit` passed. |
| `npm run typecheck:scripts` | Exit code 0; `tsc --noEmit -p scripts/tsconfig.json` passed. |
| `.\node_modules\.bin\tsx.cmd scripts\test-feed-parsing.ts` | Printed all 20 parser/cleanup checks passed. |
| `.\node_modules\.bin\tsx.cmd scripts\test-brief-message-format.ts` | Printed all 9 formatting checks passed. |
| `.\node_modules\.bin\tsx.cmd scripts\test-brief-reply-parsing.ts` | Printed all 14 reply-parser checks passed. |
| `.\node_modules\.bin\tsx.cmd scripts\test-overlapping-message-tracking.ts` | Printed all 6 overlap scenarios with expected results. |

These scripts are ad hoc TypeScript scripts, not a configured test runner. The local check scripts generally print pass/fail but do not consistently set a failing process exit code when an assertion fails.

### Not run

- `npm run build` was not run because it emits `dist/`, modifying generated project output.
- No `npm test` or lint command exists in `package.json`.
- DB-backed scripts were not run: the repository does not establish isolated test infrastructure, and scripts include row creation/deletion or query the configured database.
- Gemini/Telegram/network scripts were not run because they make external requests and/or consume API quota.
- `test-reading-story-pages.ts` was not run as a whole because, after local checks, it reads DB-selected URLs and performs external requests.
- The webhook script requires a running server and configured database and writes/deletes message rows.
- No migration, live health endpoint, full bot run, feed poll, or production deployment test was performed.

Passing type checks and pure local scripts are not evidence of a working database, live integrations, or full application behavior.

## 19. Technical Debt and Known Problems

### HIGH — Potential SSRF through article retrieval (code-level; exploitation not tested)

`src/news/read-story-page.ts` checks the initial URL and rejects local names/literal IPs, then calls `fetch` with `redirect: "follow"` and validates `res.url` only after the fetch completes. A feed-controlled URL can redirect to a blocked/private target before the post-fetch check. The check also does not validate DNS resolution to private addresses. This is a confirmed ordering/control gap in code; actual exploitability depends on deployment network access and source control.

### HIGH — Core workflows depend on unverified external state

The app requires PostgreSQL, Telegram and Gemini configuration at startup. The database, webhook/polling behavior, deployed environment, and current schema state were not verified. There is no documented isolated test configuration or deployment/backup/recovery procedure.

### MEDIUM — No durable scheduler or delivery retries

Collection and brief generation are manual/on-demand. There is no persistent job execution, idempotent delivery workflow, dead-letter visibility, or restart recovery. This blocks scheduled digests and most proactive requirements.

### MEDIUM — AI rate/cost controls are incomplete

The model catalog declares requests-per-minute values, but the availability filter applies daily counts and a recent rate-limit cooldown only. Request-count persistence occurs after a successful provider call, and callers can race across processes. No cost budget, spend alert, concurrency reservation, or model-use analytics exists.

### MEDIUM — Unverified content and limited evidence provenance

Brief selection uses feed-provided titles/summaries; explanations may use extracted article text. Trust tier is a manually assigned source label, not evidence that a particular claim is accurate. There is no source verification or independent fact-check. AI outputs may still misstate or overinterpret the available text.

### MEDIUM — HTTP health error detail

`/health/db` returns the database error code/cause text to the caller on failure. The route is not authenticated. This could disclose internal diagnostic details; no external exposure test was performed.

### LOW — Incomplete persistence and operational lifecycle

No retention policy, cleanup job, database backup procedure, graceful shutdown, migration deployment process, or formal test suite is present. Unindexed message/date/source lookups may become slower as data grows; snapshot metadata shows no explicit secondary indexes.

### LOW — Prompt variants and ad hoc test ergonomics

An unused classifier prompt variant exists. Several checks are scripts whose output is not integrated with CI and whose failures may not produce a nonzero exit status.

## 20. Security and Privacy Assessment

### Confirmed controls

- Only the configured owner chat ID is processed by the bot.
- Webhook callback uses Telegram’s secret-token check when webhook mode is enabled.
- `.env` is excluded by `.gitignore`; the local file was not reported or copied into this audit.
- User/web content is described as untrusted in the core/system and task prompts.
- Article-page code blocks common localhost/private literal forms and limits response size, timeout, and content type.

### Gaps and uncertainty

- The article redirect/DNS handling described in Section 19 leaves potential SSRF exposure.
- No HTTP rate limiting, authentication for health endpoints, user/session model for multi-user authorization, or per-user data partitioning exists beyond the Telegram chat-ID gate.
- `telegram_messages` stores message content; no retention/deletion policy is implemented.
- Prompt delimiters and instructions reduce prompt-injection risk but do not constitute a technical isolation boundary.
- No security test suite, dependency audit, secrets scanning, backup encryption, or deployment security configuration was found.
- The code has no `setWebhook` call; webhook secret enforcement only applies when an operator has separately configured Telegram to deliver to the route.
- Audit did not test the deployed network, inspect live service settings, or verify whether credentials are valid/rotated. Environment variable names present in config are `NODE_ENV`, `PORT`, `LOG_LEVEL`, `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_MODE`, and `GEMINI_API_KEY`. Values are intentionally omitted.

## 21. Missing Features and Unfinished Integrations

The following planned capabilities have no meaningful implementation in the inspected repository: persistent scheduler/job retries; automatic daily briefs/watchers; email/Resend; upload/extraction/search for documents; reminders and retention; career profile; GitHub integration; job discovery/matching/alerts; CV tailoring and DOCX/PDF generation; applications; scholarship eligibility/deadlines; Nigeria-specific change monitoring; research library/deep research; opportunity radar; LinkedIn; action queues/weekly review/skill gaps; and proactive autonomy.

Some of these words occur in labels, prompts, comments, generic entity types, or test source lists. Those are scaffolding or future-facing references, not working features.

## 22. Recommended Documentation Structure

Add documentation in this dependency order (future work; nothing was added except this audit):

1. `README.md`: product scope, supported commands, quick start, current non-goals.
2. `docs/architecture.md`: runtime diagram, process lifecycle, module boundaries and data flows.
3. `docs/configuration.md` plus `.env.example`: variable names, required/optional status and safe local setup (no real credentials).
4. `docs/database.md`: entity relationships, migrations, ownership, backup and retention.
5. `docs/telegram-operations.md`: polling/webhook setup, secret configuration, duplicate behavior and command list.
6. `docs/ai-and-prompts.md`: providers, fallback/quota limits, prompt versioning, data sent to providers and validation boundaries.
7. `docs/testing.md`: isolated test database, pure/integration test commands, external-service test policy and exit-code behavior.
8. `docs/deployment.md` and `docs/security.md`: deployment procedure, health checks, secrets rotation, network restrictions, backups and incident response.
9. `docs/roadmap.md` and `CHANGELOG.md`: verified layer status, decisions, milestones and next work.
10. When CV/document work begins, a dedicated `docs/cv-intelligence.md` covering provenance, non-fabrication guarantees, approval, storage and versioning.

## 23. Prioritised Development Roadmap

1. **Close the article-fetch SSRF gap before broadening ingestion.** Validate every redirect before connecting, validate resolved addresses against loopback/link-local/private/reserved ranges, restrict protocols/ports, and cover redirect/DNS edge cases with local tests.
2. **Create a safe integration-test boundary.** Separate test DB credentials, migrations and fixture cleanup from any live database; make tests fail the process on failed assertions; add a standard runner/CI.
3. **Implement Layer 8 scheduler foundation.** Persistent job schema, due-time/timezone model, claim/lease/locking, idempotency, bounded retries/backoff, failed-job inspection and safe shutdown.
4. **Connect existing feed collection and Layer 7 delivery to that scheduler.** Confirm source configuration, avoid duplicate brief delivery, add monitored topic subscriptions/watchers, and test outages/restarts.
5. **Harden current MVP operations.** Structured/redacted logging, health endpoint diagnostics, graceful shutdown, explicit deployment and migration process, backups, retention, dependency/security checks.
6. **Build document/profile foundations before CV tailoring.** Define provenance-aware profile/document schemas, extraction/storage/search and user approval/versioning. Do not generate tailored CVs until evidence linkage and non-fabrication checks are designed and tested.
7. **Add career/opportunity domains incrementally.** Job-source collection and canonical deduplication, matching, applications, then scholarship eligibility/deadline handling.
8. **Add later V2/V3 domains only after persistent workflows and access boundaries are mature.**

## 24. Exact Development Stopping Point

The latest tracked code is Layer 7 part 5 (`2487cca`, 2026-10-30). The latest implemented surface is an on-demand categorized brief with stored item copies and reply-to-link/explain support. Feed collection remains a manual script. The repository contains no later milestone, implementation report, or explicit backlog item that establishes a more precise stop point.

It is therefore accurate to say **“partial Layer 7, after brief formatting/schema work”**, not “MVP complete” and not “production-ready.”

## 25. Recommended Next Implementation Task

**Implement the Layer 8 persistent scheduler core**, beginning with a durable jobs schema and a worker that safely claims due jobs, handles retries/backoff, and recovers after restart. This is the next numbered layer in the documented roadmap and a prerequisite for scheduled feed checks, daily brief delivery, and topic watchers. Keep it isolated from real user data in tests.

After that core is proven, connect scheduled feed polling and daily brief delivery, then complete topic watchers. The repository itself does not verify that this was the historical developer’s chosen next task; this recommendation is derived from the supplied roadmap and current code dependencies.

## 26. Files and Modules Requiring Further Investigation

Prioritize these when development resumes:

1. `src/news/read-story-page.ts` — redirect and DNS/private-network protections.
2. `src/index.ts`, `src/server.ts`, `src/config.ts` — actual deployment mode, lifecycle and health exposure.
3. `src/db/schema.ts`, `drizzle/0000_*.sql`–`0006_*.sql`, `drizzle/meta/` — compare live schema/migration state only in a controlled environment.
4. `src/news/check-one-source.ts`, `src/news/check-due-sources.ts`, `scripts/run-news-check-now.ts` — source configuration, real feed behavior and scheduler integration.
5. `src/brief/get-brief.ts`, `src/brief/save-and-reuse-briefs.ts`, `src/telegram/bot.ts` — reuse rules, idempotent delivery and actual Telegram flow.
6. `src/ai/ask-ai-with-fallback.ts`, `src/ai/count-model-requests.ts`, `src/ai/gemini-provider.ts` — quotas, concurrency, model availability and cost/error behavior.
7. `src/telegram/store.ts`, `src/telegram/message-entity-links.ts`, `src/telegram/find-what-a-reply-refers-to.ts` — persistence, retention and data ownership.
8. `scripts/` — migrate ad hoc checks into isolated, CI-run tests; mark scripts that call live services or mutate DB.
9. `layer7-review-bundle.txt` — determine whether this untracked snapshot is still needed; it was left unchanged and should not supersede tracked source.

## Final Handover Summary

- **PROJECT IDENTITY:** A private, single-owner Telegram assistant prototype with a modular Fastify/TypeScript backend, PostgreSQL persistence, Gemini chat, RSS collection utilities and on-demand news briefs.
- **CURRENT DEVELOPMENT STAGE:** Partial Layer 7; production/deployment status unverified.
- **COMPLETED WORK:** Code exists for Fastify/config, PostgreSQL/Drizzle schema/migrations, Telegram polling/webhook handling and duplicate storage, Gemini fallback/prompts, basic RSS/Atom collection, and on-demand brief creation/replies. Typechecks and selected pure local checks passed.
- **PARTIALLY COMPLETED WORK:** Layers 1–7. Their source paths exist, but end-to-end/live behavior was not established; Layer 7 lacks scheduled delivery and watchers.
- **UNIMPLEMENTED WORK:** Layers 8–19 and 21, 23–25; Layers 20 and 22 have only generic scaffolding.
- **LAST VERIFIED MILESTONE:** Latest repository milestone is commit `2487cca` on 2026-10-30; this audit verified static types and selected local scripts, not a live milestone.
- **EXACT NEXT TASK:** Build the Layer 8 persistent scheduler/worker core, with isolated tests; it unlocks automatic collection and brief delivery.
- **BLOCKERS:** No verified isolated test database, deployment description, live integration state, scheduler, or documented migration/backup process. Real integration tests need controlled DB/API credentials and explicit test infrastructure.
- **FILES TO READ FIRST:** `src/index.ts`, `src/server.ts`, `src/config.ts`, `src/db/schema.ts`, `src/telegram/bot.ts`, `src/brief/get-brief.ts`, `src/news/check-one-source.ts`, `src/ai/ask-ai-with-fallback.ts`, and `package.json`.
- **RECOMMENDED NEXT DEVELOPMENT PHASE:** SSRF protection and isolated testing; persistent scheduler; schedule feed collection and briefs; finish watchers; harden deployment; then build profile/document evidence foundations before any CV tailoring or job intelligence.

## Documentation baseline amendment — 2026-12-26

This audit was written before the repository documentation baseline was created. The repository now has a root README, handover, changelog, `.env.example` with credential/sample-DSN placeholders and non-secret example defaults, and maintained topic documents under `docs/`. The audit above remains a point-in-time audit and its original inventory statements (including the absence of README/docs at that time) are not a fresh re-audit. Use [`README.md`](README.md) and [`docs/`](docs/) as the documentation navigation/current baseline; this amendment does not claim that runtime behavior, database state, or deployment was re-verified.

## Documentation follow-up — 2026-12-26

The historical findings and recommendations above, including §25 and the **EXACT NEXT TASK** summary, are preserved as written. For current implementation sequencing, the maintained [handover](HANDOVER.md) and [development status](docs/23-development-status.md) prioritize SSRF remediation and isolated testing before Layer 8. This follow-up clarifies which recommendation to use now; it does not revise the historical audit or claim that any remediation, tests, or scheduler have been implemented.
