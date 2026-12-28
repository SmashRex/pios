# Testing and Quality Assurance

## Verification boundary & test isolation guarantee

PIOS enforces a strict separation between **offline unit/black-box suites**, **guarded disposable PostgreSQL tests**, **mocked API adapter tests**, and **live runtime probes**:

1. Every automated offline command (`npm test`, `npm run test:intelligence`, `npm run test:blackbox`) sets `NODE_ENV=test`, `PIOS_DISABLE_DB_PERSISTENCE=true`, and clears live `DATABASE_URL` / `GEMINI_API_KEY1` / `TELEGRAM_BOT_TOKEN` before importing `src/` modules. `src/config.ts` and `src/intelligence/playbooks/executor.ts` honor `PIOS_DISABLE_DB_PERSISTENCE=true` so tests **never insert, update, or delete live Neon PostgreSQL rows**.
2. DB-mutating scripts (`npm run test:db`, `scripts/test-message-context-db.ts`, and `npm run test:confirmations:db`) invoke `scripts/test-db-guard.ts` when available. The original application database may be used only for an explicitly authorized development/test run; the guard requires explicit test flags and must verify the actual database identity. It must not be assumed that a Neon hostname or `neondb` name alone proves safety.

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
| `npm run test:safety` | Independent destructive-action side effects: negation, mixed scopes, AI arbitration, malformed parameters, pronouns, reminder title digits and stale targets, duplicate/changed/missing watches and documents, confirmation wrong-owner/action/target/expiry/reuse/concurrency, playbook loading failure, and execution persistence failure. | **BLOCKED after an unexpected `src/db/client.ts` worktree change:** the suite throws `DATABASE_URL is required` when offline tests clear the database URL. |
| `npm run test:confirmations:db` | Original authorized development database confirmation table, process-map reset, independent two-client concurrency, owner/action/target/expiry/reuse, and synthetic document/reminder/watch orchestrator side effects. | **LOCALLY VERIFIED (PostgreSQL):** 8 checks pass. Synthetic fixtures are cleaned in `finally`. |
| `npm run test:db` | `test-scheduler-persistence.ts` + `test-document-storage.ts` guarded by `test-db-guard.ts`. | **VERIFIED with explicit original-development DB guard variables:** scheduler and document suites passed. It is not evidence for live production or a separate disposable database. |
| `npm run build` | Compiles `src/` to `dist/`. | **LOCALLY VERIFIED:** exit 0. |

## Live runtime checks performed separately

- **Database migration 0015:** Applied transactionally and verified live on the configured `neondb` application target. The six correlation columns and `playbook_executions_telegram_update_idx` index exist. A synthetic insert/update/delivery test passed and was deleted. No migration-history table was found; this is a migration-state blocker for `drizzle-kit migrate`, not evidence that 0015 was falsely recorded.

- **Repository migration history:** Additive migrations `0000`–`0014` exist in `drizzle/`; no live migration or database cleanup was executed in the latest verification pass.
- **Gemini-assisted 20-example evaluation:** Live run returned 90.0% accuracy, 86.8% macro F1, 100.0% playbook selection, 95.0% clarification, and 0 mistakes introduced. This does not verify the new AI-first interpretation contract or Telegram owner handling.
- **Independent 90-example adversarial dataset:** Deterministic fallback measured 45.56% intent accuracy, 65.56% clarification accuracy, and 64.44% playbook-selection accuracy. Live Gemini completion was blocked by 503s, invalid structured output, timeouts, and free-tier quota exhaustion.
- **Live read-only feed verification:** `fetchFeed` + `parseFeed` verified live against `https://fmcide.gov.ng/feed/` (6 items) and `https://techcabal.com/feed/` (10 items); `https://nitda.gov.ng/feed/` reproduced `unexpected response content type`.
- **Not yet automated in CI:** Disposable CI test database provisioning for `npm run test:db` and automated live end-to-end Telegram replay of post-remediation flows.
