# PIOS Engineering Handover

**Reviewed:** 2026-12-26  
**Current location:** local repository, `master`; no production deployment was found or asserted.

## Status at handover

- **Project:** private, single-owner, Telegram-first personal intelligence system.
- **Stage:** partial Layers 1–10. The most complete user-facing flow is the stored-news brief; periodic collection and daily brief jobs now exist.
- **Code:** TypeScript with Fastify, PostgreSQL/Drizzle, Grammy, direct Gemini REST calls, SSRF-resistant RSS/Atom fetches, same-process PostgreSQL scheduler, literal topic watches, optional Resend email, and opt-in local document extraction/search.
- **USER CONFIRMED TELEGRAM TEST (before routing fix):** `/start` returned the expected online message, ordinary text received Gemini responses, a recent-AI-news question received no-recent-news wording, and `/brief` was misclassified as a schedule/reminder request. Nine deterministic local tests now verify command routing and its owner/duplicate guards; the owner should retry `/brief` on Telegram after the fix.
- **IMPLEMENTED / LOCALLY TESTED:** feed and article requests share an SSRF-resistant boundary with public-IP validation, DNS pinning, per-hop redirect checks, timeouts, MIME checks and streamed size limits; the deterministic mock suite passed. This is not live-network verification. See [security](docs/20-security-and-privacy.md).
- **LOCALLY RUNNING 2026-12-26:** the existing `npm run dev`/`tsx watch` process is listening on port 3000; `/health` and `/health/db` returned HTTP 200 against the owner-confirmed development/test DB after scheduler wiring.
- **LOCALLY TESTED:** 13 isolated Telegram routing tests; database-backed scheduler concurrency/retries/recovery and document storage/search/delete; TXT/PDF/DOCX fixture extraction; task routing; mocked Resend; feed/brief regressions and SSRF tests. No live Telegram message/email/model generation was sent during this iteration.
- **NOT RUNTIME VERIFIED:** live feed retrieval, daily Telegram brief delivery, watcher notification delivery, email, actual Telegram document download, webhook setup and production deployment.
- **PARTIALLY IMPLEMENTED:** scheduler, optional email, keyword watchers and document text handling. Documents are disabled by default and extracted text is unencrypted.
- **NOT IMPLEMENTED:** reminders/retention, CV/job/scholarship workflows, research library and proactive autonomy.

## First files to read

1. [README.md](README.md) and [development status](docs/23-development-status.md)
2. [`src/index.ts`](src/index.ts), [`src/server.ts`](src/server.ts), [`src/config.ts`](src/config.ts)
3. [`src/db/schema.ts`](src/db/schema.ts), then migrations in [`drizzle/`](drizzle/)
4. [`src/telegram/bot.ts`](src/telegram/bot.ts), [`src/telegram/handle-text-message.ts`](src/telegram/handle-text-message.ts)
5. [`src/brief/get-brief.ts`](src/brief/get-brief.ts), [`src/news/check-one-source.ts`](src/news/check-one-source.ts)
6. [`src/ai/ask-ai-with-fallback.ts`](src/ai/ask-ai-with-fallback.ts), [AI architecture](docs/10-ai-provider-and-model-architecture.md)

## Current request paths

Leading-slash commands now route before generic intent classification, independent of Telegram's `bot_command` entity. `/start` replies with a status message and chat ID. `/brief [hours]` reaches the existing workflow, which reads stored news, asks Gemini to select and phrase up to seven stories, saves a brief/items, and replies. Replies to a linked brief can return its URLs or fetch/explain a story. Ordinary text still follows the existing classification/model path; unknown slash commands receive an unsupported-command response.

Polling is the default. Webhook mode registers a secret-token-checked Fastify route, but the code does not register the webhook URL with Telegram. `src/index.ts` seeds periodic feed-collection and daily brief jobs in PostgreSQL, then starts the same-process scheduler; the manual `scripts/run-news-check-now.ts` remains available. Briefs use stored items only, not live search. Watches match literal keywords against stored titles/summaries; they are not claim verification. Document uploads require `DOCUMENTS_ENABLED=true`.

## Next engineering work

1. Use a dedicated test database and CI; DB tests currently require `PIOS_ALLOW_DB_TESTS=true`.
2. Add scheduler status/retry/cancel operations, monitoring and multi-process/restart tests.
3. Verify feed freshness and scheduled delivery in a controlled environment.
4. Decide document encryption, backup/retention, malware scanning and OCR before enabling uploads for sensitive files.
5. Build claim-level evidence and provenance-backed profile storage before CV or job workflows.

The owner confirmed the configured DB is disposable development/test infrastructure and its `/health/db` probe passed. Still inspect each integration script and do not use it against real user data. Read [local operations](docs/06-local-development.md), [testing](docs/21-testing-and-quality-assurance.md), and [security](docs/20-security-and-privacy.md) first.

## Documentation and Git status

As of 2026-12-26, documentation, prior reports, the new implementation report and new scheduler/document source/migration/test files are untracked; `package.json`, `package-lock.json`, and earlier news/Telegram source files are modified. Nothing is staged or committed. `layer7-review-bundle.txt` remains pre-existing and untouched. See the final infrastructure implementation report and `git status --short`.
