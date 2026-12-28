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

## Destructive-action remediation status — 2026-12-28

- **Phase 1 status:** Implementation has been completed locally, but independent verification remains outstanding. It must not be treated as verified or production-ready.
- Phase 1 remediation now includes expanded negation/mixed-scope guards, shared Telegram confirmation routing, target snapshot revalidation, and PostgreSQL confirmation storage support.
- Offline verification passed for typechecks, 16 destructive-safety checks, 6 reminder checks, the intelligence suite, the full offline suite, 6 black-box suites, and build.
- Batch A added deterministic/AI destructive arbitration and malformed-AI fallbacks.
- Batch B added exact topic-watch, reminder, and document target revalidation.
- Batch C applied migration `0016_destructive_confirmations.sql` to the original authorized development database and passed 8 PostgreSQL confirmation lifecycle checks, including two independent PostgreSQL clients.
- Application restart, separate application workers, live Telegram, live Gemini, provider outage, and production destructive behavior remain unverified.
- A post-change `npm run test:safety` run is blocked by an unexpected `src/db/client.ts` worktree change that throws when `DATABASE_URL` is cleared by offline tests. The file was outside Batch C scope and was not reverted or edited.
- **Phase 6 status:** Preliminary CI and lockfile preparation is complete; independent verification and final CI acceptance remain outstanding.
- **Implemented and offline verified:** negation protection, ambiguous-pronoun clarification, exact confirmation binding, target-specific document deletion, reminder cancellation, topic-watch removal, and fail-closed natural-language orchestration for mock playbook-loading/persistence failures.
- **Implemented but not live verified:** Telegram `/confirm`, `/docdelete`, `/watch remove`, and `/remind cancel` confirmation prompts.
- **Remaining blocker:** Application restart, separate application workers, provider outage, and live Telegram/provider verification remain unverified despite PostgreSQL migration and concurrency checks passing.
- **No live verification claimed:** live Telegram, Gemini, and production PostgreSQL destructive behavior was not exercised.
- `npm run test:db` passed against the original authorized development database with explicit test guard variables; synthetic fixtures were cleaned by the suites.
