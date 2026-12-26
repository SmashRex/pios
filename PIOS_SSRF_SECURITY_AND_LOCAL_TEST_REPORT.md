# PIOS SSRF Security and Local Test Report

**Date:** 2026-12-26  
**Scope:** feed/article SSRF remediation, deterministic tests, regressions and local Telegram test server  
**Historical audit:** `PIOS_COMPREHENSIVE_PROJECT_AUDIT.md` was not modified.

## A. Initial findings

- `readStoryPage()` used automatic `fetch` redirects and checked the final URL only after the redirected request had already occurred. Its initial URL checks relied on hostname suffixes and an IPv4-shaped string check; it did not resolve hostnames or reject all private/reserved IPv4/IPv6 destinations.
- Feed retrieval also followed redirects automatically without validating DNS destinations.
- Both paths buffered complete response bodies before checking their size, leaving memory exposure to oversized responses.

## B. Changes implemented

- Added [`src/news/safe-http-fetch.ts`](src/news/safe-http-fetch.ts), shared by feeds and article pages. It accepts credential-free HTTP(S) URLs on ports 80/443, rejects local/special-use names, and uses `ipaddr.js` to permit only unicast IPs, including correct classification of IPv4-mapped IPv6.
- The OS-backed `dns.lookup(..., { all: true })` resolver validates every answer and fails closed if any answer is prohibited. A per-request Undici `Agent` uses a custom lookup callback pinned to those validated addresses; the URL hostname remains intact for normal TLS certificate verification/SNI and HTTP Host handling.
- Redirects are manual, capped at three, loop-checked and validated/resolved before another connection. Conditional/auth/cookie headers are removed when the redirect changes origin.
- Added connection, header/body inactivity and overall timeouts, content-type checks, an Undici response limit and a streamed-byte cap. Feed responses are capped at 8 MB; article pages at 3 MB. Feed MIME handling allows XML, plain text or a missing type (the XML parser still validates the body); article retrieval requires HTML/XHTML.
- Replaced the direct feed/article `fetch` calls with the shared boundary. Added direct dependencies `ipaddr.js` and `undici` because they provide IP-range classification and pinned connection lookup.
- Added [`scripts/test-safe-http-fetch.ts`](scripts/test-safe-http-fetch.ts). Updated the six directly related maintained documents: [`docs/12-rss-and-research-engine.md`](docs/12-rss-and-research-engine.md), [`docs/20-security-and-privacy.md`](docs/20-security-and-privacy.md), [`docs/21-testing-and-quality-assurance.md`](docs/21-testing-and-quality-assurance.md), [`docs/23-development-status.md`](docs/23-development-status.md), [`HANDOVER.md`](HANDOVER.md), and [`CHANGELOG.md`](CHANGELOG.md).

**Limitations:** the production resolver uses the host's configured OS resolver; the validated answers are pinned for each connection, but network egress rules remain useful defense in depth. Custom ports are intentionally rejected. Tests mock the network boundary and do not certify live TLS, DNS, or provider behavior.

## C. Security tests

`npx tsx scripts/test-safe-http-fetch.ts` — **17 grouped checks passed; exit code 0.** Coverage includes public HTTP/HTTPS; localhost and special-use IPv4/IPv6 including mapped addresses; private and mixed DNS answers; changed-resolution/pinned-lookup behavior; redirect-to-local/private/blocked-host, loops, redirect limit, bad scheme and malformed location; streamed oversize response; timeout; MIME validation; and successful mocked feed/article paths.

The suite uses injected DNS and mocked Undici responses; it does not contact public websites, internal services, feeds, APIs or a database. The script uses Node assertions and sets a nonzero process status on failure.

## D. Regression verification

| Command | Outcome |
|---|---|
| `npm run typecheck` | Passed, exit 0. |
| `npm run typecheck:scripts` | Passed, exit 0. |
| `npx tsx scripts/test-feed-parsing.ts` | 20 checks printed PASS; exit 0. |
| `npx tsx scripts/test-brief-message-format.ts` | 9 checks printed PASS; exit 0. |
| `npx tsx scripts/test-brief-reply-parsing.ts` | 14 checks printed PASS; exit 0. |
| `npx tsx scripts/test-overlapping-message-tracking.ts` | All 6 scenario outputs matched expectations; exit 0. This legacy script prints scenarios rather than asserting. |

The database-backed feed collector and `scripts/test-reading-story-pages.ts` were not run because they use configured DB records and external pages. No live feed, article, Gemini or Telegram message test was performed. A code/dependency scan found no credential-pattern matches in changed application/dependency files. `npm install` reported **18 dependency audit findings** (1 low, 8 moderate, 9 high, 0 critical); this targeted change did not audit or remediate those advisories.

## E. Git status and scope

- Tracked modifications: `package.json`, `package-lock.json`, `src/news/check-one-source.ts`, `src/news/read-story-page.ts`.
- New untracked deliverables: `src/news/fetch-feed.ts`, `src/news/safe-http-fetch.ts`, `scripts/test-safe-http-fetch.ts`, and this report.
- The six documentation files above are within the pre-existing untracked documentation baseline; other pre-existing untracked files, including `layer7-review-bundle.txt`, were preserved.
- Nothing was staged or committed. No configuration, environment file, schema or migration was changed. Application source **was changed** for this implementation; two runtime dependencies were added directly.

## F. Local backend status

- `npm run dev` runs `tsx watch src/index.ts`; it was started and left running as a detached process.
- Fastify is listening on port **3000** (`0.0.0.0:3000`; locally reachable at `http://127.0.0.1:3000`).
- `/health`: HTTP 200, `ok`.
- `/health/db`: HTTP 200, `ok` (initial probe about 4 seconds; final recheck 162 ms). The owner confirmed the configured database is disposable development/test infrastructure. This checks connectivity, not schema/migration correctness.
- Startup logs reported Telegram long polling started as **@SmashRex_bot**. No message was sent by this task.
- `tsx watch` is active. Automatic restart is configured by the existing command, but a source-change restart was not separately triggered and verified.
- The detached process was still running and bound to port 3000 at verification.

## G. Owner's Telegram test

1. Open Telegram and message **@SmashRex_bot** from the configured owner chat.
2. Send `/start`; confirm the bot replies that PIOS is online.
3. Optionally send a short ordinary message to exercise the Gemini chat path; this makes an external provider request.
4. Use `/brief` only if you want to exercise the DB/Gemini/brief path and accept its external API use. Feed collection remains manual, so an empty brief is possible.

The owner should perform these phone interactions. No Telegram message or bot-setting change was made by this task.

## H. Remaining work and security status

- The request-boundary SSRF controls are **implemented and locally tested**; no live network or production certification is claimed. No specified address, DNS, redirect, response-limit or MIME case remains intentionally unimplemented.
- Verify an actual feed/article retrieval and the complete owner Telegram flow in the confirmed test environment.
- Add the new suite and legacy pure checks to a standard assertion-based test command/CI; create a repeatable isolated DB integration-test environment.
- Exercise and verify automatic watch restart if that behavior needs an observed test.
- Review the 18 dependency audit findings separately.
