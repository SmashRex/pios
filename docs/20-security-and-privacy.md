# Security, Privacy and Reliability

This document distinguishes existing controls from proposed controls. It does not claim a penetration test or production review.

## Destructive-action confirmation

As of 2026-12-28, the implemented safety boundary requires confirmation before document deletion, reminder cancellation, and topic-watch removal.

- Confirmations are bound to the owner chat.
- Confirmations are bound to the exact action and exact target ID.
- Confirmations expire after five minutes.
- Confirmations are single-use.
- A confirmation cannot authorize a different action or target.
- Negated instructions and ambiguous destructive pronouns do not execute automatically.
- Active reminder numbering excludes sent reminders and does not derive positions from title digits.

**Remaining limitation:** confirmation state is process-local and is lost after restart. Telegram `/confirm` direct execution is not yet under the complete playbook loading/execution-audit gate. This state must not be described as durable or fully live-verified.

## Current access and secrets

- **VERIFIED IN CODE:** bot middleware compares incoming chat ID with `TELEGRAM_OWNER_CHAT_ID1`; other chats are ignored.
- **VERIFIED IN CODE:** webhook mode uses Telegram's secret-token header check. No `setWebhook` automation exists.
- **VERIFIED IN REPOSITORY:** `.gitignore` excludes `.env`. In `.env.example`, credential/sample-DSN values are replacement placeholders and non-secret configuration entries are example defaults. Never echo, commit, or attach live secrets.
- **VERIFIED IN CODE:** scheduler and document commands are behind the existing owner-chat and duplicate-update middleware. `DOCUMENTS_ENABLED` defaults false.
- **NOT IMPLEMENTED:** reusable user authorization, API authentication for future routes, per-user data partitioning, HTTP rate limiting, key rotation automation, backup encryption/runbook, or retention/deletion.
- The root `/health/db` route is unauthenticated. It now returns a safe generic public error message and logs operational database details only.

## Outbound feed/article fetch controls

The previous feed and article clients used automatic redirects and did not validate DNS destinations before connecting. That left a code-level SSRF path through feed URLs and article links.

**IMPLEMENTED IN CODE; LOCALLY TESTED:** both network paths now use `src/news/safe-http-fetch.ts`.

- Allow only HTTP(S), reject embedded credentials and nonstandard ports, and reject local/special-use hostnames.
- Use `ipaddr.js` to allow only `unicast` addresses; this rejects loopback, private, link-local, multicast, unspecified, reserved, benchmarking, transition and other special ranges. IPv4-mapped IPv6 addresses are classified by their embedded IPv4 address.
- Resolve all hostname addresses using Node's OS-backed `dns.lookup`; fail closed if any answer is prohibited. A custom Undici `Agent` lookup returns only the already validated address(es), so the socket does not perform a second DNS resolution. The request URL retains its hostname, preserving default TLS certificate verification, SNI and HTTP Host behavior.
- Disable automatic redirects. Validate each redirect target and its DNS answers before the next request; limit chains to three and reject loops. Remove conditional/auth/cookie headers if origin changes.
- Apply connection, header/body inactivity and overall timeouts; check response content types; cap both the Undici response and streamed body bytes. Feed and article paths have separate size/type policies. Errors returned to application code do not expose URLs, credentials or raw resolver errors.

**LOCALLY TESTED 2026-12-26:** `scripts/test-safe-http-fetch.ts` passed all 17 grouped deterministic checks, including address classes, mapped IPv6, mixed DNS results, a changed-resolution scenario, redirect failures, timeout, streaming size limit, content types, and mocked successful feed/article reads. It makes no external network calls. No real feed, public page, private endpoint, database or deployed network was tested.

**Limitations:** the resolver is the host's configured OS resolver; address pinning prevents a later answer from changing the connection, but this does not replace host/network egress policy. Only ports 80/443 are allowed. The checks are unit-level mocks, not a security certification or live integration test. See [RSS/research](12-rss-and-research-engine.md) and [testing](21-testing-and-quality-assurance.md).

The compatible dependency audit update patched `fast-xml-parser`, Fastify and Zod. `npm audit --omit=dev` still reports nine production advisory findings in the Cheerio/htmlparser2/parse5 path used for untrusted article HTML. The available forced remediation proposes downgrading Cheerio to 0.22.0, so it was not applied without compatibility review. Treat article extraction as a remaining parser-hardening risk; response size and fetch limits do not eliminate parser CPU/stack-exhaustion risks.

## Untrusted content and AI prompt injection

RSS summaries, article pages, user messages, reply text and future uploaded documents are untrusted. Current prompts say to ignore embedded instructions, but markers and text instructions do not create a security boundary. Keep data separated from system instructions, constrain tools server-side, validate arguments/results, strip unsupported instructions, and never let model output execute a consequential action without authorization.

Document uploads are extracted locally and are not sent to Gemini. TXT is decoded as strict UTF-8; PDF and DOCX parsing is bounded by a 10 MB upload limit, PDF page count and extracted-character count. Original bytes are discarded after extraction. This does not provide malware scanning, OCR, complete ZIP-bomb protection, parser fuzzing, encryption or secure backup deletion. Extracted text is stored as ordinary PostgreSQL text; enable uploads only after accepting that boundary. Search results are local text matches, not AI claim verification.

## AI provider privacy and costs

- Current runtime sends prompts to Google Gemini with `GEMINI_API_KEY1`. Actual account/project policy was not checked.
- Official model pages reviewed on 2026-12-26 say free-tier inputs for certain Flash models may be used to improve products, while paid tiers differ. Verify exact model terms/account controls before sending private documents or profile data.
- Future OpenRouter use introduces OpenRouter and the selected upstream endpoint to the data path. Review each model/provider retention, region and training terms. Free pricing does not imply private processing.
- No PIOS-level absolute spend cap or reserved quota exists. Hardcode-free fallback is not a cost policy. Require an explicit maximum spend and fail closed; record actual provider/model/usage/cost.
- Do not silently route a failed free call to a paid model.
- Resend is optional and runs only when API key, sender and recipient are all configured. No live email delivery was performed during tests.

## Data protection requirements (PLANNED)

- Minimize sensitive data sent to Telegram/AI; document the data-flow and retention for each provider.
- Restrict DB credentials to required schema/operations; use TLS and private network rules; separate test and real databases.
- Redact API keys, tokens, full private documents and sensitive message bodies from logs and errors.
- Establish retention/deletion/export, encrypted backups, tested restore and incident/key-revocation procedure.
- Add access audit events for profile/document reads and modifications.
- Keep CV evidence/provenance; require explicit owner approval before external applications, emails, profile changes or other consequential actions.

## Reliability

The persistent PostgreSQL job runner now has atomic `SKIP LOCKED` claims, leases/heartbeats, bounded retries, run history, recurrence and graceful shutdown. Scheduled delivery uses a unique pre-send reservation and intentionally avoids retrying ambiguous outcomes; this is at-most-once and may lose a message if the process crashes after reservation. It is not exactly-once delivery. There is still no operator retry/cancel API, dedicated worker process, global concurrency/rate limit, backup procedure, CI security scan or production monitoring. Source-level feed backoff runs through the scheduler. Add health/readiness separation, alerting, migration controls and disaster recovery before deployment.

## Verification boundary

No exploit, live feed fetch, provider generation request or deployment review was run for the SSRF remediation. An authenticated Gemini model-catalogue request returned successfully during the infrastructure iteration; it did not generate content or verify quotas/quality. A separate `/health/db` probe returned HTTP 200 against the owner-confirmed development/test database; this does not verify the feed collector or production environment. The network boundary is implemented and unit-tested with mocks, not certified against a live network.
