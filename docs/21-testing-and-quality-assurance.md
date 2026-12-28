# Testing and Quality Assurance

## Verification boundary & test isolation guarantee

PIOS enforces a strict separation between **offline unit/black-box suites**, **guarded disposable PostgreSQL tests**, **mocked API adapter tests**, and **live runtime probes**:

1. Every automated offline command (`npm test`, `npm run test:intelligence`, `npm run test:blackbox`) sets `NODE_ENV=test`, `PIOS_DISABLE_DB_PERSISTENCE=true`, and clears live `DATABASE_URL` / `GEMINI_API_KEY1` / `TELEGRAM_BOT_TOKEN` before importing `src/` modules. `src/config.ts` and `src/intelligence/playbooks/executor.ts` honor `PIOS_DISABLE_DB_PERSISTENCE=true` so tests **never insert, update, or delete live Neon PostgreSQL rows**.
2. DB-mutating scripts (`npm run test:db` and `scripts/test-message-context-db.ts`) invoke `scripts/test-db-guard.ts` (`prepareIsolatedDbEnv()` + `assertDisposableTestDatabase(db)`). They **refuse to execute and exit `1`** unless BOTH `PIOS_ALLOW_DB_TESTS=true` AND an explicit disposable `PIOS_TEST_DATABASE_URL` (non-`neondb`) are provided.

## Verification commands

| Command | Scope & isolation | Evidence status |
|---|---|---|
| `npm run lint` | `tsc --noEmit` across `src/` + `scripts/tsconfig.json` | **LOCALLY VERIFIED:** exit 0. |
| `npm test` | Offline task routing, TXT/PDF/DOCX extraction, mocked Resend, literal keyword matching, Telegram middleware, SSRF checks, acquisition/adversarial search, and mocked email. | **LOCALLY VERIFIED (offline):** exit 0, zero DB writes. |
| `npm run test:intelligence` | Offline time-window (`Africa/Lagos`), deterministic intent routing (19 checks), 22 conversational-context & FIFO scenarios, 10 playbook/toolbox checks, and 5 reminder/retention checks. | **LOCALLY VERIFIED (offline):** exit 0, zero DB writes. |
| `npm run test:blackbox` | Independent end-to-end offline black-box acceptance across 6 suites: elliptical/integration follow-ups (`Twitter`/`How`/`Why?`), runtime introspection (`GET_SYSTEM_INFO`), style preferences persistence & effect, Nigeria AI routing vs planned policy diffing, all 10 stored-news search scenarios (`"AI and technology"`, `"Nigeria AI"`, `"MCP"`, stopword/empty safety, per-item emoji, trust badges), and `delivery_status` (`delivered` / `unknown` / `failed`). | **LOCALLY VERIFIED (offline):** all 6 suites pass cleanly with zero DB writes. |
| `npm run test:acquisition` | Adversarial stored-news SQL/ranking, live-provider parsing, static HTML indexing, and source lifecycle. | **LOCALLY VERIFIED (offline):** exit 0. |
| `npm run test:email` | Mocked Resend transport, retries, templates, preferences, and weekly schedule. | **LOCALLY VERIFIED (mocked):** exit 0; not live evidence. |
| `npm run test:reminders` | In-memory timezone/recurrence/cancellation/completion/retry and retention behavior. | **LOCALLY VERIFIED (offline):** exit 0; not isolated PostgreSQL evidence. |
| `npm run test:db` | `test-scheduler-persistence.ts` + `test-document-storage.ts` guarded by `test-db-guard.ts`. | **FAIL-CLOSED UNLESS DISPOSABLE TEST DB CONFIGURED:** refuses live `neondb` (exit 1). |
| `npm run build` | Compiles `src/` to `dist/`. | **LOCALLY VERIFIED:** exit 0. |

## Live runtime checks performed separately

- **Repository migration history:** Additive migrations `0000`–`0014` exist in `drizzle/`; no live migration or database cleanup was executed in the latest verification pass.
- **Live read-only feed verification:** `fetchFeed` + `parseFeed` verified live against `https://fmcide.gov.ng/feed/` (6 items) and `https://techcabal.com/feed/` (10 items); `https://nitda.gov.ng/feed/` reproduced `unexpected response content type`.
- **Not yet automated in CI:** Disposable CI test database provisioning for `npm run test:db` and automated live end-to-end Telegram replay of post-remediation flows.
