# Testing and Quality Assurance

## Package commands

| Command | What it does | Current evidence |
|---|---|---|
| `npm run typecheck` | `tsc --noEmit` for `src/` | **LOCALLY TESTED 2026-12-26:** rerun in this documentation task; exit code 0. |
| `npm run typecheck:scripts` | `tsc --noEmit -p scripts/tsconfig.json` | **LOCALLY TESTED 2026-12-26:** rerun; exit code 0. |
| `npm test` | Assertion-based, network/DB-isolated unit regressions for routing, SSRF, parsers, model policy, documents and watcher matching. | **LOCALLY TESTED 2026-12-26:** all included test scripts passed. |
| `$env:PIOS_ALLOW_DB_TESTS='true'; npm run test:db` | Scheduler concurrency/retry/recovery/recurrence plus document storage/search/deletion against the configured disposable DB. | **LOCALLY TESTED 2026-12-26:** both scripts passed against the owner-confirmed development/test DB; repeated recurrence verifies attempt-counter reset. |
| `npx tsx scripts/test-telegram-command-routing.ts` | Real grammY middleware with injected DB/provider/reply/download dependencies; no Telegram API or DB requests. Node assertions fail the process. | **LOCALLY TESTED 2026-12-26:** all 13 routing/security cases passed; exit code 0. |
| `npx tsx scripts/test-safe-http-fetch.ts` | Deterministic feed/article HTTP-boundary security tests; Node assertions fail the process. | **LOCALLY TESTED 2026-12-26:** 17 grouped checks passed; exit code 0. |
| `npx tsx scripts/test-scheduler-persistence.ts` | Requires `PIOS_ALLOW_DB_TESTS=true`; verifies idempotent schedules, disjoint concurrent claims, retries, lease recovery and repeated recurrence with reset attempt counters. | **LOCALLY TESTED 2026-12-26:** all assertions passed against the owner-confirmed development/test DB. |
| `npx tsx scripts/test-document-storage.ts` | Requires `PIOS_ALLOW_DB_TESTS=true`; inserts and removes a unique fixture while checking dedup/search/delete. | **LOCALLY TESTED 2026-12-26:** all assertions passed; fixture removed. |
| `npx tsx scripts/test-document-processing.ts` | In-memory TXT/PDF/DOCX fixtures plus mocked Resend HTTP; no provider request or DB. | **LOCALLY TESTED 2026-12-26:** extraction limits, type rejection, search-safe text, and email request assertions passed. |
| `npx tsx scripts/test-ai-task-routing.ts` | Deterministic task/model ordering and strict heavy-task constraint. | **LOCALLY TESTED 2026-12-26:** all assertions passed; no Gemini generation. |
| `npx tsx scripts/test-topic-matching.ts` | Pure keyword normalization and matching over fixture story text. | **LOCALLY TESTED 2026-12-26:** all assertions passed. |
| `npm run build` | TypeScript compile into `dist/` | **LOCALLY TESTED 2026-12-26:** exit code 0. |
| `npm test` | Runs assertion-based local regression scripts. | **LOCALLY TESTED 2026-12-26:** all included scripts passed. |
| lint | No lint package script is configured. | Not configured. |

## Regression scripts rerun 2026-12-26

| Script | Coverage | Result |
|---|---|---|
| `scripts/test-feed-parsing.ts` | URL cleanup, plain text, hashes, RSS/Atom parsing, dates, duplicate/linkless and invalid feed cases. | **LOCALLY TESTED:** all 20 printed checks passed. |
| `scripts/test-brief-message-format.ts` | Empty/daily/custom output, categories/emoji, link guidance, length. | **LOCALLY TESTED:** all 9 printed checks passed. |
| `scripts/test-brief-reply-parsing.ts` | Link/explain intent, item-number/ordinal parsing and ambiguous cases. | **LOCALLY TESTED:** all 14 printed checks passed. |
| `scripts/test-overlapping-message-tracking.ts` | Process-local overlap scenarios across one/two chats. | **LOCALLY TESTED:** all 6 scenarios printed expected values. |
| `scripts/test-telegram-command-routing.ts` | `/start`, `/brief`, argument parsing, unknown commands, generic text separation, watcher/document commands, empty brief, safe failure, owner gate, duplicate suppression and owner-only document upload routing. | **LOCALLY TESTED:** all 13 assertion-based cases passed; all Telegram/download/DB/provider dependencies mocked. |
| `scripts/test-brief-reuse-rules.ts` | Brief persistence/reuse behavior using the disposable development/test database. | **LOCALLY TESTED:** empty brief/no-new-stories and non-empty brief reuse both printed `true`; temporary brief rows were cleaned up. |
| `scripts/test-scheduler-persistence.ts` | Recurring jobs across multiple runs, concurrent worker claims, retry limits, expired leases and local-time scheduling using isolated uniquely named rows. | **LOCALLY TESTED:** all assertions passed; test-created rows were deleted. |
| `scripts/test-document-storage.ts` | Extracted-text storage, SHA-256 duplicate detection, local search and deletion. | **LOCALLY TESTED:** all assertions passed; test document was deleted. |
| `scripts/test-document-processing.ts` | TXT, DOCX and text-based PDF fixture extraction; invalid/oversize files rejected; Resend request mocked. | **LOCALLY TESTED:** all assertions passed without external services. |

These are ad hoc `tsx` scripts, not a standard test runner. The new Telegram-routing and SSRF suites use Node assertions and exit nonzero on failure; several older scripts only print expected/actual values and do not consistently fail the process. Integrate them into a standard test command before relying on CI.

## SSRF/network-boundary security suite

`scripts/test-safe-http-fetch.ts` uses Node assertions with a failing exit status, mocked DNS answers and mocked Undici responses. It covers permitted HTTP/HTTPS, IPv4/IPv6 special-use rejection, mapped IPv6, private/mixed DNS, pinned lookup under a changed-answer scenario, redirect destinations/loops/limits/schemes/malformed locations, streamed response limits, timeout, MIME checks, and successful feed/article reads. It passed all 17 grouped checks on 2026-12-26. No arbitrary public URL, internal network service, live feed, API, or database is contacted.

## Historical audit results

The immediately preceding comprehensive audit in this session also ran both TypeScript checks and the same four pure local scripts, with the same passing outputs. Those results are historical to that audit run; this documentation task independently reran them as listed above.

## USER CONFIRMED test history

Before the routing fix, the owner observed `/start` success, ordinary text receiving Gemini responses, a recent-news question receiving a no-recent-news response, and `/brief` being misclassified as a schedule/reminder request. This is **USER CONFIRMED**, not independently observed Telegram output. The owner should retry `/brief` after the fix; the deterministic suite verifies routing with mocks, not a live Telegram exchange.

## Other existing test-like scripts and safety

| Script(s) | Scope / safety |
|---|---|
| `test-classify-user-message.ts` | Pure parser cases plus actual Gemini classification; uses DB/provider imports and API. Not run. |
| `test-choose-brief-stories.ts` | Output parser cases, then DB query and Gemini generation. Not run. |
| `test-new-and-edited-stories-are-detected.ts` | Deletes/edits real news rows, fetches source, then attempts cleanup. **Do not use without isolated disposable DB.** |
| `test-reading-story-pages.ts` | Local extraction/URL checks, then queries stored briefs and fetches external pages. Not run. |
| `test-brief-reuse-rules.ts` | Creates/deletes brief records and queries news. Ran against the owner-confirmed disposable development/test DB; no Gemini call. |
| `test-brief-saving-and-reuse.ts` | Creates/deletes brief records and queries news. Not run. |
| `test-reply-finds-the-right-entity.ts` | Inserts/deletes entity-link rows. Not run. |
| `test-model-request-counting.ts` | Calls DB insert/update/delete for fake model usage. Not run. |
| `test-ask-ai-with-fallback.ts` | Fake-provider cases plus DB writes and a real Gemini generation. Not run. |
| `test-telegram-webhook-locally.ts` | Requires live server, sends HTTP and writes/deletes message rows. Not run. |
| `dup-test.ts` | Inserts/deletes a message row. Not run. |
| `test-brief-message-format.ts`, `test-brief-reply-parsing.ts`, `test-feed-parsing.ts`, `test-overlapping-message-tracking.ts` | Pure/local scripts; rerun successfully above. |

Operational scripts such as `add-test-news-sources.ts`, `run-news-check-now.ts`, Gemini model listing, `telegram-me.ts` and DB inspection are not test-isolated; they can write data or contact external services.

## Dependency audit

After compatible security updates, `npm audit --omit=dev` reported nine remaining production advisory findings in the Cheerio/htmlparser2/parse5 article-HTML parsing path. No forced downgrade was applied. `npm audit` also reports development-only esbuild/drizzle-kit advisories; see the implementation report for the exact command boundary and remediation decision.

## Outstanding quality work

- `test:db` requires the explicit `PIOS_ALLOW_DB_TESTS=true` opt-in, but does not independently prove the target DB is disposable. Use a dedicated test URL before CI or shared environments.
- `npm test` is a package script using assertion-based `tsx` files, not a full-featured test runner; some legacy scripts still only print expected/actual values.
- Add CI for typechecks, pure unit tests, migration validation and dependency/security checks.
- Integration tests: fresh empty-DB migration, webhook secret, scheduler multi-process load, failed-delivery recovery and shutdown/restart; scheduler DB concurrency/retry/recovery and document storage have local coverage.
- Controlled provider tests with mocks; no live model generation in ordinary CI.
- A local-socket integration test of the pinned Undici connection and TLS/SNI behavior remains future verification; the current deterministic suite tests the injected resolver, pinned lookup callback, and callers without opening network connections.
- Add prompt fixture regression with recorded/approved model evaluation results.
- Future document malware/zip-bomb/fuzz tests, secure backup/deletion tests, CV provenance/non-fabrication/approval, retention and reminder behavior.
- The database-backed feed collector, stored-story page test, Gemini, Telegram, and deployment integrations were not run as part of the SSRF tests.
