# Development Status

**Reviewed:** 2026-12-28
**Repository evidence:** current `src/`, `drizzle/0000`–`0015`, `playbooks/`, `toolbox/`, scripts, offline/black-box verification, live database schema verification, and historical owner-facing Telegram acceptance observations.

## Verified code boundaries

- **IMPLEMENTED IN CODE:** Fastify health/routes and shutdown; Telegram owner gate, polling, serialization and idempotent message persistence; AI-first structured interpretation; context/style preferences; stored-news search and daily briefs; topic watchers; persistent scheduler; reminders and retention modules; Resend email templates/preferences/delivery ledger; arXiv/Crossref/optional Brave discovery; source lifecycle/acquisition metadata; and opt-in document extraction.
- **LIVE OWNER VERIFIED 2026-12-28:** Greeting, capability self-awareness, Pidgin AI news rerouting, first-story explanation, planned scholarship rejection, ambiguous-delete clarification, and synthetic reminder create/cancel. Gemini provider 503/invalid-output/timeout/quota failures remain visible.
- **LOCALLY VERIFIED (offline & zero live DB writes):** `npm run lint`, `npm test`, `npm run test:intelligence`, `npm run test:blackbox`, and `npm run build` pass. Coverage includes 17 SSRF checks, reminder/timezone/recurrence/cancellation/retention checks, acquisition/adversarial-search checks, 22 context/FIFO scenarios, 10 playbook/toolbox checks, mocked email behavior, and 6 black-box suites.
- **LIVE TELEGRAM ACCEPTANCE (IN PROGRESS, NOT PASSED):** Actual owner-sent messages have been observed. In the later terminal run, a greeting received a reply, a literal misspelled topic watch was created and persisted, and an unsupported request was declined honestly. A bot-token how-to question received an unrelated runtime overview. Earlier story-reference, correctly spelled watcher, contextual follow-up, and inbound-persistence failures remain. The run logged DNS failures to Telegram and PostgreSQL followed by pool timeouts, then later recovered sufficiently for owner turns; the latest local health request failed while the listener remained. Sustained DB reliability is unverified. The shared terminal output exposed the bot credential; rotation is `DEFERRED: OWNER ACTION REQUIRED`, and the credential remains unsafe. Preserve the current poller; raw polling-error log redaction is pending an owner-approved restart. See [the owner acceptance report](../PIOS_TELEGRAM_OWNER_ACCEPTANCE_REPORT.md) for exact outcomes. Offline suites and health checks do not count as owner-facing acceptance.
- **HISTORICAL LIVE NOTES:** Prior development Neon/feed/polling checks are historical evidence only and do not prove current reliability or provider configuration.
- **NOT FULLY VERIFIED:** Reliable live Telegram message handling, live Resend delivery, isolated PostgreSQL reminder/scheduler tests, backup/restore rehearsal, and disposable CI DB provisioning.
- **NOT IMPLEMENTED:** Encrypted document storage, OCR & malware scan; semantic dedup & claim-level evidence verification; multi-provider AI switching & Gemini RPM enforcement; **V1–V3 (Layers 13–25)** domain modules.

## Roadmap status summary

| Phase | Layers | Current assessment |
|---|---|---|
| MVP | 1–12 | L1/L4 implemented; L2 migration 0015 applied/verified but history reconciliation remains; L5 AI-first interpretation implemented but live Gemini unverified; L6/L8/L10/L11/L12 partially implemented or unverified; L7/L9 unverified; live Telegram owner acceptance remains outstanding. Credential rotation is deferred. |
| V1 | 13–19 | **NOT IMPLEMENTED; PLANNED** (domain playbooks fail closed honestly). |
| V2 | 20–24 | Layer 20 news queries route to active `news-intelligence` while policy diffing remains **PLANNED**; 22 **SCAFFOLDED**; 21, 23, 24 **NOT IMPLEMENTED**. |
| V3 | 25 | **NOT IMPLEMENTED; PLANNED**. |

See [roadmap](02-roadmap.md) for the prioritized MVP Layers 1–12 completion plan before V1.
