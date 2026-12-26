# Changelog

This is a repository-history summary, not a guarantee that a commit’s feature was runtime tested.

## 2026-12-26 — Documentation baseline

- Added repository, architecture, stack, local operations, security, test, AI-provider, prompt, and feature-scope documentation.
- Captured the existing 25-layer plan and current implementation limits.
- Added `.env.example` as a local template: credentials and sample connection-string values are replacement placeholders, while non-secret configuration values are example defaults. No runtime configuration or credentials changed.
- Re-ran TypeScript checks and four local-only scripts; results are recorded in [testing](docs/21-testing-and-quality-assurance.md).
- Restored the planned Layer 14 CV health check specification, clarified Gemini RPM enforcement and documentation Git status, and aligned current development priorities without changing application code.

## 2026-10-30 — Latest code milestone observed

- Git history ends at `2487cca` (“Layer 7 (part 5): one-line brief with categories, new brief_items columns”).
- Earlier October commits document Layers 1–7 work. See [development status](docs/23-development-status.md).

## 2026-12-26 — SSRF-resistant feed and article requests

- Replaced automatic feed/article redirects with a shared HTTP boundary that validates URLs and all DNS answers, pins connections to validated addresses, limits redirects, times out requests, checks content types and enforces streamed response-size limits.
- Added deterministic mocked security tests for both request paths; typechecks and required existing pure regressions passed. See [testing](docs/21-testing-and-quality-assurance.md) and [security](docs/20-security-and-privacy.md).
- The local `npm run dev` watch process is running on port 3000; `/health` and `/health/db` returned HTTP 200, and startup logs confirmed Telegram polling. Phone-based bot behavior, live feed collection, Gemini use and production behavior remain unverified.

## 2026-12-26 — Deterministic Telegram commands and brief routing

- Routed leading-slash text to explicit command handling before the generic intent classifier, so `/brief` no longer depends on grammY matching a Telegram `bot_command` entity. Unknown commands receive an unsupported-command response; owner-chat and duplicate-update middleware remain in front of routing.
- Preserved `/brief` hour-window parsing and its existing selection, persistence, message-link and reply workflows. Empty stored-news results now explain that feed collection is manual; brief failures return a safe user-facing message.
- Added nine assertion-based middleware tests. Both typechecks, brief reuse, formatting/reply parsing, feed parsing, overlap tracking, and all 17 SSRF checks passed. The owner has not yet confirmed `/brief` after the fix.
- No natural-language stored-news search was added: existing news retrieval only selects recent brief candidates and does not provide query-relevant evidence for arbitrary questions.
- See [Iteration 2 report](PIOS_TELEGRAM_COMMAND_ROUTING_AND_BRIEF_REPORT.md).

## 2026-12-26 — Persistent scheduling and intelligence foundations

- Added additive migration `0007` for persistent jobs/run history, scheduled-delivery reservations, keyword-watch matches and extracted-document text. Applied against the owner-confirmed development/test database.
- Added same-process PostgreSQL scheduling with atomic `SKIP LOCKED` claims, leases/heartbeats, bounded retries/backoff, interval/daily recurrence in an explicit timezone, idempotent job seeding and SIGINT/SIGTERM shutdown.
- Wired periodic existing RSS/Atom checks, owner-managed literal keyword watches and a daily stored-news brief. Optional Resend plain-text email is configured only when all settings are supplied; no live email or Telegram delivery was sent for verification.
- Added opt-in Telegram TXT/PDF/DOCX extraction, bounded download, hash deduplication, local phrase search and deletion. `DOCUMENTS_ENABLED` defaults false; extracted text is unencrypted DB data and originals are not retained.
- Added task-specific Gemini model ordering without changing the provider; RPM metadata remains unenforced. An authenticated model-list request succeeded, but no Gemini generation/evaluation call was made.
- **LOCALLY TESTED:** typechecks, 13 command-routing tests, scheduler DB concurrency/retry/recovery tests, document parser/storage tests, routing/watcher tests and prior SSRF/feed/brief regressions. No fresh feed check, real email, owner Telegram message or production deployment was tested.
- See [infrastructure implementation report](PIOS_INFRASTRUCTURE_IMPLEMENTATION_REPORT.md) for the script inventory, exact outcomes and limitations.

## Changelog maintenance

Record user-visible code changes, schema migrations, prompt versions, provider/model policy changes, environment changes, and operational/deployment changes. Mark whether each item was tested; do not infer success from a commit subject.
