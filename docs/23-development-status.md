# Development Status

**Reviewed:** 2026-12-26  
**Repository evidence:** current source/config/migrations/scripts/prompts and `master` history. **No production runtime was inspected.**

## Status vocabulary

- **IMPLEMENTED:** meaningful code exists for the described behavior.
- **PARTIALLY IMPLEMENTED:** some required behavior exists; material scope remains.
- **SCAFFOLDED:** generic structure/category/reference exists, not an operational domain feature.
- **NOT IMPLEMENTED:** no meaningful implementation found.
- **NOT RUNTIME VERIFIED:** source exists but its target runtime behavior was not exercised here.
- **USER CONFIRMED:** owner explicitly reports a test; only the stated extent is covered.
- **PLANNED:** belongs to the intended roadmap but is not current behavior.
- **BLOCKED:** a dependency/decision prevents the next safe step.

Multiple labels may apply. A successful typecheck never implies runtime success.

## Verified code boundaries

**IMPLEMENTED IN CODE:** Fastify health routes and graceful shutdown; config parsing; PostgreSQL pool and Drizzle schema/migrations; Telegram owner-chat gate, polling/webhook branch, persistence and unique duplicate protection; Gemini REST provider/model fallback with deterministic task routing; versioned prompt loading; RSS/Atom parsing and SSRF-resistant feed/article requests; on-demand and scheduled brief generation; persistent jobs/attempts/leases; literal-keyword watches; optional Resend plain-text delivery; opt-in Telegram TXT/PDF/DOCX extraction, text search and deletion.

**LOCALLY TESTED 2026-12-26:** both TypeScript checks; 13 isolated Telegram routing/authorization/document tests; scheduler DB tests for idempotent seeds, concurrency, bounded retries, expired-lease recovery and recurrence; document DB tests for hash deduplication/search/deletion; TXT/PDF/DOCX parser fixtures; mocked Resend; task-routing and keyword tests; prior brief reuse, feed/brief parser/reply/overlap regressions; and 17 SSRF checks. DB scripts were run with explicit opt-in against the owner-confirmed disposable development/test database. Mocked/existing tests do not establish live Telegram/Gemini/Resend/feed delivery. See [testing](21-testing-and-quality-assurance.md).

**LOCALLY RUNNING 2026-12-26:** the existing `npm run dev`/`tsx watch` process is listening on port 3000; `/health` and `/health/db` returned HTTP 200 against the owner-confirmed development/test database after scheduler wiring. This does not verify a real feed check, scheduled Telegram delivery or email.

**USER CONFIRMED TELEGRAM TEST (before routing fix):** `/start` returned its expected online message; ordinary text reached Gemini; a recent-AI-news question received no-recent-news wording; `/brief` was misclassified as a schedule/reminder request. The command routing fix now passes deterministic middleware tests; the owner has not yet confirmed `/brief` on Telegram after the fix.

**NOT RUNTIME VERIFIED:** successful live RSS collection; daily brief creation from the configured feeds; watcher notification delivery; email delivery; document upload using the configured Telegram bot; actual PDF/DOCX files beyond generated fixtures; webhook setup; Gemini generation/quota beyond the owner's earlier ordinary-text test; model quality; backup/restore; or deployment.

**NOT IMPLEMENTED:** persistent reminders/retention, source-level claim verification/corroboration, general natural-language news search, OCR, encrypted document storage, CV/profile/GitHub workflows, job discovery/matching, CV generation, applications, scholarships, research library, LinkedIn, action queue and proactive autonomy. Email, scheduling, watchers and document text handling are partial foundations, not full roadmap layers.

**SCAFFOLDED:** Nigeria/Opportunity brief categories, hardcoded interest references and generic news/entity structures; none prove a domain workflow.

## Roadmap status summary

| Phase | Layers | Current assessment |
|---|---|---|
| MVP | 1–12 | Layers 1–10 **PARTIALLY IMPLEMENTED** with major runtime/privacy/operations gaps; 11 **NOT IMPLEMENTED**; 12 **PARTIALLY IMPLEMENTED**. |
| V1 | 13–19 | **NOT IMPLEMENTED** except classifier label/hardcoded future interests; no career/job/CV/scholarship domain. |
| V2 | 20–24 | 20 and 22 **SCAFFOLDED**; 21, 23, 24 **NOT IMPLEMENTED**. |
| V3 | 25 | **NOT IMPLEMENTED**. |

The per-layer objective, dependencies, acceptance criteria and boundaries are in [roadmap](02-roadmap.md).

## Development history

Git history has 22 commits from 2026-10-12 through 2026-10-30. The latest observed code commit is `2487cca`, Layer 7 part 5: categorized one-line brief and `brief_items` columns. Commit messages describe work, not proof that a deployed feature works. There is no later code commit or explicit next-task record in the inspected history. The dated [audit artifact](../PIOS_COMPREHENSIVE_PROJECT_AUDIT.md) is historical context; current source wins if it differs.

## Current stopping point and next work

The best evidence-supported description is “partial Layers 1–10, with scheduled stored-news collection/brief delivery and opt-in local document text handling.” The nearest dependency-driven work is:

1. move DB integration tests to a dedicated test database and CI;
2. add scheduler status/retry/cancel operations, metrics and multi-process/restart tests;
3. validate real feed freshness and scheduled delivery without exposing owner credentials;
4. decide encryption, malware scanning, retention and backups before enabling document uploads;
5. build claim-level evidence and verification before stronger research claims;
6. require provenance-backed profile/document data before CV or job matching.

The SSRF boundary was implemented and deterministically tested before Layer 8 wiring. Scheduler/document persistence tests now run against the owner-confirmed disposable DB, but a dedicated CI test database is still needed for shared/automated testing. Preserve this safety-first sequencing as features expand.

## Documentation Git status

The documentation baseline, prior reports, new implementation report and new schema/source/test files are untracked; `package.json`, `package-lock.json`, and earlier Telegram/news source files are modified. `layer7-review-bundle.txt` remains pre-existing and untouched. Nothing has been staged or committed. See the final infrastructure report and `git status --short` for the exact point-in-time status.

## Source-of-truth order

1. Application code: actual implemented behavior.
2. Database schema/migrations: declared data structure.
3. Reproducible tests: tested behavior, with environment/results.
4. Package/config files: dependencies and settings.
5. Official provider docs: external API features and lifecycle.
6. Product vision/roadmap: intended future behavior.
7. Historical reports/commit messages: context only, never override newer evidence.
