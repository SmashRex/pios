# Technical Decisions and Documentation Maintenance

## Observed decisions (VERIFIED IN CODE)

| Topic | Current choice | Evidence / limitation |
|---|---|---|
| Interface/owner model | Single configured Telegram chat ID (`TELEGRAM_OWNER_CHAT_ID1`) | `src/telegram/bot.ts`; single-owner gate. |
| Runtime/server | TypeScript ESM, Fastify | `package.json`, `tsconfig.json`, `src/server.ts`. |
| Database | PostgreSQL + `pg` + Drizzle (`0000`–`0014`) | `src/db/schema.ts`, `drizzle/`; 21 Drizzle table exports in the current schema. |
| Test isolation | Mandatory `PIOS_DISABLE_DB_PERSISTENCE=true` + `test-db-guard.ts` | Offline suites never hit live DB; DB tests refuse `neondb` without explicit opt-in & disposable `PIOS_TEST_DATABASE_URL`. |
| Telegram | Grammy; `TELEGRAM_MODE=polling` active; webhook branch preserved | `src/index.ts`, `src/server.ts`; live owner acceptance is in progress. One inbound DB insert failed during observed DNS/connectivity errors; later owner turns completed and a watcher persisted. Sustained reliability is unverified. Credential rotation is `DEFERRED: OWNER ACTION REQUIRED`; preserve current credentials and polling. Raw runner/bot error logging needs redaction and regression coverage at an owner-approved restart. See `PIOS_TELEGRAM_OWNER_ACCEPTANCE_REPORT.md`. |
| Orchestrator & Playbooks | Deterministic-first intent + Gemini fallback, 6 active / 6 planned playbooks, quality gates | `src/intelligence/`, `playbooks/`, `toolbox/`. |
| AI | Direct Gemini REST (`GEMINI_API_KEY1`) & task routing | `src/ai/`; RPM metadata still unenforced; no multi-provider switch yet. |
| News collection & search | SSRF-safe RSS/Atom (`FMCIDE Nigeria`, `TechCabal` verified replacements) + word-boundary ranker | `src/news/`, `src/intelligence/interaction/stored-news-search.ts`; `NITDA` RSS dead upstream. |
| Scheduler | In-process PostgreSQL `FOR UPDATE SKIP LOCKED` leases, retries, `Africa/Lagos` daily recurrence | `src/scheduler/`; no separate worker process or HTTP retry/cancel API yet. |
| Documents | Opt-in (`DOCUMENTS_ENABLED=false` default) TXT/PDF/DOCX text extraction, search, deletion | `src/documents/`; extracted text unencrypted; originals discarded. |
| Email | Optional Resend REST adapter for briefs, digests, alerts, and reminders | `src/email/`; disabled unless all three Resend vars set; live email untested. |
| Live acquisition | arXiv/Crossref public APIs; stored search remains primary; live general web search disabled | `src/intelligence/acquisition/`; Brave Search removed; external snippets are never presented as full retrieved or verified articles. |

## Decisions required before MVP closeout / V1

1. Execute owner-approved DB hygiene (`NITDA` disable, legacy `conversation_contexts` drop, `chat_id = 4242` execution cleanup).
2. Provision dedicated disposable CI PostgreSQL database for `npm run test:db` (**Layer 12**).
3. Complete isolated-DB/live verification for Layer 11 reminders and retention boundaries.
4. Approve document encryption, OCR, and AI privacy policy before enabling `DOCUMENTS_ENABLED=true` for sensitive files (**Layer 10 / V1 L13–17**).
5. Enforce Gemini RPM limits and decide multi-provider/OpenRouter policy.
