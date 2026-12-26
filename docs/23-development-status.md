# Development Status

**Reviewed:** 2026-12-26  
**Repository evidence:** current `src/`, `drizzle/0000`–`0011`, `playbooks/`, `toolbox/`, `scripts/`, live Neon schema/telemetry read checks, and live read-only feed checks (`FMCIDE Nigeria`, `TechCabal`, `NITDA`).

## Verified code boundaries

- **IMPLEMENTED IN CODE:** Fastify `/health` & `/health/db` and graceful shutdown; Zod-validated config (`GEMINI_API_KEY1`, `TELEGRAM_OWNER_CHAT_ID1`, `TELEGRAM_MODE=polling`, `PIOS_DISABLE_DB_PERSISTENCE`); PostgreSQL 17-table schema + Drizzle migrations `0000`–`0011`; Grammy polling/webhook + owner gate + FIFO per-chat serialization + idempotent message persistence + explicit slash routing (`/start`, `/brief`, `/watch`, `/docsearch`, `/docdelete`); `src/intelligence/` orchestrator (`conversation_context`, `telegram_message_contexts`, `playbook_executions` with `delivery_status` telemetry, deterministic-first intent resolution, word-boundary stored-news search + `inferStoryCategory`, trust badges, `GET_SYSTEM_INFO` runtime introspection, style preferences, 5 active + 6 planned playbooks, programmatic quality gates); SSRF-safe RSS/Atom ingestion (`FMCIDE Nigeria` Tier 1 + `TechCabal` Tier 2 added alongside core global feeds); PostgreSQL `FOR UPDATE SKIP LOCKED` scheduler (`collect_news`, `daily_brief`) with lease expiration recovery; literal keyword watchers; optional Resend digest; opt-in TXT/PDF/DOCX extraction.
- **LOCALLY VERIFIED (offline & zero live DB writes):** `npm run lint`, `npm test`, `npm run test:intelligence`, `npm run test:blackbox`, `npm run build` — covering command routing, 17 SSRF checks, time-window & intent resolution, 22 conversational-context & FIFO scenarios, 10 playbook/toolbox/quality-gate checks, and all 6 black-box acceptance suites (including all 10 stored-news search scenarios, elliptical follow-ups, introspection, style preferences, Nigeria AI routing, and `delivery_status` lifecycle).
- **LIVE VERIFIED:** Development Neon PostgreSQL connected (`/health`, `/health/db` HTTP 200, migrations `0000`–`0011` applied); Grammy long polling running; scheduler run history & lease expiration recovery (`321` succeeded runs, `2` recovered expired leases); `fetchFeed` + `parseFeed` verified live on `fmcide.gov.ng/feed/` and `techcabal.com/feed/` and diagnosed failing `nitda.gov.ng/feed/`.
- **NOT IMPLEMENTED:** **Layer 11** (persistent reminders, reminder scheduling, retention & cleanup automation); encrypted document storage, OCR & malware scan; semantic dedup & claim-level evidence verification; multi-provider AI switching & Gemini RPM enforcement; disposable CI test DB pipeline; **V1–V3 (Layers 13–25)** domain modules (career/CV/jobs, scholarships, policy-version diffing, research library, LinkedIn, action queue, proactive autonomy).

## Roadmap status summary

| Phase | Layers | Current assessment |
|---|---|---|
| MVP | 1–12 | Layers 1–5, 7, 8 **IMPLEMENTED** (minor hardening/RPM gaps); Layers 6, 9, 10, 12 **PARTIALLY IMPLEMENTED**; Layer 11 **NOT IMPLEMENTED**. |
| V1 | 13–19 | **NOT IMPLEMENTED; PLANNED** (domain playbooks fail closed honestly). |
| V2 | 20–24 | Layer 20 news queries route to active `news-intelligence` while policy diffing remains **PLANNED**; 22 **SCAFFOLDED**; 21, 23, 24 **NOT IMPLEMENTED**. |
| V3 | 25 | **NOT IMPLEMENTED; PLANNED**. |

See [roadmap](02-roadmap.md) for the prioritized MVP Layers 1–12 completion plan before V1.
