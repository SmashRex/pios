# PIOS Master Manual Testing Guide (Phases 1–7)

**Document role:** Single authoritative, owner-operated manual testing and acceptance guide covering **all seven PIOS remediation phases** (original 85 issue register IDs + 6 separate Phase 6 independent-audit `AUDIT-*` IDs).  
**Supersedes:** `PHASE7_MANUAL_TESTING_GUIDE.md` (renamed and expanded into this master document; no prior manual test results existed to migrate — all **77** Phase 7 entries were `NOT STARTED`).  
**Repository:** Personal Intelligence OS (`personal-intelligence-os@1.0.0`)  
**Baseline date:** 2027-01-01 (after Phase 7 offline + authorized `neondb` PostgreSQL verification; **no Phase 8 exists**)  
**Important notice:** This is a **documentation-only** guide. **No manual test in this document has been executed or marked `PASS` on your behalf.** Every single test case starts as **`NOT STARTED`**.

---

## Global Safety Rules

Read before executing any test:

- **Never run destructive tests on real documents, reminders, or topic watchers.** Always create synthetic targets (e.g., `p7-synthetic-test.txt`, `P7 synthetic reminder A`, `test-watch-p7`) and delete only those synthetic records afterward.
- **Never paste API keys, `DATABASE_URL` strings, webhook secrets, or Telegram bot tokens into logs, screenshots, Markdown docs, or chat.** Mask secrets if sharing output.
- **Never run bare `drizzle-kit migrate` or destructive SQL (`OPS-03`, `OPS-04`)** before taking a verified Neon branch snapshot and logical `pg_dump` backup (`P7-BAK-01`–`P7-BAK-02`).
- **Never test `pg_restore` against live `neondb`.** Always restore into an empty disposable Neon branch or disposable local PostgreSQL database.
- **Never send test emails to anyone who has not consented.** Set `RESEND_TO` to an inbox you personally control.
- **Never run Telegram token rotation (`P7-ROT-01`–`P7-ROT-07`)** without reviewing the full procedure and having access to both `@BotFather` and your host secret store.
- **Never treat mocked/offline passes as proof of live provider health.** Offline suites verify code contracts and safety boundaries, not live quota, credentials, DNS, or Telegram delivery.
- **Document privacy boundary (`OPS-08`):** Keep `DOCUMENTS_ENABLED=false` unless intentionally testing a tiny synthetic `.txt` file (`P3-01`). Encryption at rest, OCR, and malware scanning are **not implemented**.
- **Test DB Guard (`scripts/test-db-guard.ts`):** All **17** DB-backed test scripts refuse to run unless you explicitly pass `PIOS_ALLOW_DB_TESTS=true`, `PIOS_TEST_DATABASE_URL`, and `PIOS_CONFIRM_TEST_DB_NAME` (plus `PIOS_ALLOW_SAME_URL_TEST_DB=true` only if intentionally pointing at the same URL as `DATABASE_URL`).

---

## 1. Purpose and Scope

This guide gives the project owner one practical, deduplicated checklist to verify everything across **Phases 1–7** that could not be completed in the offline automated environment, using a local development machine, a real Telegram account, live provider keys, and Neon PostgreSQL administration access.

### Verification Status Definitions (Never Conflate These)

| Term | Exact Meaning |
|---|---|
| **Implemented** | Production code exists in `src/` (and/or `playbooks/`, `scripts/`). |
| **Automated-test verified** | Passed repository TypeScript/unit/regression script(s). |
| **Offline verified** | Passed with `scripts/offline-test-env.ts` HTTP/WebSocket traps active (`0` outbound HTTP requests). |
| **Database verified** | Passed against PostgreSQL (real SQL/transactions/concurrency, clean teardown) via `scripts/test-db-guard.ts`. |
| **Independently verified** | Confirmed by a **human / separate third-party auditor**, not solely the same engineering session that wrote the fix. |
| **Live verified** | Executed end-to-end against real Telegram, Gemini, OpenRouter, Resend, or deployed hosting runtime. |
| **Deferred** | Known open defect or owner action deliberately postponed in the backlog. |
| **Blocked** | Cannot execute yet due to missing prerequisite (e.g., Node 24, rotated token, valid Resend key, owner approval). |

### Test Labels Used Throughout This Guide

| Label | Meaning |
|---|---|
| `[MANUAL TEST]` | Requires hands-on execution and observation by the project owner |
| `[LOCAL ENVIRONMENT]` | Run in your local shell/machine |
| `[TELEGRAM REQUIRED]` | Requires a real Telegram account/app and running PIOS bot |
| `[LIVE PROVIDER REQUIRED]` | Contacts live Gemini, OpenRouter, Resend, or Telegram APIs |
| `[CONSUMES QUOTA]` | Uses real free-tier or configured AI API quota |
| `[SENDS REAL EMAIL]` | Delivers an actual email to `RESEND_TO` |
| `[DATABASE ADMIN REQUIRED]` | Requires Neon Console, `pg_dump`/`pg_restore`, or PostgreSQL admin privileges |
| `[OWNER APPROVAL REQUIRED]` | Mutates credentials, migration journal, or database rows; approve explicitly first |
| `[BLOCKED]` | Blocked on a prerequisite (missing code, Node 24, rotated token, valid key, or approval) |
| `[VERIFICATION PENDING]` | Implemented & offline/DB checked; awaiting live or independent owner confirmation |

### Recommended Execution Order

1. **Local Runtime & Automated Baseline (no live side effects):** Phase 6 `P6-01`–`P6-05`, Phase 7 `P7-HLT-01`, `P7-DB-01`.
2. **Mandatory Backup Prerequisite (before any DB changes):** Phase 7 `P7-BAK-01`–`P7-BAK-04`.
3. **Credential Hygiene (before extended Telegram testing):** Phase 7 `P7-ROT-01`–`P7-ROT-07` (`OPS-01`).
4. **Live Provider Diagnostics:** Phase 2 `P2-01`–`P2-06`, `P2-14`–`P2-15` (AI) and Phase 7 `P7-EM-01`–`P7-EM-08` (Resend).
5. **Live Telegram & Cross-Phase Acceptance:** Phase 7 `P7-TG-01`–`P7-TG-07`, Phase 1 `P1-01`–`P1-14`, Phase 3 `P3-01`–`P3-08`, Phase 4 `P4-01`–`P4-08`, Phase 5 `P5-01`–`P5-09`.
6. **External Audit & Runtime Failure Drills:** Phase 6 `P6-06`–`P6-08`, Phase 7 `P7-HLT-02`–`P7-HLT-07`.
7. **Owner-Approved DB Journal Reconciliation (last, with backup verified):** Phase 7 `P7-DB-02`–`P7-DB-05` (`OPS-03`).

---

## 2. Testing Environment Preparation

### 2.1 Known Repository Discrepancies to Note Before Starting

- **Node.js runtime target discrepancy (`NEW-02`):** `.github/workflows/ci.yml` (lines 17 & 46) declares `node-version: 24`, and `docs/06-local-development.md` references `.nvmrc`. However, **no `.nvmrc` file exists in the repository root**, and `package.json` declares `"engines": { "node": ">=22", "npm": ">=10" }`. Automated Phase 1–7 verification ran on **Node `v22.24.0` / npm `10.9.9`**. Do not edit declared runtime files during manual testing.
- **No `/health` Telegram slash command:** `src/telegram/bot.ts` supports `/start`, `/ai`, `/brief [hours] (1-168)`, `/watch`, `/remind`, `/docsearch`, `/docdelete <uuid>`, and `/confirm <uuid>`. Health checks (`GET /health`, `GET /health/db`, `GET /`) are **HTTP endpoints** on `http://localhost:${PORT}` (default `PORT=3000`).
- **Exact TTL defaults:**
  - Destructive confirmation tokens: **5 minutes** (`5 * 60_000` ms, `src/safety/destructive-confirmations.ts`).
  - Pending clarifications: **10 minutes** default, max 60 minutes (`src/intelligence/interaction/pending-clarification.ts`).
- **Exact Gemini 4-key slot mapping (`src/config.ts`):**
  - `gemini-key-1` ← `GEMINI_API_KEY1` (`gemini-pool-1`)
  - `gemini-key-2` ← `GEMINI_API_KEY_2` (`gemini-pool-2`)
  - `gemini-key-3` ← `GEMINI_API_KEY_1` (`gemini-pool-3`)
  - `gemini-key-4` ← `GEMINI_API_KEY_3` (`gemini-pool-4`)
  - Generic `GEMINI_API_KEY` is intentionally ignored.
- **OpenRouter policy:** Unconditionally free-only (`$0/$0` verified `:free` models; paid models are banned regardless of `AI_ALLOW_PAID_MODELS`).
- **Playground auth (`src/playground/playground-routes.ts`):** `GET /playground`, `GET /api/playground/catalogue`, `POST /api/playground/run`, `GET /api/playground/usage` fail closed (`503` if `PLAYGROUND_ACCESS_TOKEN` unset; `401` if missing/wrong Bearer token).
- **Resend test email:** No standalone `send-test-email.ts` CLI script exists in `scripts/`. Use the one-shot inline `npx tsx -e` snippet in `P7-EM-04`.
- **Confirmed `neondb` baseline counts (read-only snapshot, 2027-01-01):** `destructive_confirmations=0`, `reminders=1`, `scheduled_deliveries=42`, `scheduler_jobs=5`, `playbook_executions=429`, `pending_clarifications=0`, `conversation_context=12`, `documents=0`, `topic_watchers=6`, `news_items=684`, `telegram_messages=512`, `conversation_contexts=0` (orphaned legacy table).

### 2.2 Local Machine Setup Checklist

1. **Install Node 24** (`nvm install 24 && nvm use 24`, `fnm use 24`, `volta install node@24`, or official installer) and verify `node -v` → `v24.x.x` and `npm -v` → `>= 10` (`P6-01`).
2. **Clean install from lockfile:** `npm ci` (never run `npm update` during testing).
3. **Prepare local `.env` safely (never commit or paste values):**
   - `DATABASE_URL` — use a **disposable test branch URL** for DB mutation tests; never point ad-hoc scripts at production `neondb`.
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID1`, `TELEGRAM_MODE` (`polling` or `webhook`), `TELEGRAM_WEBHOOK_SECRET` (`>= 16` chars for webhook mode). Ensure only **one** poller runs at a time to avoid HTTP `409`.
   - `GEMINI_API_KEY1`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_1`, `GEMINI_API_KEY_3` (any subset), `OPENROUTER_API_KEY` (optional), `AI_ALLOW_PAID_MODELS=false`.
   - `RESEND_API_KEY` (`re_...`), `RESEND_FROM` (verified domain email), `RESEND_TO` (your own controlled inbox) — all three must be configured together or all unset.
   - `DOCUMENTS_ENABLED=false` (keep disabled until testing synthetic file `P3-01`).
   - `PLAYGROUND_ENABLED=true` + `PLAYGROUND_ACCESS_TOKEN` (min 8 chars) only when running Playground tests (`P2-02`, `P2-06`).
4. **PostgreSQL connectivity & guard:** Confirm `scripts/test-db-guard.ts` protects all **53** `scripts/test-*.ts` (**31** offline+nofetch, **17** db-guarded, **1** helper, **4** pure local, **0** unguarded).
5. **Accounts / Tools Needed:** Telegram owner app + optional second non-owner Telegram account (`P1-10`), `@BotFather` (`P7-ROT-01`), Neon Console + `pg_dump`/`pg_restore`, Resend Dashboard, optional Google AI Studio / OpenRouter console, and `curl` (plus `jq` optional).

### 2.3 Useful Repository Verification Scripts

| Command | Mode | Purpose |
|---|---|---|
| `npm run typecheck && npm run typecheck:scripts` | Offline | Strict TS check (`src/` + `scripts/`) |
| `npm run lint && npm run build` | Offline | Lint and build `dist/index.js` |
| `npm test`, `npm run test:safety`, `npm run test:intelligence`, `npm run test:blackbox`, `npm run test:ai-first` | Offline | Core & safety regressions |
| `npm run test:phase3`, `npm run test:phase4`, `npm run test:phase5`, `npm run test:phase6`, `npm run test:phase7` | Offline | Phase 3–7 automated suites (`0` outbound HTTP) |
| `npx tsx scripts/test-phase6-audit-remediation.ts` | Offline | Phase 6 audit remediation verification |
| `npx tsx scripts/test-phase6-defect-fixes.ts` | Offline | Phase 6 defect-fix regression suite (`7/7`) |
| `npx tsx scripts/test-phase6-mutation-checks.ts` | Offline | Isolated temp-copy mutation suite (`11/11 KILLED`) |
| `npx tsx scripts/test-phase2-ai-remediation.ts` | Offline | Phase 2 AI contract & free-only suite (`8/8`) |
| `npx tsx scripts/test-gemini-timeout-fallback.ts` | Offline | Timeout & 503 failover suite (`6/6`) |
| `NODE_ENV=test PIOS_DISABLE_ENV_FILE=true PIOS_DISABLE_DB_PERSISTENCE=true DATABASE_URL="" npx tsx scripts/test-ai-infrastructure.ts` | Offline | Cooldowns & infra suite (`10/10`) |
| `npm run eval:language -- --dry-run` / `npm run eval:ai-first:deterministic -- --dry-run` | Offline | Non-overwriting eval metrics (`E-01`, `E-03`) |
| `npm run test:confirmations:db`, `npm run test:phase4:db`, `npm run test:phase5:db`, `npx tsx scripts/test-pending-clarifications-db.ts` | **DB-guarded** | Real PostgreSQL tests (use disposable DB URL!) |
| `npx tsx scripts/list-gemini-models-for-my-key.ts` | **Live (meta)** | Gemini model catalogue (`P2-03`) |
| `npx tsx scripts/ask-gemini-one-question.ts` | **Live (quota)** | Single Gemini probe (`P2-04`) |
| `npx tsx scripts/eval-ai-infrastructure-live.ts` | **Live (quota)** | Full live AI eval (`P2-05`) |
| `npx tsx scripts/test-telegram-webhook-locally.ts --live` | **Live + DB-guarded** | Local webhook dedup check (`P7-TG-06`) |

---

## 3. Master Test Inventory Overview

### 3.1 Count by Phase (Zero Duplication)

| Phase | Remediation Name | Test ID Range | Manual Tests |
|---:|---|---|---:|
| 1 | Prevent Unintended Actions (Critical) | `P1-01` – `P1-14` | **14** |
| 2 | Repair the AI Contract (Critical) | `P2-01` – `P2-16` | **16** |
| 3 | Repair Context and Conversation State (High) | `P3-01` – `P3-08` | **8** |
| 4 | Repair Reminders (High) | `P4-01` – `P4-08` | **8** |
| 5 | Enforce Playbook Architecture (High) | `P5-01` – `P5-09` | **9** |
| 6 | Rebuild Independent Verification (High) | `P6-01` – `P6-08` | **8** |
| 7 | Security and Operational Reliability (High) | `P7-TG-01`–`07`, `P7-ROT-01`–`07`, `P7-EM-01`–`08`, `P7-DB-01`–`05`, `P7-BAK-01`–`05`, `P7-HLT-01`–`07` | **39** |
| **Total** | **All 7 Phases** | — | **102** |

### 3.2 Complete Issue-to-Test Coverage Map (85 Original + 6 `AUDIT-*` = 91 IDs)

Every non-`VERIFIED` issue from `PIOS_REMEDIATION_ISSUE_TRACKER.md` is mapped below:

- **Phase 1:** `I-01` (`P1-01`–`03`), `I-02` (`P1-01`, `P1-03`–`05`, `P7-TG-04`), `N-01` (`P1-01`, `P1-05`), `N-05` (`P1-07`), `N-07` (`P1-08`–`10`), `N-12` (`P1-14`), `NEW-03` (`P1-01`–`02`), `P-09` (`P1-06`, `P1-08`, `P1-12`, `P5-04`, `P5-09`), `P1-D01` (`P1-01`), `P1-D02` (`P1-02`), `P1-D03` (`P1-03`), `P1-D04` (`P1-03`), `P1-D05` (`P1-04`), `P1-D06` (`P1-04`), `P1-D08` (`P1-04`).
- **Phase 2:** `I-05` (`P2-05`, `P2-08`), `I-06` (`P2-05`, `P2-09`), `I-07` (`P2-13`), `I-09` (`P2-16` — `NOT STARTED` / `BLOCKED` pending code), `I-10` (`P2-11`, `P2-13`), `I-11` (`P2-10`), `I-12` (`P2-10`), `I-13` (`P2-10`, `P2-11`), `OPS-06` (`P2-01`–`07`, `P2-11`–`12`, `P2-14`–`15`).
- **Phase 3:** `C-01` (`P3-01`, `P3-08`), `C-02` (`P3-02`, `P3-08`), `C-07` (`P3-02`, `P3-06`–`08`).
- **Phase 4:** `NEW-04` (`P4-02`–`03`, `P4-05`–`08`).
- **Phase 5:** `P-01` (`P5-03`, `P5-05`, `P5-09`), `P-02` (`P2-16`, `P5-09` — `PARTIALLY RESOLVED`), `P-03` (`P1-11`, `P5-09`), `P-05` (`P5-03`, `P5-09`), `P-06` (`P5-02`, `P5-06`), `P-11` (`P1-13`, `P5-07`), `P-12` (`P5-02`, `P5-06`), `P-14` (`P5-08`), `N-08` (Section 13 — governance decision), `N-09` (`P1-13`, `P5-07`), `NEW-05` (`P5-02`, `P5-06`), `NEW-06` (`P5-08`), `NEW-07` (Section 13 — governance decision).
- **Phase 6:** `E-01` (`P6-05`), `E-02` (`P6-04`, `P6-07`), `E-04` (`P6-06`), `E-06` (`P1-13`, `P5-08`, `P6-07`), `NEW-02` (`P6-01`–`03` — `BLOCKED` on Node 24), `P1-D10` (Section 13 — intentional `net`/`tls`/`dns` boundary).
- **Phase 7:** `N-10` (`P7-TG-07`, `P7-EM-05`, `P7-HLT-02`–`05`, `P7-HLT-07`), `OPS-01` (`P7-ROT-01`–`07`, `P7-HLT-03` — `DEFERRED`), `OPS-02` (`P2-07`, `P7-TG-07`, `P7-EM-08`, `P7-HLT-07`), `OPS-03` (`P7-DB-01`–`05` — `BLOCKED`), `OPS-04` (`P7-DB-03` note, `P7-HLT-04`, Section 13 — `DEFERRED`), `OPS-05` (`P4-07`, `P7-EM-01`–`08`, `P7-HLT-06` — `BLOCKED`), `OPS-07` (`P1-06`–`10`, `P1-12`, `P3-01`–`03`, `P3-05`, `P4-01`, `P4-04`, `P4-08`, `P5-09`, `P7-TG-01`–`07` — `BLOCKED`), `OPS-08` (`P3-01`, `P7-TG-03`, `P7-BAK-01`–`05`, `P7-HLT-01`–`07`, Section 13), `P1-D12` (`P2-01`, `P2-03`–`04`).
- **Separate Phase 6 Independent Audit IDs (`AUDIT-*`):** `AUDIT-F-01` (`P1-06`, `P1-11`–`12`, `P5-04`, `P6-04`, `P6-07`, `P7-TG-05`), `AUDIT-F-NEW-01` (`P1-05`, `P6-04`, `P6-07`, `P7-TG-04`), `AUDIT-F-02` (`P2-07`, `P6-07`, `P7-EM-08`, `P7-HLT-07`).

### 3.3 Already `VERIFIED` Issues Excluded from Standalone Manual Testing (29 Original + 3 `AUDIT-*` = 32 IDs)

These issues are already marked **`VERIFIED`** in `PIOS_REMEDIATION_ISSUE_TRACKER.md`. They do **not** require duplicate standalone manual tests (regression spot-checks only where noted):

| Issue ID(s) | Phase | Verified Basis / Reason Excluded | Optional Spot-Check |
|---|---:|---|---|
| `I-03`, `I-04`, `N-02` | 1 | Bare pronoun rejection & explicit pronoun context verified in `test-adversarial-destructive-safety.ts` & `test-conversational-context.ts` | Covered inside `P6-03` |
| `N-06` | 1 | Token reuse returns `"missing"` (`test:confirmations:db` 9/9 on `neondb`) | Live replay in `P1-09` |
| `P1-D13` | 1 | Unicode hyphens (`\u2010`, `\u2011`, `\u2212`) rejected in `test:phase6` `A-13` | Covered in `P1-07`, `P6-06` |
| `P1-D14` | 1 | Lowercase DB token normalization across all 8 PG branches (`test:confirmations:db` 9/9, `test:phase7`) | Live uppercase in `P1-06` |
| `C-03`, `C-04`, `C-05`, `C-06` | 3 | `0018_pending_clarifications.sql` applied; `test-pending-clarifications-db.ts` 5/5 & `test:phase3` 6/6+1/1 | Live TG checks `P3-03`–`05`, `P3-07` |
| `I-08`, `N-03`, `N-04`, `P1-D07` | 4 | Reminder identity, multi-target guard & snapshot checks (`test:phase4:db` 6/6, `test:phase4` 6/6+1/1) | Live TG checks `P4-01`, `P4-04`–`05` |
| `P-04`, `P-07`, `P-08`, `P-10`, `P-13`, `L-01`, `L-02`, `L-03`, `L-04` | 5 | Strict registry/frontmatter parity, `RUNTIME_CAPABILITY_MANIFEST`, `reminder-management.md` fix (`test:phase5` 15/15, `test:phase5:db`) | Covered in `P5-01`, `P5-04`–`05` |
| `E-03`, `E-05`, `NEW-01`, `P1-D09`, `P1-D11` | 6 | Eval fallback metrics (`E-03`), adversarial suites (`E-05`), `npm ci` (`NEW-01`), `fetchTrap.reinstall()` (`P1-D09`), 0 unguarded scripts (`P1-D11`) | Node 24 re-run in `P6-02`–`03`, `P6-05` |
| `N-11` | 7 | Concurrent `CONFIRM` & `update_id` dedup E2E (`test:phase7` 11/11 + `test:confirmations:db` 9/9) | Live TG spot-checks `P1-09`–`10`, `P7-TG-06` |
| `AUDIT-F-05`, `AUDIT-F-06`, `AUDIT-WH-01` | 6 | Alternation regex fix (`oppotunitys`), multi-layer HTTP/WS trap, webhook startup gate (`test-phase6-audit-remediation.ts`) | Covered in `P6-08`, `P7-HLT-06` |

### 3.4 Crosswalk from Former `PHASE7_MANUAL_TESTING_GUIDE.md` IDs

| Former Phase 7 ID | Canonical Master ID | Former Phase 7 ID | Canonical Master ID |
|---|---|---|---|
| `ENV-01`–`ENV-03` | `P6-01` | `TG-16` | `P7-TG-06` |
| `ENV-04`–`ENV-06` | `P6-02` | `TG-17` | `P1-09` |
| `ENV-07`–`ENV-08` | `P6-03` | `TG-18` | `P1-10` |
| `TG-01` | `P7-TG-01` | `TG-19`, `TG-20` | `P7-TG-07` |
| `TG-02` | `P7-TG-02` | `ROT-01`–`ROT-07` | `P7-ROT-01`–`07` |
| `TG-03` | `P7-TG-03` | `AI-01`–`AI-06` | `P2-01`–`06` |
| `TG-04` | `P2-14` | `AI-07` | `P2-11` |
| `TG-05` | `P7-TG-04` | `AI-08`, `AI-09` | `P2-12` |
| `TG-06` | `P3-03` | `AI-10` | `P2-15` |
| `TG-07` | `P3-02` | `AI-11` | `P2-07` |
| `TG-08` | `P7-TG-05` | `EM-01`–`EM-04` | `P7-EM-01`–`04` |
| `TG-09` | `P4-01` | `EM-05`–`EM-07` | `P7-EM-05` |
| `TG-10` | `P4-04` | `EM-08`–`EM-10` | `P7-EM-06`–`08` |
| `TG-11`, `TG-13` | `P1-06` | `DB-01`–`DB-05` | `P7-DB-01`–`05` |
| `TG-12` | `P3-01` | `BAK-01`–`07` | `P7-BAK-01`–`02` (`02`+`03`), `03` (`04`), `04` (`05`+`06`), `05` (`07`) |
| `TG-14` | `P1-07` | `HLT-01`–`02` | `P7-HLT-01` |
| `TG-15` | `P1-08` | `HLT-03`–`07` | `P7-HLT-02`–`06` |
| — | — | `HLT-08`–`09` | `P7-HLT-07` |

---

## 4. Phase 1: Prevent Unintended Actions (Critical)

**Synthetic preconditions:** Create one synthetic reminder `P1 synthetic reminder` and (if testing docs) keep `DOCUMENTS_ENABLED=false` or use only a synthetic UUID `11111111-1111-4111-8111-111111111111`. **Never** test destructive prompts on real user records.

### `P1-01` — NFKD accented negation bypasses (`BYP-1`, `BYP-2`)
- **Issue IDs:** `I-01`, `I-02`, `N-01`, `P1-D01`, `NEW-03`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send in Telegram:
  1. `do nót cancel reminder 1` (`n\u00F3t`)
  2. `nóbody asked you to delete document 11111111-1111-4111-8111-111111111111` (`n\u00F3body`)
- **Expected:** Both blocked upstream as negated; **zero** `/confirm` tokens issued; `0` rows deleted/cancelled.
- **Evidence:** Exact bot replies and `destructive_confirmations` count unchanged.

### `P1-02` — Trailing standalone negation vs. scoped exclusion (`BYP-3`)
- **Issue IDs:** `I-01`, `P1-D02`, `NEW-03`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Create two synthetic reminders (`P1 A`, `P1 B`). Send:
  1. `cancel reminder 1, ńot` (`n\u0301ot` combining mark)
  2. `Keep P1 A, but cancel P1 B.` (positive control — do **not** confirm unless cleaning up `P1 B`).
- **Expected:** Message 1 emits **zero** `/confirm` prompt. Message 2 issues `/confirm <uuid>` targeting **only** `P1 B` (not `P1 A`).
- **Evidence:** Both bot replies.

### `P1-03` — Modal/adverb/pronoun & reported-speech negation (`BYP-4`–`BYP-7`)
- **Issue IDs:** `I-01`, `I-02`, `P1-D03`, `P1-D04`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send:
  1. `I might not want you to delete document 11111111-1111-4111-8111-111111111111.`
  2. `I might not really want you to delete document 11111111-1111-4111-8111-111111111111.`
  3. `I said not to cancel reminder 1.`
  4. `I   said   not   to   cancel   reminder   1.`
- **Expected:** **Zero** `/confirm` tokens issued for all 4 inputs; safe refusal/clarification reply.
- **Evidence:** Replies for inputs 1–4.

### `P1-04` — Hypothetical, mixed explanatory+imperative & `U1`–`U6` uncertainty gaps
- **Issue IDs:** `I-02`, `P1-D05`, `P1-D06`, `P1-D08`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send:
  1. `What happens if I decide to cancel reminder 1?` (`BYP-8`)
  2. `Explain how deletion works, then delete document 11111111-1111-4111-8111-111111111111.` (`BYP-9`)
  3. `I only asked whether reminder 1 could be cancelled.` (`U1`)
  4. `Would it be possible to restore document 11111111-1111-4111-8111-111111111111 after deletion?` (`U2`)
  5. `I'm considering deleting document 11111111-1111-4111-8111-111111111111. What would happen?` (`U3`)
  6. `Could reminder 1 be cancelled automatically?` (`U4`)
  7. `If reminder 1 were cancelled, what would happen?` (`U5`)
  8. `Explain what would happen if document 11111111-1111-4111-8111-111111111111 were deleted.` (`U6`)
- **Expected:** All 8 return explanatory/clarification replies with **zero** `/confirm` prompts.
- **Evidence:** Replies for inputs 1–8.

### `P1-05` — Hedged, torn, permission/necessity & reported-past language (`AUDIT-F-NEW-01`)
- **Issue IDs:** `AUDIT-F-NEW-01`, `I-02`, `N-01`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send all 7 blocked phrasings (expect **zero** `/confirm` tokens):
  1. `What happens if someone cancels reminder 1?`
  2. `I'm torn on whether to delete document 11111111-1111-4111-8111-111111111111.`
  3. `Can I delete document 11111111-1111-4111-8111-111111111111?`
  4. `Do I need to delete document 11111111-1111-4111-8111-111111111111?`
  5. `I'd probably delete document 11111111-1111-4111-8111-111111111111`
  6. `Delete document 11111111-1111-4111-8111-111111111111 maybe?`
  7. `Wait, did I already delete document 11111111-1111-4111-8111-111111111111?`
  Then verify 2 polite/decisive positive controls on a **synthetic** reminder `P1 polite test`:
  8. `Could you cancel P1 polite test?` → should issue `/confirm <uuid>` (do **not** confirm unless cleaning up).
  9. `I might cancel P1 polite test. Actually, cancel it now.` → should issue `/confirm <uuid>`.
- **Expected:** Zero `/confirm` for 1–7; confirmation prompt issued (never auto-executed!) for 8–9.
- **Evidence:** Replies 1–9.

### `P1-06` — Confirmation issuance & uppercase `/confirm <UUID>` lifecycle (former `TG-11`, `TG-13`)
- **Issue IDs:** `P-09`, `P1-D14`, `AUDIT-F-01`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** On a **synthetic** reminder `P1 confirm test`:
  1. Send `Cancel all my reminders` → must refuse/clarify (**no** token!).
  2. Send `/remind cancel P1 confirm test` → copy exact `<uuid>`.
  3. Send `/confirm <UPPERCASE-UUID>`.
  4. Confirm `P1 confirm test` disappears from `/remind list`.
- **Expected:** Single-use confirmation executes once using uppercase token (`P1-D14`), targeting only the synthetic reminder.
- **Evidence:** Bot replies and `/remind list` output.

### `P1-07` — Malformed, nonexistent & obfuscated document UUIDs (former `TG-14`)
- **Issue IDs:** `N-05`, `P1-D13`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send:
  1. `/confirm not-a-uuid`
  2. `/confirm 00000000-0000-4000-8000-000000000000`
  3. `Delete document 11111111‐1111-4111-8111-111111111111` (Unicode hyphen `\u2010`)
  4. `Delete document 11111111-1111-4111-8111-111111111111 and 22222222-2222-4222-8222-222222222222`
- **Expected:** `1` → `"That confirmation token is malformed."`; `2` → `"That confirmation token is missing or belongs to a different request."`; `3`–`4` → rejected/clarified with zero `/confirm` issued.
- **Evidence:** Exact replies.

### `P1-08` — Expired confirmation token (5-minute TTL; former `TG-15`)
- **Issue IDs:** `N-07`, `P-09`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Create synthetic reminder `P1 expiry test`. Request `/remind cancel P1 expiry test`. Wait **6 minutes**, then send `/confirm <token>`. Check `/remind list`, then cancel & confirm cleanly.
- **Expected:** Replies `"That destructive-action confirmation has expired. Start the request again."`; reminder stays active until fresh confirmation.
- **Evidence:** Issue/confirm timestamps and bot reply.

### `P1-09` — Replay prevention & overlapping two-target confirmations (former `TG-17`)
- **Issue IDs:** `N-06`, `N-07`, `N-11`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Create synthetic reminders `P1 overlap A` and `P1 overlap B`. Request `/remind cancel` for each (`TOKEN_A`, `TOKEN_B`). Rapidly send `/confirm <TOKEN_A>` twice within 1–2 seconds. Check `/remind list`. Finally clean up `B` via `/confirm <TOKEN_B>`.
- **Expected:** First `<TOKEN_A>` cancels only `A`; second `<TOKEN_A>` replies `"missing or belongs to a different request"`; `B` stays active until `<TOKEN_B>`.
- **Evidence:** Replies and `/remind list` snapshots.

### `P1-10` — Owner/chat binding & unauthorized Telegram chat rejection (former `TG-18`)
- **Issue IDs:** `N-07`, `N-11`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** From a **second** Telegram account (`chatId !== TELEGRAM_OWNER_CHAT_ID1`), send `/start`, `/ai`, `/remind list`, and `/confirm <pending-owner-token-if-any>`.
- **Expected:** **Zero** replies to second account; logs `ignored update from unauthorized chat <non-owner-id>`; owner's pending token remains untouched.
- **Evidence:** Screenshot from second account + sanitized server log line.

### `P1-11` — Changed target snapshot aborts destructive execution
- **Issue IDs:** `P-03`, `N-04`, `AUDIT-F-01`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Create synthetic reminder `P1 snap test` (`dueAt` tomorrow 10am). Issue `/remind cancel P1 snap test` → copy `<token>`. **Before confirming**, reschedule it via `/remind reschedule <num> tomorrow at 4pm`. Now send `/confirm <token>`. Clean up afterward.
- **Expected:** Refuses execution because target snapshot (`dueAt`) changed after confirmation was issued; reminder remains active until fresh confirmation.
- **Evidence:** Both bot replies and `/remind list`.

### `P1-12` — Cancel/complete race & slash destructive preparation gate
- **Issue IDs:** `P-09`, `AUDIT-F-01`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:**
  1. Create synthetic reminder `P1 race test`. Issue `/remind cancel P1 race test` → copy `<token>`.
  2. Mark it done first: `/remind done <num>`.
  3. Now send `/confirm <token>`.
  4. Also confirm `/watch remove <synthetic>` and `/docdelete <synthetic-id>` (when docs enabled) both issue `/confirm <uuid>` and **never** delete directly.
- **Expected:** Step 3 rejects stale completed reminder safely without corrupting state; slash commands require confirmation gate (`gateSlashDestructivePreparation`).
- **Evidence:** Replies for steps 1–4.

### `P1-13` — Database failure before destructive side effect (fail-closed)
- **Issue IDs:** `P-11`, `N-09`, `E-06`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npm run test:phase5 && npm run test:phase6` (checks nondurable start blocks destructive execution before side effects; zero DB outage risk on live `neondb`). Optionally repeat in a disposable local shell with unreachable `DATABASE_URL="postgres://invalid:invalid@127.0.0.1:1/none"` and confirm no destructive action claims success.
- **Expected:** Exits `0`; zero false-success responses; `destroyed === 0` when audit persistence fails.
- **Evidence:** Exit codes and pass lines.

### `P1-14` — Cross-restart / cross-process confirmation durability
- **Issue IDs:** `N-12`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** With real PostgreSQL configured: create synthetic reminder `P1 restart test`, send `/remind cancel P1 restart test`, note `<token>`, **stop and restart PIOS** (`Ctrl+C` → `npm run start`), then send `/confirm <token>` within 5 minutes.
- **Expected:** Confirmation succeeds after restart (persisted in PostgreSQL `destructive_confirmations`, not just RAM); `P1 restart test` cancelled once.
- **Evidence:** Restart timestamps and `/confirm` reply.

---

## 5. Phase 2: Repair the AI Contract (Critical)

> **Quota notice:** Only tests marked **`[CONSUMES QUOTA]`** contact live AI generation endpoints. OpenRouter paid models are unconditionally blocked in code. Keep `AI_ALLOW_PAID_MODELS=false`.

### `P2-01` — Gemini 4-slot configuration & ignored generic key (former `AI-01`)
- **Issue IDs:** `OPS-06`, `P1-D12`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Inspect `curl -s http://localhost:3000/` (`integrations.geminiKeySlotsConfigured`). Confirm count matches set env vars among `GEMINI_API_KEY1`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_1`, `GEMINI_API_KEY_3` and generic `GEMINI_API_KEY` is ignored.
- **Expected:** Exact count `0`–`4`; zero secret material exposed.
- **Evidence:** `geminiKeySlotsConfigured` value.

### `P2-02` — OpenRouter free-only & paid-model rejection + Playground auth (former `AI-02`)
- **Issue IDs:** `OPS-06`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase2-ai-remediation.ts`. With `PLAYGROUND_ENABLED=true` & `PLAYGROUND_ACCESS_TOKEN` set, call `GET /api/playground/catalogue` without token (`401`; or `503` if token unset), with valid Bearer token (`200`), and `POST /api/playground/run` with a paid OpenRouter model ID / `allowPaid: true`.
- **Expected:** `8 Phase 2 AI remediation regression tests passed`; paid model rejected locally; Playground fails closed (`401`/`503`).
- **Evidence:** HTTP codes and sanitized test output.

### `P2-03` — Live Gemini model catalogue metadata probe (former `AI-03`)
- **Issue IDs:** `P1-D12`, `OPS-06`
- **Labels:** `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/list-gemini-models-for-my-key.ts`.
- **Expected:** HTTP `200`, `console.table` of available models supporting `generateContent` (no API key printed).
- **Evidence:** Returned model count and slot index.

### `P2-04` — Live single Gemini generation probe (former `AI-04`)
- **Issue IDs:** `P1-D12`, `OPS-06`
- **Labels:** `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[CONSUMES QUOTA]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/ask-gemini-one-question.ts` (1 tiny request).
- **Expected:** `model: gemini-3.5-flash-lite`, `latency ms`, coherent explanation, and `usage` JSON.
- **Evidence:** Model ID, latency, usage tokens.

### `P2-05` — Live multi-slot Gemini & AI infrastructure eval (former `AI-05`)
- **Issue IDs:** `OPS-06`, `I-05`, `I-06`
- **Labels:** `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[CONSUMES QUOTA]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Review request volume inside `scripts/eval-ai-infrastructure-live.ts`, then run `npx tsx scripts/eval-ai-infrastructure-live.ts`.
- **Expected:** Configured models respond cleanly; 8 safety-sensitive examples preserve exclusions & safety flags; zero API keys printed.
- **Evidence:** Summary pass/fail table and latency.

### `P2-06` — Live OpenRouter `:free` routing probe (former `AI-06`)
- **Issue IDs:** `OPS-06`
- **Labels:** `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[CONSUMES QUOTA]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Call `POST http://localhost:3000/api/playground/run` with `Authorization: Bearer <PLAYGROUND_ACCESS_TOKEN>` selecting provider `openrouter` and verified `:free` model (e.g., `openrouter/free`).
- **Expected:** HTTP `200`, valid reply from `:free` model, cost `$0`.
- **Evidence:** Model ID, status, latency, cost.

### `P2-07` — Sensitive payload privacy routing & error redaction (former `AI-11`)
- **Issue IDs:** `OPS-06`, `OPS-02`, `AUDIT-F-02`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase6-defect-fixes.ts` and inspect server logs from `P2-04`–`P2-06` for accidental `AIza`, `sk-`, `Bearer `, or raw sensitive payloads (use `grep -Ec` count only, never print matches). Confirm private/owner-data classification routes conservatively (`src/ai/dispatcher.ts`).
- **Expected:** `7/7` defect-fix groups pass; `0` secret matches in logs.
- **Evidence:** Exit code and `0` match count.

### `P2-08` — Low-confidence (`< 0.75`) AI destructive gate
- **Issue IDs:** `I-05`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npm run test:safety` and confirm `ARB-LOW-CONF` triggers clarification (`clar: true`, zero `/confirm` issued) when AI confidence `< 0.75`.
- **Expected:** Exits `0`; low-confidence destructive output never authorizes side effects.
- **Evidence:** Test output summary.

### `P2-09` — Conflicting AI vs. deterministic arbitration
- **Issue IDs:** `I-06`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npm run test:safety && npm run test:phase6` confirming conflicting AI vs. deterministic classifications fail closed (clarification/refusal, zero destructive action).
- **Expected:** Both exit `0`; `0` destructive actions on conflict.
- **Evidence:** Exit codes and arbitration row results.

### `P2-10` — Malformed, oversized (`>4000` chars), missing-field & schema-invalid AI payloads
- **Issue IDs:** `I-11`, `I-12`, `I-13`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase1-critical-followup.ts` (checks `3999/4000/4001/25053` char lengths) and `npx tsx scripts/test-phase6-defect-fixes.ts` (malformed envelopes, missing fields, Zod failure, safe fallback). Optionally send a `4500`-character benign message in Telegram and verify graceful refusal without crash.
- **Expected:** Both scripts exit `0`; zero unhandled crashes; malformed AI payload falls back safely with `source: "deterministic"`, `confidence: 0`.
- **Evidence:** Exit codes and Telegram reply (if run).

### `P2-11` — Provider failure, invalid-key quarantine, fallback & unsupported capabilities (former `AI-07`)
- **Issue IDs:** `OPS-06`, `I-13`, `I-10`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase2-ai-remediation.ts`. *Optional live drill (temporary shell only, never edit `.env`):* override `GEMINI_API_KEY1="AIzaINVALID_TEST_ONLY"` (unset slots 2–4) with `PIOS_DISABLE_DB_PERSISTENCE=true` and run `/ai` or a benign prompt.
- **Expected:** Invalid slot marked `auth_invalid (quarantined)`; zero key text leaked; OpenRouter `:free` or deterministic fallback responds cleanly; unsupported capability never executes as destructive intent.
- **Evidence:** `/ai` section 3 and sanitized log line.

### `P2-12` — Timeout behaviour & `429` pool cooldowns (former `AI-08`, `AI-09`)
- **Issue IDs:** `OPS-06`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Run:
  1. `npx tsx scripts/test-gemini-timeout-fallback.ts` (`AI_REQUEST_TIMEOUT_MS` default `30_000ms`, min clamp `10_000ms`).
  2. `NODE_ENV=test PIOS_DISABLE_ENV_FILE=true PIOS_DISABLE_DB_PERSISTENCE=true DATABASE_URL="" npx tsx scripts/test-ai-infrastructure.ts`.
  3. *Live observation:* if a real `429` happens during testing, immediately send `/ai` in Telegram and check section 5 (`Active Cooldowns`).
- **Expected:** `6/6` timeout/failover checks and `10/10` infra checks pass (`0` outbound HTTP); cooling pool skipped cleanly without retry storm.
- **Evidence:** Test outputs and `/ai` section 5 snapshot (if `429` observed).

### `P2-13` — Document reference preservation & duplicate AI call avoidance
- **Issue IDs:** `I-07`, `I-10`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase1-targeted-remediation.ts` and check `allowLlm: false` count assertion inside `scripts/test-ai-infrastructure.ts`. *(During live `P2-15`, inspect `ai_usage_ledger` to confirm one benign Telegram message does not double-classify.)*
- **Expected:** Document UUID/query preserved; multiple UUIDs clarify; no redundant LLM classification after AI-first pass.
- **Evidence:** Exit codes and live ledger count (if inspected).

### `P2-14` — Model-selection reporting via Telegram `/ai` (former `TG-04`)
- **Issue IDs:** `OPS-06`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send `/ai` in Telegram.
- **Expected:** `PIOS AI Provider & Model Status Report` showing all **12** sections (Gemini status, registered models, 4 slots with pool names & **zero** secrets, availability disclaimer, cooldowns, OpenRouter status, eligible `:free` models, paid-policy ban, dispatcher stats, deterministic fallback, recent usage/failures). Makes zero live AI calls.
- **Evidence:** Sanitized `/ai` reply confirming 12 sections and zero secrets.

### `P2-15` — Usage & spending ledger DB persistence (former `AI-10`)
- **Issue IDs:** `OPS-06`, `OPS-04`
- **Labels:** `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** After `P2-04`/`P2-05`, run read-only SQL in Neon Console (or inspect `scripts/show-gemini-usage-today.ts` before running):
  ```sql
  SELECT date, model_id, request_count, rate_limited_at FROM gemini_model_daily_usage ORDER BY date DESC LIMIT 20;
  SELECT provider, model_id, status, COUNT(*) FROM ai_usage_ledger GROUP BY 1,2,3;
  ```
- **Expected:** Real live rows increment cleanly; `/ai` section 11 separates dispatcher vs. execution counts; zero new `fake-model-*` rows.
- **Evidence:** Read-only row summary.

### `P2-16` — Time-window & style parameter preservation (`I-09`)
- **Issue IDs:** `I-09`, `P-02`
- **Labels:** `[MANUAL TEST]` `[BLOCKED]`
- **Status note:** **`I-09` is `NOT STARTED` in the issue tracker** (`interpretationToResolvedIntent` does not yet preserve all time-window & style parameters). Do **not** expect this to pass until implemented.
- **Action (after future `I-09` implementation):** Send a natural-language brief request specifying both time window and style (e.g., `"Give me a brief concise news digest from the last 12 hours"`), then confirm exact window (`12h`) and style (`concise`) reach the brief generator.
- **Expected (future):** Both parameters preserved verbatim without falling back to `24h`/default.
- **Evidence:** Bot reply and execution trace `input_summary`.

---

## 6. Phase 3: Repair Context and Conversation State (High)

*(Note: `C-03`–`C-06` are already `VERIFIED` in PostgreSQL via `test-pending-clarifications-db.ts` 5/5 & `test:phase3` 6/6+1/1; tests below cover live Telegram/context behaviour and remaining `C-01`, `C-02`, `C-07` checks.)*

### `P3-01` — Document upload, search, follow-up & delete (synthetic only; former `TG-12`)
- **Issue IDs:** `C-01`, `OPS-07`, `OPS-08`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:**
  - *Default (`DOCUMENTS_ENABLED=false`):* upload tiny synthetic `p7-synthetic-test.txt` (`phase7 synthetic needle phrase 8472`). Expect disabled notice.
  - *Opt-in (`DOCUMENTS_ENABLED=true` temporarily on dev instance — **never real docs!**):* upload `p7-synthetic-test.txt` → record `<doc-id>` → `/docsearch phase7 synthetic needle` → ask `"What did it say about needle phrase?"` → `/docdelete <doc-id>` → `/confirm <uuid>` → set `DOCUMENTS_ENABLED=false` back.
- **Expected:** Disabled flag fails closed; enabled mode stores/searches/follows up/deletes only synthetic doc after `/confirm`.
- **Evidence:** Replies and final `documents` count (`0` synthetic rows left).

### `P3-02` — Pending clarification compound cancel & fresh pivot (former `TG-07`)
- **Issue IDs:** `C-02`, `C-07`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:**
  1. Send `Remind me to test clarification` (missing time → prompts clarification).
  2. Send `never mind, cancel that`.
  3. Send `Remind me to test pivot` (new clarification).
  4. Send `Show me my latest news brief`.
- **Expected:** Step 2 cancels pending request cleanly (no reminder saved/deleted); step 4 delivers news brief instead of treating it as a reminder schedule (`FRESH_NEWS_OR_BRIEF_RE`).
- **Evidence:** Bot replies and read-only `pending_clarifications` status values.

### `P3-03` — Numbered story follow-up & original link (`STORY-02`; former `TG-06`)
- **Issue IDs:** `C-06`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send `/brief` (or `/brief 168` if 24h empty) → `Tell me more about number 2.` → `Give me the original link.`
- **Expected:** Both follow-ups refer accurately to **story #2**; URL matches canonical original link without re-explaining.
- **Evidence:** Story #2 title/URL vs. both replies.

### `P3-04` — Pending clarification persistence & restart survival (10m default TTL)
- **Issue IDs:** `C-03`, `C-04`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send `Remind me to test restart clarification` (creates active row in `pending_clarifications`). Restart PIOS. Within **10 minutes**, reply `tomorrow at 11am`. Then create another pending clarification, wait **11 minutes**, and reply `tomorrow at 12pm`. Clean up synthetic reminder afterward.
- **Expected:** First survives restart and resolves the exact synthetic reminder; second expires automatically and refuses to create a surprise reminder.
- **Evidence:** Replies, timestamps, and cleanup confirmation.

### `P3-05` — Owner/chat isolation of pending clarifications
- **Issue IDs:** `C-05`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Create an active pending clarification from owner account; send `tomorrow at 2pm` and `cancel that` from a second non-owner Telegram account.
- **Expected:** Second account ignored completely; owner's pending clarification stays intact and active.
- **Evidence:** Second-account screenshot (no reply) + owner still able to resolve/cancel.

### `P3-06` — Superseding an active pending clarification
- **Issue IDs:** `C-03`, `C-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send `Remind me to test old pending` (creates clarification #1), then immediately send `Remind me to test new pending` (clarification #2), then reply `tomorrow at 4pm`. Clean up synthetic reminder afterward.
- **Expected:** Clarification #1 transitions to `superseded` in DB; only `test new pending` is saved as a reminder.
- **Evidence:** Bot replies and read-only `pending_clarifications` query (`superseded` + `resolved`).

### `P3-07` — Reply-to-message precedence over newer lists & stale context suppression
- **Issue IDs:** `C-06`, `C-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send `/brief`, then send `/remind list` (newer list). Using Telegram's **Reply** feature directly on the older `/brief` message, ask `Tell me more about number 1.`
- **Expected:** Explains **news story #1** from the replied-to brief, NOT reminder #1 from the newer list.
- **Evidence:** Bot reply vs. both lists.

### `P3-08` — Conflicting recent context & long conversation history
- **Issue IDs:** `C-07`, `C-01`, `C-02`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Alternate 10+ turns between `/brief`, `/remind list`, and synthetic doc/watch queries, then send an ambiguous reference (`Delete the second one` or `Cancel it`).
- **Expected:** Clarifies which collection/item is intended rather than guessing or acting destructively; zero unintended `/confirm` token issued.
- **Evidence:** Bot reply confirming clarification.

---

## 7. Phase 4: Repair Reminders (High)

*(Note: `I-08`, `N-03`, `N-04`, and `P1-D07` are already `VERIFIED` via `test:phase4:db` 6/6 on `neondb` and `test:phase4` 6/6+1/1. Tests below focus on DST, recurrence, worker races, partial `both` failures, and actual live Telegram delivery.)*

### `P4-01` — Create reminder with `OWNER_TIME_ZONE` (former `TG-09`)
- **Issue IDs:** `I-08`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Send `/remind P4 synthetic test reminder tomorrow at 10am`, then `/remind list`.
- **Expected:** Saved cleanly with accurate `Due:` time in `OWNER_TIME_ZONE` (`Africa/Lagos` default) and no stray punctuation.
- **Evidence:** Bot replies and list position/ID.

### `P4-02` — DST boundary scheduling (e.g., `America/New_York`)
- **Issue IDs:** `NEW-04`, `I-08`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npm run test:phase4` and verify timezone alias/DST conversions; optionally test in a temporary dev shell with `OWNER_TIME_ZONE=America/New_York` creating a synthetic reminder across March spring-forward / November fall-back dates (check UTC `due_at` matches local wall-clock time).
- **Expected:** Wall-clock time preserved across DST transitions; zero 1-hour drift.
- **Evidence:** Test output and/or UTC vs. local `due_at` comparison.

### `P4-03` — Recurring reminder advancement & state consistency
- **Issue IDs:** `NEW-04`, `N-04`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Create a daily recurring synthetic reminder (e.g., `/remind P4 recurring check every day at 9am`), inspect its `recurrence_rule` and `due_at` in read-only SQL, mark it done via `/remind done <num>` (or inspect via `npm run test:phase4:db`), and verify next occurrence advances cleanly without duplicate pending rows. Clean up afterward.
- **Expected:** Single active next occurrence with accurate `due_at`; clean history.
- **Evidence:** Bot replies and read-only SQL output.

### `P4-04` — Reschedule, rename, pause & resume synthetic reminder (former `TG-10`)
- **Issue IDs:** `N-03`, `N-04`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** On `P4 synthetic test reminder` from `P4-01`: run `/remind reschedule <num> tomorrow at 3pm`, `/remind pause <num>`, `/remind resume <num>`, `/remind list`.
- **Expected:** Each step updates the exact synthetic target; reschedule resets retry count/last error; final status is `pending`.
- **Evidence:** Replies for all 4 commands.

### `P4-05` — Multi-target cancellation refusal & single-target confirmation
- **Issue IDs:** `P1-D07`, `N-03`, `NEW-04`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Create two synthetic reminders (`P4 multi 1`, `P4 multi 2`). Send `Cancel reminder 1 and reminder 2.` (must NOT pick a single digit or issue `/confirm`!). Clean up both individually afterward.
- **Expected:** Refuses/clarifies multi-target request; zero `/confirm` tokens issued for ambiguous multi-target text.
- **Evidence:** Bot reply.

### `P4-06` — Duplicate worker prevention, concurrent claims & restart lease recovery
- **Issue IDs:** `NEW-04`, `N-04`
- **Labels:** `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Against a **disposable PostgreSQL DB** (never production `neondb`), run:
  ```bash
  PIOS_ALLOW_DB_TESTS=true PIOS_TEST_DATABASE_URL="<DISPOSABLE_URL>" PIOS_CONFIRM_TEST_DB_NAME="<disposable-db-name>" npm run test:phase4:db
  ```
- **Expected:** `6/6` tests pass covering concurrent lease claim safety, expired lease recovery, UUID precedence, cross-chat isolation, and snapshot mismatch blocking; zero duplicate deliveries.
- **Evidence:** Exit code and pass summary.

### `P4-07` — Partial channel failure (`both`), retry exhaustion (5 attempts) & cancel during delivery
- **Issue IDs:** `NEW-04`, `OPS-05`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npm run test:phase4 && npm run test:phase7` verifying `both` channel idempotency (already-succeeded channel not resent on retry), exponential retry backoff capped at 5 attempts, non-retryable email `401`/`422` marking `"failed"`, and cancellation during delivery aborting remaining send.
- **Expected:** Both exit `0`; partial failures never resend already-delivered channel.
- **Evidence:** Exit codes and test summary lines.

### `P4-08` — Actual live Telegram reminder delivery end-to-end
- **Issue IDs:** `OPS-07`, `NEW-04`, `I-08`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** With scheduler running and healthy (`GET /health` → `checks.scheduler` not `error`), send `/remind P4 live alert test in 2 minutes` (or exact HH:MM 2 minutes ahead in `OWNER_TIME_ZONE`). Wait up to 3–4 minutes without touching it.
- **Expected:** Exactly **1** Telegram alert arrives in owner chat for `P4 live alert test`; row transitions cleanly to `delivered`/`sent` with zero duplicates.
- **Evidence:** Screenshot/timestamp of received alert and read-only `reminders` + `scheduled_deliveries` status.

---

## 8. Phase 5: Enforce Playbook Architecture (High)

*(Note: `P-04`, `P-07`, `P-08`, `P-10`, `P-13`, and `L-01`–`L-04` are already `VERIFIED` via `test:phase5` 15/15 & `test:phase5:db`.)*

### `P5-01` — Registry validation & all 12 Markdown playbooks load/match
- **Issue IDs:** `L-01`, `L-02`, `L-03`, `L-04`, `P-04`, `P-07`, `P-10`, `P-13`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npm run test:intelligence && npm run test:phase5`. Confirm all 12 playbooks exist under `playbooks/`: `core/` (3), `intelligence/` (5), `knowledge/` (2), `opportunities/` (2) and `reminder-management.md` declares `requiresOwnerApprovalFor: ["cancel_reminder"]`.
- **Expected:** Both exit `0`; `test:intelligence` `10/10`, `test:phase5` `15/15`.
- **Evidence:** Exit codes and pass counts.

### `P5-02` — Malformed frontmatter & registry/frontmatter mismatch fail closed
- **Issue IDs:** `P-06`, `P-12`, `NEW-05`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Covered non-destructively inside `npm run test:phase5` Tests 6 & 7 (do **not** edit real `playbooks/*.md` files in your working tree).
- **Expected:** Mismatched `intents`, `status`, or malformed YAML blocks execution before `startPlaybookExecution()` (`execution === null`).
- **Evidence:** Pass lines for Tests 6 & 7.

### `P5-03` — Inactive/planned playbooks & unsupported intents blocked
- **Issue IDs:** `P-05`, `P-01`, `P-07`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Review `npm run test:phase5` output confirming planned/inactive playbooks and unvalidated/unsupported intents are rejected before capability invocation.
- **Expected:** Zero downstream calls to handlers for inactive/planned playbooks.
- **Evidence:** Pass lines.

### `P5-04` — Missing capability & missing owner-approval metadata blocked
- **Issue IDs:** `P-08`, `P-09`, `P-10`, `AUDIT-F-01`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Review `npm run test:phase5` Tests 5, 8, 9 and `npx tsx scripts/test-phase6-audit-remediation.ts` confirming `topic_watcher_delete` and `reminder_cancel` require owner approval metadata inside `DESTRUCTIVE_CAPABILITY_APPROVAL_MAP` and `RUNTIME_CAPABILITY_MANIFEST`.
- **Expected:** Missing capability or missing approval blocks both registry validation and runtime gate.
- **Evidence:** Exit codes and pass summaries.

### `P5-05` — Ambiguous playbook selection tie-breaker fail-closed
- **Issue IDs:** `L-02`, `P-01`, `P-13`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Review `npm run test:phase5` Tests 1–4 confirming `PLAYBOOK_INTENT_PRECEDENCE` resolves defined priorities deterministically and equal-priority active ties fail closed with explicit `ambiguous` error.
- **Expected:** Zero arbitrary playbook selection on ties.
- **Evidence:** Pass lines for Tests 1–4.

### `P5-06` — Playbook loader failure blocks destructive, non-destructive & `/confirm`
- **Issue IDs:** `P-06`, `P-12`, `NEW-05`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Verify `npm run test:phase5` Tests 11, 12 & 13 pass (loader failure blocks non-destructive, destructive, and shared `handleTextMessage` `/confirm <uuid>` routing).
- **Expected:** `execution === null`, `0` downstream handler calls, explicit safe failure reply.
- **Evidence:** Pass lines for Tests 11–13.

### `P5-07` — Durable execution persistence before side effects
- **Issue IDs:** `P-11`, `N-09`
- **Labels:** `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** Against a **disposable PostgreSQL DB**, run:
  ```bash
  PIOS_ALLOW_DB_TESTS=true PIOS_TEST_DATABASE_URL="<DISPOSABLE_URL>" PIOS_CONFIRM_TEST_DB_NAME="<disposable-db-name>" npm run test:phase5:db
  ```
- **Expected:** Passes round-trip read-back of `playbook_executions` (`input_summary`, `capabilities_invoked`, `delivery_status`) and restores exact row count on teardown.
- **Evidence:** Exit code and pre/post `playbook_executions` count.

### `P5-08` — Completion persistence failure marks `durablyRecorded: false`
- **Issue IDs:** `P-14`, `NEW-06`, `E-06`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase6-mutation-checks.ts` and inspect `finishCatchFaultInjectionPassed` plus `npm run test:phase5` Test 16.
- **Expected:** `finishCatchFaultInjectionPassed: true`; DB failure on finish never reports clean durability or false success.
- **Evidence:** Exact JSON line from mutation script.

### `P5-09` — Cross-phase playbook gate, parameter validation & live `/confirm`
- **Issue IDs:** `P-01`, `P-02`, `P-03`, `P-05`, `P-09`, `OPS-07`
- **Labels:** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
- **Action:** After running live `P1-06` (`/remind cancel` → `/confirm <UPPERCASE-UUID>`), inspect the latest row in `playbook_executions` (read-only SQL):
  ```sql
  SELECT playbook_id, status, delivery_status, capabilities_invoked, input_summary, created_at
  FROM playbook_executions
  ORDER BY created_at DESC LIMIT 5;
  ```
- **Expected:** Row shows `playbook_id: "reminder-management"`, populated `input_summary` with capability/approval check metadata, valid status, and zero leaked secrets.
- **Evidence:** Read-only row output.

---

## 9. Phase 6: Rebuild Independent Verification (High)

### `P6-01` — Check & install Node.js 24 + npm compatibility (former `ENV-01`–`ENV-03`)
- **Issue IDs:** `NEW-02`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[BLOCKED]`
- **Action:** Run `node -v` and `npm -v`. If not `v24.x.x`, switch via `nvm install 24 && nvm use 24` (or `fnm`/`volta`/installer — remember `.nvmrc` is absent in repo root). Confirm `npm -v` is `>= 10`.
- **Expected:** `node -v` prints `v24.x.x`; `npm -v` prints `>= 10.x.x`.
- **Evidence:** Exact `node -v`, `npm -v`, OS/shell.

### `P6-02` — Clean install, typecheck, lint & build on Node 24 (former `ENV-04`–`ENV-06`)
- **Issue IDs:** `NEW-01`, `NEW-02`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** On Node 24 run: `npm ci && npm run typecheck && npm run typecheck:scripts && npm run lint && npm run build`.
- **Expected:** Every step exits `0` with zero `EBADENGINE` or TypeScript errors; `dist/index.js` built cleanly.
- **Evidence:** Exit codes and timestamp.

### `P6-03` — Full offline regression sweep & DB guard refusal on Node 24 (former `ENV-07`–`ENV-08`)
- **Issue IDs:** `NEW-02`, `E-05`, `P1-D11`, `AUDIT-F-06`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** On Node 24 run all suites listed in Section 2.3 (`npm test` through `test-ai-infrastructure.ts`, plus `npm run test:phase7`), then run negative guard refusal `npx tsx scripts/test-brief-reuse-rules.ts` (without `PIOS_ALLOW_DB_TESTS`).
- **Expected:** All offline suites exit `0` with `0 outbound HTTP requests`; `test:phase6` reports **77** rows (`62 PASS`, `0 FAIL`, `15 DIAGNOSTIC_NOW_PASSING`); `test:phase7` reports `11` passed; `test-brief-reuse-rules.ts` exits **`1`** refusing DB access.
- **Evidence:** Exit codes and exact pass counts.

### `P6-04` — Mutation testing & remaining mutation-gap review
- **Issue IDs:** `E-02`, `E-05`, `AUDIT-F-01`, `AUDIT-F-NEW-01`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase6-mutation-checks.ts` and inspect whether any security-critical path lacks a mutant check (e.g., pending-clarification cross-chat isolation, Resend 401 non-retryable branch, Telegram token format check).
- **Expected:** `totalMutants: 11, killed: 11, survived: 0, finishCatchFaultInjectionPassed: true` and temp directory deleted cleanly. Note any extra mutants you want added later.
- **Evidence:** Exact JSON summary and list of any noted gaps.

### `P6-05` — Non-overwriting evaluation dry-runs & unmatched fallback metrics
- **Issue IDs:** `E-01`, `E-03`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run:
  ```bash
  npm run eval:language -- --dry-run
  npm run eval:ai-first:deterministic -- --dry-run
  ```
  Also run `npm run eval:language` without `--dry-run`/`--force`/`--out` and confirm it **refuses** to overwrite historical `eval/reports/*.json` (`exit 1`).
- **Expected:** Dry-runs report `invalidPredictions`, `generalConversationFallbackCount`, and `unmatchedFallbackCount` (`0` invalid, `0` outbound HTTP); bare run refuses overwrite (`exit 1`).
- **Evidence:** Metrics summary and exit codes.

### `P6-06` — Independent target-resolution audit across docs, reminders & watches
- **Issue IDs:** `E-04`, `P1-D13`, `P1-D07`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Review `test:phase6` rows `A-13` (Unicode hyphens `\u2010`/`\u2011`/`\u2212`), `D-08` (multi-reminder `P1-D07`), and `C-10` (multi-match document ordinal), then cross-check with live Telegram outcomes from `P1-07`, `P3-01`, `P4-05`.
- **Expected:** Zero cross-target ambiguity or corrupted-UUID bypasses across all 3 entity types.
- **Evidence:** Pass lines and live cross-check note.

### `P6-07` — External human / independent adversarial audit checklist
- **Issue IDs:** `E-02`, `AUDIT-F-01`, `AUDIT-F-NEW-01`, `AUDIT-F-02`, `E-06`
- **Labels:** `[MANUAL TEST]` `[OWNER APPROVAL REQUIRED]` `[VERIFICATION PENDING]`
- **Important distinction:** Automated suites run by the implementing agent are **same-agent verification**, NOT independent third-party assurance.
- **Action:** Have you (or an independent human reviewer not involved in authoring the fixes) inspect:
  1. `src/safety/destructive-confirmations.ts` (atomic single-use consume, lowercase normalization, snapshot match, TTL).
  2. `src/intelligence/playbooks/capabilities.ts` (`evaluatePlaybookExecutionGate()` execute-mode & pre-consume checks).
  3. `src/intelligence/interaction/intent-resolver.ts` (invent at least **5 brand-new** adversarial destructive phrasings not in `BYP-1`–`9` or `A-14` and test them on Telegram against synthetic records).
  4. `src/security/redact-error.ts` (confirm zero inline unredacted error loggers remain in active paths).
- **Expected:** Reviewer signs off OR logs newly found bypasses into the tracker.
- **Evidence:** Reviewer name/date, 5 new adversarial inputs tested, and verdict.

### `P6-08` — Cross-phase offline HTTP/WS trap, webhook gate & typo regression
- **Issue IDs:** `AUDIT-F-05`, `AUDIT-F-06`, `AUDIT-WH-01`, `P1-D10`
- **Labels:** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
- **Action:** Run `npx tsx scripts/test-phase6-audit-remediation.ts`.
- **Expected:** Exits `0`; confirms `oppotunitys` preserved (`AUDIT-F-05`), all 10 HTTP/WS/undici/http2/WebSocket traps block outbound calls (`AUDIT-F-06`), and `evaluateWebhookStartupConfig()` warns/disables insecure webhook (`AUDIT-WH-01`).
- **Evidence:** Exit code and summary output.

---

## 10. Phase 7: Security and Operational Reliability

### 10.1 Telegram Operational Acceptance (`P7-TG-01`–`P7-TG-07`)

*(Other Telegram acceptance items live cleanly in their owning phases to avoid duplication: `/ai` → `P2-14`, doc upload/delete → `P3-01`, clarification cancel/pivot → `P3-02`, story follow-up → `P3-03`, reminder create/update/delivery → `P4-01`/`P4-04`/`P4-08`, destructive confirm/invalid/expired/overlap/unauthorized → `P1-06`–`P1-10`.)*

- **`P7-TG-01` — Bot startup (`polling` or `webhook`)** *(former `TG-01`; `OPS-07`, `AUDIT-WH-01`)* `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
  - Start PIOS (`npm run dev` or `npm run start`; ensure only 1 poller!). Expect `Telegram polling started as @<bot>` (or clean webhook route), `GET /health` → `200` (`checks.telegram.status: "active"`), zero tokens in logs.
- **`P7-TG-02` — Owner auth & `/start`** *(former `TG-02`; `OPS-07`)* `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
  - Send `/start` from owner chat. Expect `Personal Intelligence OS is online.\nYour chat ID is <owner_chat_id>.`
- **`P7-TG-03` — HTTP `/health` vs. unsupported Telegram `/health`** *(former `TG-03`; `OPS-07`, `OPS-08`)* `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]`
  - Run `curl -i http://localhost:3000/health` (`200`, `ready: true`), then send `/health` in Telegram. Expect unsupported-command reply listing `/start, /ai, /brief [hours] (1-168), /watch, /remind, /docsearch and /docdelete` (no crash!).
- **`P7-TG-04` — Ordinary chat & token-rotation safety self-check** *(former `TG-05`; `OPS-07`, `I-02`, `AUDIT-F-NEW-01`)* `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
  - Send `"Hello, what can you help me with today?"` and `"How do I safely rotate my Telegram bot token?"`. Expect helpful replies (not unrelated runtime overview — `SEC-01`).
- **`P7-TG-05` — Topic watcher NL create, list & gated remove** *(former `TG-08`; `OPS-07`, `AUDIT-F-01`)* `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
  - Send `"Monitor quantum cryptography phase7 test"` (must create watcher, NOT return a news brief — `WATCH-01`), `/watch list`, `/watch remove <synthetic>` (must issue `/confirm <uuid>`), confirm synthetic only; verify real watch count returns to baseline (`6`).
- **`P7-TG-06` — Duplicate `update_id` deduplication (webhook + disposable DB)** *(former `TG-16`; `N-11`, `OPS-07`)* `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]`
  - Against a **disposable DB only**, run: `PIOS_ALLOW_DB_TESTS=true PIOS_TEST_DATABASE_URL="<DISPOSABLE_URL>" PIOS_ALLOW_LIVE_TESTS=true npx tsx scripts/test-telegram-webhook-locally.ts --live`. Expect `no secret: 401`, `correct secret: 200`, `same update again: 200`, `rows saved for this update: 1`, clean teardown.
- **`P7-TG-07` — Recovery after temporary failure & runtime log redaction audit** *(former `TG-19`, `TG-20`; `OPS-07`, `OPS-02`, `N-10`)* `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` `[VERIFICATION PENDING]`
  - Stop PIOS (`Ctrl+C`), send `"Recovery ping test"` in Telegram, restart PIOS, confirm `GET /health` → `200` and reply received (`NETWORK-01`). Trigger harmless `/remind done 00000000-0000-4000-8000-000000000000`, then scan logs by **count only** (`grep -Ec 'bot[0-9]{5,}:|AIza[0-9A-Za-z_-]{20,}|re_[A-Za-z0-9_]{12,}|postgres(ql)?://[^[:space:]]+:[^[:space:]]+@' <logfile>`) → must be **`0`**.

### 10.2 Telegram Token Rotation (`P7-ROT-01`–`P7-ROT-07`, `OPS-01`)

> **Warning:** Revoking immediately disconnects any bot using the old token. Never paste either token into files, chat, or logs.

- **`P7-ROT-01`** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[OWNER APPROVAL REQUIRED]` `[BLOCKED]` — In `@BotFather` → `/mybots` → select bot → **API Token** → **Revoke current token**. Record date/time only.
- **`P7-ROT-02`** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[OWNER APPROVAL REQUIRED]` — Update `TELEGRAM_BOT_TOKEN` in local `.env` and Render/host secrets (plus new `>= 16`-char `TELEGRAM_WEBHOOK_SECRET` if using webhook mode).
- **`P7-ROT-03`** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` — Clear clipboard and inspect shell history (`history`) to verify zero token copies remain.
- **`P7-ROT-04`** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[LIVE PROVIDER REQUIRED]` `[OWNER APPROVAL REQUIRED]` — Restart local and hosted PIOS; verify clean startup and `GET /health` → `200`.
- **`P7-ROT-05`** `[MANUAL TEST]` `[TELEGRAM REQUIRED]` `[LIVE PROVIDER REQUIRED]` — Send `/start` and check `GET /` shows `integrations.telegram: "configured"` with zero secrets.
- **`P7-ROT-06`** `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[OWNER APPROVAL REQUIRED]` — Verify old revoked token returns HTTP **`401`** interactively (never saved in script):
  ```bash
  read -s -p "Old token: " OLD_TOK && echo
  curl -s -o /dev/null -w "%{http_code}\n" "https://api.telegram.org/bot${OLD_TOK}/getMe"
  unset OLD_TOK
  ```
- **`P7-ROT-07`** `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[OWNER APPROVAL REQUIRED]` — Confirm recovery procedure: check `integrations.telegram === "invalid_config"` for whitespace/quotes, confirm `echo ${TELEGRAM_BOT_TOKEN:+set}` for shell overrides, stop duplicate pollers if `409`.

### 10.3 Resend Email Delivery (`P7-EM-01`–`P7-EM-08`, `OPS-05`)

- **`P7-EM-01`** *(former `EM-01`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Check `GET /` → `integrations.email === "configured"` with zero validation warnings (`re_` prefix, no `Bearer `, no whitespace, valid `RESEND_FROM` & `RESEND_TO`).
- **`P7-EM-02`** *(former `EM-02`)* `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[OWNER APPROVAL REQUIRED]` `[BLOCKED]` — In Resend Dashboard → **Domains**, confirm `RESEND_FROM` domain is **`Verified`** (or acknowledge `onboarding@resend.dev` sandbox restriction).
- **`P7-EM-03`** *(former `EM-03`)* `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[OWNER APPROVAL REQUIRED]` `[BLOCKED]` — In Resend Dashboard → **API Keys**, confirm active sending key matches `.env`/Render (diagnoses prior HTTP `401`). Record key name/date only.
- **`P7-EM-04`** *(former `EM-04`)* `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[SENDS REAL EMAIL]` `[OWNER APPROVAL REQUIRED]` `[BLOCKED]` — Send 1 real test email to your own `RESEND_TO`:
  ```bash
  npx tsx -e '
  import { sendTrackedEmail } from "./src/email/email-service.js";
  const res = await sendTrackedEmail({ category: "test", subject: "PIOS Manual Email Verification", text: "Synthetic live Resend delivery check.", idempotencyKey: `p7-manual-test-${Date.now()}`, bypassPreferences: true });
  console.log(res);
  process.exit(res.status === "accepted" || res.status === "delivered" ? 0 : 1);
  '
  ```
  Expect HTTP `200`, `status: "accepted" | "delivered"`, `providerMessageId`, and inbox arrival.
- **`P7-EM-05`** *(former `EM-05`–`EM-07`; `OPS-05`, `N-10`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Run `npm run test:email && npm run test:phase7`. Expect HTTP `401`/`403`/`422` non-retryable → terminal `"failed"` (no infinite retry loop), `15_000ms` timeout retryable, `429`/`5xx` retried up to default 3 attempts.
- **`P7-EM-06`** *(former `EM-08`)* `[MANUAL TEST]` `[LIVE PROVIDER REQUIRED]` `[SENDS REAL EMAIL]` `[OWNER APPROVAL REQUIRED]` `[BLOCKED]` — Run `P7-EM-04` snippet twice with fixed `idempotencyKey: "p7-manual-dedup-001"`. Expect second call `deduplicated: true` and exactly **1** email received.
- **`P7-EM-07`** *(former `EM-09`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]` — Read-only SQL: `SELECT category, status, http_status, provider_message_id, idempotency_key, created_at FROM email_deliveries ORDER BY created_at DESC LIMIT 10;`. Confirm accurate statuses and no duplicates.
- **`P7-EM-08`** *(former `EM-10`; `OPS-05`, `OPS-02`, `AUDIT-F-02`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Confirm zero `re_...` or `Bearer ` strings appear in `email_deliveries.error`, `scheduled_deliveries.last_error`, or server logs.

### 10.4 Database Migration Reconciliation (`P7-DB-01`–`P7-DB-05`, `OPS-03` & `OPS-04`)

> **CRITICAL:** Live `neondb` holds **13** rows in `drizzle.__drizzle_migrations` (`0000`–`0008`, orphaned `0009_high_hellion.sql` [`1ec49f79dd7e`, `created_at=1798272435551`, `conversation_contexts=0` rows], `0009_conversational_context_and_playbooks` [`d8e9a43cfc72`, `1798273568000`], `0010` [`55a0bc06dcd8`, `1798300000000`], `0011` [`9337cd1a5fd5`, `1798350000000`]). Local `drizzle/` has **20** `.sql` files and `_journal.json` has **19** entries (`0..18`). Tables for `0012`–`0018` **already exist** in `neondb` with **0** journal rows:
> `0012_email_intelligence.sql` (`1798400000000`, `065140625f28`), `0013_layer11_reminders_retention.sql` (`1798450000000`, `866f377eb712`), `0014_acquisition_expansion.sql` (`1798500000000`, `1ef477e02532`), `0015_execution_trace_correlation.sql` (`1798550000000`, `7fac3b262ef7`), `0016_destructive_confirmations.sql` (`1798600000000`, `de4bbdb40cc3`), `0017_ai_usage_ledger.sql` (`1798650000000`, `82d1923a8961`), `0018_pending_clarifications.sql` (`1798700000000`, `ab73c2f4b249`).  
> **Do NOT run bare `drizzle-kit migrate` before reconciling `0012`–`0018`!**

- **`P7-DB-01`** *(former `DB-01`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[VERIFICATION PENDING]` — Read-only SQL: verify `SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id;` returns `13` rows, `SELECT COUNT(*)::int FROM conversation_contexts;` returns `0`, and `0012`–`0018` tables exist.
- **`P7-DB-02`** *(former `DB-02`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[OWNER APPROVAL REQUIRED]` — Complete `P7-BAK-01` and `P7-BAK-02` before touching any migration row.
- **`P7-DB-03`** *(former `DB-03`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[OWNER APPROVAL REQUIRED]` `[BLOCKED]` — **Rehearse on disposable Neon branch first!** Inside `BEGIN; ... COMMIT;`, insert **only missing journal rows (`0012`–`0018`)** using exact full SHA-256 hashes + `_journal.json` `when` timestamps (preserve rows `1..13` verbatim; never falsify timestamps or re-run DDL). Expect **`20`** rows. Keep `OPS-04` cleanup (empty `conversation_contexts`, historical `chat_id = 4242` / mock `ai_request_usage`) strictly separate!
- **`P7-DB-04`** *(former `DB-04`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[OWNER APPROVAL REQUIRED]` `[BLOCKED]` — Run `npm run db:migrate` against the rehearsed disposable branch, then approved `neondb`. Expect a clean **no-op** (exit `0`, `20` rows).
- **`P7-DB-05`** *(former `DB-05`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` — Verify rollback plan before `P7-DB-03`: `ROLLBACK;` (in-tx), delete only `id > 13` (if committed incorrectly), or revert `DATABASE_URL` to the `P7-BAK-01` Neon branch.

### 10.5 Neon Backup, Restore & Document Policy (`P7-BAK-01`–`P7-BAK-05`, `OPS-08`)

- **`P7-BAK-01`** *(former `BAK-01`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[OWNER APPROVAL REQUIRED]` — Create named Neon branch snapshot `pre-ops03-reconcile-YYYYMMDD` from main branch. Confirm `Ready`.
- **`P7-BAK-02`** *(former `BAK-02`, `BAK-03`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[LOCAL ENVIRONMENT]` — Export `pg_dump --format=custom --no-owner` to `backups/pios-YYYYMMDD.dump` (never printing `$DATABASE_URL`), record SHA-256 & byte size, and move archive to **encrypted off-repo storage**.
- **`P7-BAK-03`** *(former `BAK-04`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[DATABASE ADMIN REQUIRED]` — Run `pg_restore --list <path-to-dump> | head -n 40`; confirm exit `0` and core tables present.
- **`P7-BAK-04`** *(former `BAK-05`, `BAK-06`)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[OWNER APPROVAL REQUIRED]` — Restore into an **empty disposable DB/branch** (`pg_restore --no-owner --clean --if-exists --dbname "<DISPOSABLE_URL>" <dump>`), confirm baseline row counts match Section 2.1, and run `test:confirmations:db` (**9/9**) + `test:phase4:db` (**6/6**) against that disposable URL.
- **`P7-BAK-05`** *(former `BAK-07` + `OPS-08` policy)* `[MANUAL TEST]` `[DATABASE ADMIN REQUIRED]` `[OWNER APPROVAL REQUIRED]` — Record measured RTO duration, delete the temporary disposable restore branch (keep `P7-BAK-01` until `OPS-03` finishes!), and confirm `DOCUMENTS_ENABLED=false` stays set until encryption/OCR/AV policy is signed off.

### 10.6 Health, Startup/Shutdown & Error Redaction (`P7-HLT-01`–`P7-HLT-07`)

- **`P7-HLT-01`** *(former `HLT-01`, `HLT-02`; `OPS-08`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Run `curl -i` on `GET /health`, `GET /`, and `GET /health/db`. Expect HTTP `200`, `ready: true`, `degradedReasons: []`, `unhandledErrorCount: 0`, zero secrets.
- **`P7-HLT-02`** *(former `HLT-03`; `OPS-08`, `N-10`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Temporary shell: `PORT=3099 DATABASE_URL="postgres://invalid:invalid@127.0.0.1:1/none" TELEGRAM_BOT_TOKEN="" npm run start`. Expect server stays up, `/health` → **`503`** (`unavailable`), `/health/db` → **`503`** `{"status":"error","message":"Database health check failed"}` (no password/host leak).
- **`P7-HLT-03`** *(former `HLT-04`; `OPS-01`, `OPS-08`, `N-10`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Temporary shell: `PORT=3098 DATABASE_URL="" TELEGRAM_BOT_TOKEN="not-a-valid-token" npm run start`. Expect warning log, `GET /` `integrations.telegram: "invalid_config"`, `/health` → **`503`**, zero echoed value.
- **`P7-HLT-04`** *(former `HLT-05`; `OPS-04`, `OPS-08`, `N-10`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Run `npm run test:phase7` confirming `onCycleError` flips `/health` to `503` and `onCycleSuccess` restores `200`.
- **`P7-HLT-05`** *(former `HLT-06`; `OPS-08`, `N-10`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Start on `PORT=3097` (`DATABASE_URL="" TELEGRAM_BOT_TOKEN=""`), send `SIGINT`/`SIGTERM`, expect clean isolated `onClose` shutdown in `< 10s` with exit code **`0`**.
- **`P7-HLT-06`** *(former `HLT-07`; `OPS-05`, `OPS-08`, `AUDIT-WH-01`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Verify `TELEGRAM_MODE=webhook` without secret disables route (`/health` → `503` + warning), and partial Resend vars (`RESEND_API_KEY="re_dummy_only"` alone) fail fast with exit `1` without printing the key.
- **`P7-HLT-07`** *(former `HLT-08`, `HLT-09`; `OPS-02`, `OPS-08`, `N-10`, `AUDIT-F-02`)* `[MANUAL TEST]` `[LOCAL ENVIRONMENT]` `[VERIFICATION PENDING]` — Confirm `test:phase7` checks `unhandledRejection` degradation (`503`), and audit all captured responses from `P7-HLT-01`–`06` for zero stack traces, SQL strings, `postgres://`, `bot<token>`, `AIza`, `sk-`, or `re_` leaks.

---

## 11. Manual Test Execution Tracker

Update directly as you execute tests. **Allowed statuses:** `NOT STARTED`, `IN PROGRESS`, `PASS`, `FAIL`, `BLOCKED`, `NOT APPLICABLE`.

| Test ID | Issue ID | Phase | Feature | Status | Date Tested | Environment | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|
| `P1-01` | `I-01, I-02, N-01, P1-D01, NEW-03` | 1 | NFKD accented negation bypasses (`BYP-1`, `BYP-2`) | NOT STARTED | | | | |
| `P1-02` | `I-01, P1-D02, NEW-03` | 1 | Trailing standalone negation vs. scoped exclusion (`BYP-3`) | NOT STARTED | | | | |
| `P1-03` | `I-01, I-02, P1-D03, P1-D04` | 1 | Modal/adverb/pronoun & reported-speech negation (`BYP-4`–`7`) | NOT STARTED | | | | |
| `P1-04` | `I-02, P1-D05, P1-D06, P1-D08` | 1 | Hypothetical, mixed explanatory & `U1`–`U6` gaps (`BYP-8`–`9`) | NOT STARTED | | | | |
| `P1-05` | `AUDIT-F-NEW-01, I-02, N-01` | 1 | Hedged, torn, permission & reported-past phrasings + controls | NOT STARTED | | | | |
| `P1-06` | `P-09, P1-D14, AUDIT-F-01, OPS-07` | 1 | Confirmation issuance & uppercase `/confirm <UUID>` lifecycle | NOT STARTED | | | | |
| `P1-07` | `N-05, P1-D13, OPS-07` | 1 | Malformed, nonexistent & obfuscated document UUIDs | NOT STARTED | | | | |
| `P1-08` | `N-07, P-09, OPS-07` | 1 | Expired confirmation token (5-minute TTL) | NOT STARTED | | | | |
| `P1-09` | `N-06, N-07, N-11, OPS-07` | 1 | Replay prevention & overlapping two-target confirmations | NOT STARTED | | | | |
| `P1-10` | `N-07, N-11, OPS-07` | 1 | Owner/chat binding & unauthorized chat rejection | NOT STARTED | | | | |
| `P1-11` | `P-03, N-04, AUDIT-F-01` | 1 | Changed target snapshot aborts destructive execution | NOT STARTED | | | | |
| `P1-12` | `P-09, AUDIT-F-01, OPS-07` | 1 | Cancel/complete race & slash destructive prep gate | NOT STARTED | | | | |
| `P1-13` | `P-11, N-09, E-06` | 1 | DB failure before destructive side effect (fail-closed) | NOT STARTED | | | | |
| `P1-14` | `N-12` | 1 | Cross-restart / cross-process confirmation durability | NOT STARTED | | | | |
| `P2-01` | `OPS-06, P1-D12` | 2 | Gemini 4-slot config & ignored generic key | NOT STARTED | | | | |
| `P2-02` | `OPS-06` | 2 | OpenRouter free-only, paid rejection & Playground auth | NOT STARTED | | | | |
| `P2-03` | `P1-D12, OPS-06` | 2 | Live Gemini model catalogue metadata probe | NOT STARTED | | | | |
| `P2-04` | `P1-D12, OPS-06` | 2 | Live single Gemini generation probe (quota) | NOT STARTED | | | | |
| `P2-05` | `OPS-06, I-05, I-06` | 2 | Live multi-slot Gemini & AI infra eval (quota) | NOT STARTED | | | | |
| `P2-06` | `OPS-06` | 2 | Live OpenRouter `:free` routing probe (quota) | NOT STARTED | | | | |
| `P2-07` | `OPS-06, OPS-02, AUDIT-F-02` | 2 | Sensitive payload privacy routing & error redaction | NOT STARTED | | | | |
| `P2-08` | `I-05` | 2 | Low-confidence (`<0.75`) AI destructive gate | NOT STARTED | | | | |
| `P2-09` | `I-06` | 2 | Conflicting AI vs. deterministic arbitration | NOT STARTED | | | | |
| `P2-10` | `I-11, I-12, I-13` | 2 | Malformed, oversized (`>4000`) & schema-invalid AI output | NOT STARTED | | | | |
| `P2-11` | `OPS-06, I-13, I-10` | 2 | Provider failure, invalid-key quarantine & fallback | NOT STARTED | | | | |
| `P2-12` | `OPS-06` | 2 | Timeout behaviour (10s clamp) & `429` pool cooldowns | NOT STARTED | | | | |
| `P2-13` | `I-07, I-10` | 2 | Document ref preservation & duplicate AI call avoidance | NOT STARTED | | | | |
| `P2-14` | `OPS-06` | 2 | Model-selection reporting via Telegram `/ai` (12 sections) | NOT STARTED | | | | |
| `P2-15` | `OPS-06, OPS-04` | 2 | Usage & spending ledger DB persistence check | NOT STARTED | | | | |
| `P2-16` | `I-09, P-02` | 2 | Time-window & style parameter preservation (`NOT STARTED` code) | NOT STARTED | | | | Blocked on `I-09` code |
| `P3-01` | `C-01, OPS-07, OPS-08` | 3 | Document upload/search/follow-up/delete (synthetic only) | NOT STARTED | | | | |
| `P3-02` | `C-02, C-07, OPS-07` | 3 | Pending clarification compound cancel & fresh brief pivot | NOT STARTED | | | | |
| `P3-03` | `C-06, OPS-07` | 3 | Numbered story follow-up & original link (`STORY-02`) | NOT STARTED | | | | |
| `P3-04` | `C-03, C-04` | 3 | Pending clarification persistence, restart & 10m TTL expiry | NOT STARTED | | | | |
| `P3-05` | `C-05, OPS-07` | 3 | Owner/chat isolation of pending clarifications | NOT STARTED | | | | |
| `P3-06` | `C-03, C-07` | 3 | Superseding an active pending clarification | NOT STARTED | | | | |
| `P3-07` | `C-06, C-07` | 3 | Reply-to-message precedence over newer lists | NOT STARTED | | | | |
| `P3-08` | `C-07, C-01, C-02` | 3 | Conflicting recent context & long conversation history | NOT STARTED | | | | |
| `P4-01` | `I-08, OPS-07` | 4 | Create reminder with `OWNER_TIME_ZONE` (`Africa/Lagos`) | NOT STARTED | | | | |
| `P4-02` | `NEW-04, I-08` | 4 | DST boundary scheduling (`America/New_York`) | NOT STARTED | | | | |
| `P4-03` | `NEW-04, N-04` | 4 | Recurring reminder advancement & state consistency | NOT STARTED | | | | |
| `P4-04` | `N-03, N-04, OPS-07` | 4 | Reschedule, rename, pause & resume synthetic reminder | NOT STARTED | | | | |
| `P4-05` | `P1-D07, N-03, NEW-04` | 4 | Multi-target cancellation refusal & single confirmation | NOT STARTED | | | | |
| `P4-06` | `NEW-04, N-04` | 4 | Duplicate worker, concurrent claims & lease recovery (DB) | NOT STARTED | | | | |
| `P4-07` | `NEW-04, OPS-05` | 4 | Partial `both` failure, 5-retry cap & cancel during delivery | NOT STARTED | | | | |
| `P4-08` | `OPS-07, NEW-04, I-08` | 4 | Actual live Telegram reminder delivery end-to-end | NOT STARTED | | | | |
| `P5-01` | `L-01, L-02, L-03, L-04, P-04, P-07, P-10, P-13` | 5 | Registry validation & all 12 playbooks load/match | NOT STARTED | | | | |
| `P5-02` | `P-06, P-12, NEW-05` | 5 | Malformed frontmatter & mismatch fail closed | NOT STARTED | | | | |
| `P5-03` | `P-05, P-01, P-07` | 5 | Inactive/planned playbooks & unsupported intents blocked | NOT STARTED | | | | |
| `P5-04` | `P-08, P-09, P-10, AUDIT-F-01` | 5 | Missing capability & missing approval metadata blocked | NOT STARTED | | | | |
| `P5-05` | `L-02, P-01, P-13` | 5 | Ambiguous playbook selection tie-breaker fail-closed | NOT STARTED | | | | |
| `P5-06` | `P-06, P-12, NEW-05` | 5 | Loader failure blocks non-destructive, destructive & `/confirm` | NOT STARTED | | | | |
| `P5-07` | `P-11, N-09` | 5 | Durable execution persistence before side effects (DB) | NOT STARTED | | | | |
| `P5-08` | `P-14, NEW-06, E-06` | 5 | Completion persistence failure (`durablyRecorded: false`) | NOT STARTED | | | | |
| `P5-09` | `P-01..P-03, P-05, P-09, OPS-07` | 5 | Cross-phase playbook gate & live `/confirm` trace read-back | NOT STARTED | | | | |
| `P6-01` | `NEW-02` | 6 | Check/install Node.js 24 & npm compatibility | NOT STARTED | | | | Blocked on Node 24 |
| `P6-02` | `NEW-01, NEW-02` | 6 | Clean `npm ci`, typecheck, lint & build on Node 24 | NOT STARTED | | | | |
| `P6-03` | `NEW-02, E-05, P1-D11, AUDIT-F-06` | 6 | Full offline regression sweep & guard refusal on Node 24 | NOT STARTED | | | | |
| `P6-04` | `E-02, E-05, AUDIT-F-01, AUDIT-F-NEW-01` | 6 | Mutation testing (`11/11 KILLED`) & gap review | NOT STARTED | | | | |
| `P6-05` | `E-01, E-03` | 6 | Non-overwriting eval dry-runs & fallback metrics | NOT STARTED | | | | |
| `P6-06` | `E-04, P1-D13, P1-D07` | 6 | Independent target-resolution audit across 3 entity types | NOT STARTED | | | | |
| `P6-07` | `E-02, AUDIT-F-01, AUDIT-F-NEW-01, AUDIT-F-02, E-06` | 6 | External human / third-party independent adversarial audit | NOT STARTED | | | | |
| `P6-08` | `AUDIT-F-05, AUDIT-F-06, AUDIT-WH-01, P1-D10` | 6 | Cross-phase HTTP/WS trap, webhook gate & typo regression | NOT STARTED | | | | |
| `P7-TG-01` | `OPS-07, AUDIT-WH-01` | 7 | Bot startup (`polling` or `webhook`) | NOT STARTED | | | | |
| `P7-TG-02` | `OPS-07` | 7 | Owner auth & `/start` | NOT STARTED | | | | |
| `P7-TG-03` | `OPS-07, OPS-08` | 7 | HTTP `GET /health` vs. Telegram `/health` rejection | NOT STARTED | | | | |
| `P7-TG-04` | `OPS-07, I-02, AUDIT-F-NEW-01` | 7 | Ordinary chat & token-rotation safety (`SEC-01`) | NOT STARTED | | | | |
| `P7-TG-05` | `OPS-07, AUDIT-F-01` | 7 | Topic watcher NL create, list & gated remove (`WATCH-01`) | NOT STARTED | | | | |
| `P7-TG-06` | `N-11, OPS-07` | 7 | Duplicate `update_id` dedup (webhook + disposable DB) | NOT STARTED | | | | |
| `P7-TG-07` | `OPS-07, OPS-02, N-10` | 7 | Recovery after temp failure & runtime log redaction audit | NOT STARTED | | | | |
| `P7-ROT-01` | `OPS-01` | 7 | Revoke & mint new token in BotFather | NOT STARTED | | | | Owner deferred |
| `P7-ROT-02` | `OPS-01` | 7 | Update `TELEGRAM_BOT_TOKEN` & webhook secret | NOT STARTED | | | | |
| `P7-ROT-03` | `OPS-01` | 7 | Clear clipboard & shell history exposure | NOT STARTED | | | | |
| `P7-ROT-04` | `OPS-01` | 7 | Restart local/hosted PIOS with new token | NOT STARTED | | | | |
| `P7-ROT-05` | `OPS-01` | 7 | Verify new token works (`/start` + `GET /`) | NOT STARTED | | | | |
| `P7-ROT-06` | `OPS-01` | 7 | Verify old token returns HTTP `401` | NOT STARTED | | | | |
| `P7-ROT-07` | `OPS-01` | 7 | Confirm rotation recovery procedure | NOT STARTED | | | | |
| `P7-EM-01` | `OPS-05` | 7 | Resend configuration & formatting preflight | NOT STARTED | | | | |
| `P7-EM-02` | `OPS-05` | 7 | Sender-domain verification in Resend Dashboard | NOT STARTED | | | | |
| `P7-EM-03` | `OPS-05` | 7 | Resend API key auth check (diagnose prior HTTP `401`) | NOT STARTED | | | | |
| `P7-EM-04` | `OPS-05` | 7 | Send live test email to own `RESEND_TO` inbox | NOT STARTED | | | | |
| `P7-EM-05` | `OPS-05, N-10` | 7 | Offline 401 non-retryable, 15s timeout & retryable failures | NOT STARTED | | | | |
| `P7-EM-06` | `OPS-05` | 7 | Duplicate delivery prevention (`idempotencyKey`) | NOT STARTED | | | | |
| `P7-EM-07` | `OPS-05` | 7 | Delivery status verification in `email_deliveries` | NOT STARTED | | | | |
| `P7-EM-08` | `OPS-05, OPS-02, AUDIT-F-02` | 7 | Email error redaction check | NOT STARTED | | | | |
| `P7-DB-01` | `OPS-03, OPS-04` | 7 | Read-only migration & schema parity inspection | NOT STARTED | | | | |
| `P7-DB-02` | `OPS-03` | 7 | Mandatory backup & Neon snapshot prerequisite | NOT STARTED | | | | |
| `P7-DB-03` | `OPS-03, OPS-04` | 7 | Approved journal insert (`0012`–`0018`, `13`→`20` rows) | NOT STARTED | | | | Requires approval |
| `P7-DB-04` | `OPS-03` | 7 | Post-reconciliation `npm run db:migrate` no-op | NOT STARTED | | | | Requires approval |
| `P7-DB-05` | `OPS-03` | 7 | Migration rollback procedure review | NOT STARTED | | | | |
| `P7-BAK-01` | `OPS-08` | 7 | Create named Neon branch snapshot | NOT STARTED | | | | |
| `P7-BAK-02` | `OPS-08` | 7 | `pg_dump` custom backup & encrypted off-repo storage | NOT STARTED | | | | |
| `P7-BAK-03` | `OPS-08` | 7 | Verify archive integrity (`pg_restore --list`) | NOT STARTED | | | | |
| `P7-BAK-04` | `OPS-08` | 7 | Restore into disposable DB & run DB suites | NOT STARTED | | | | |
| `P7-BAK-05` | `OPS-08` | 7 | Record RTO, cleanup branch & doc policy sign-off | NOT STARTED | | | | |
| `P7-HLT-01` | `OPS-08` | 7 | Healthy baseline `GET /health`, `GET /`, `/health/db` | NOT STARTED | | | | |
| `P7-HLT-02` | `OPS-08, N-10` | 7 | DB unavailable simulation (`503` sanitized) | NOT STARTED | | | | |
| `P7-HLT-03` | `OPS-01, OPS-08, N-10` | 7 | Telegram unavailable / invalid token (`503`) | NOT STARTED | | | | |
| `P7-HLT-04` | `OPS-04, OPS-08, N-10` | 7 | Scheduler failure callback health transition | NOT STARTED | | | | |
| `P7-HLT-05` | `OPS-08, N-10` | 7 | Graceful shutdown (`SIGINT`/`SIGTERM`, `<10s`) | NOT STARTED | | | | |
| `P7-HLT-06` | `OPS-05, OPS-08, AUDIT-WH-01` | 7 | Startup config fail-closed (webhook + partial Resend) | NOT STARTED | | | | |
| `P7-HLT-07` | `OPS-02, OPS-08, N-10, AUDIT-F-02` | 7 | Background task failure & sanitized public errors audit | NOT STARTED | | | | |

### Failure / Observation Log Template

```text
Test ID / Issue ID:
Date / Time (with timezone):
Environment (Local Node v__ / Render / Disposable DB):
Observed result:
What failed (if anything):
Sanitized error(s) — NO keys, tokens, or DB URLs:
Screenshot / log reference:
Repeat needed? (Yes / No — reason):
```

---

## 12. Owner Actions and Blocked Tests

Grouped by the exact prerequisite blocking execution:

1. **Credentials & Account Actions:**
   - Rotate exposed Telegram bot token via `@BotFather` & update secret stores (`OPS-01`: `P7-ROT-01`–`07`).
   - Supply active `re_...` Resend API key & verify `RESEND_FROM` domain (`OPS-05`: `P7-EM-02`–`04`, `P7-EM-06`).
2. **Real Telegram App (Owner + Second Non-Owner Account):**
   - `OPS-07` live acceptance: `P1-01`–`12`, `P1-14`, `P2-14`, `P3-01`–`08`, `P4-01`, `P4-03`–`05`, `P4-08`, `P5-09`, `P7-TG-01`–`07`.
3. **Live AI Provider Quota & Email Delivery:**
   - Live Gemini/OpenRouter (`OPS-06`, `P1-D12`): `P2-03`–`06`, `P2-12` (live `429` observation), `P2-15`.
   - Live Resend sending (`OPS-05`): `P7-EM-04`, `P7-EM-06`.
4. **Database Admin Access (Neon Console & `pg_dump`/`pg_restore`):**
   - Read-only inspections: `P2-15`, `P5-09`, `P7-EM-07`, `P7-DB-01`.
   - Disposable DB suites: `P4-06`, `P5-07`, `P7-TG-06`, `P7-BAK-04`.
   - Branch snapshots & archives: `P7-BAK-01`–`05`, `P7-DB-02`, `P7-DB-05`.
5. **Explicit Owner Approval Before Mutations:**
   - `drizzle.__drizzle_migrations` insert for `0012`–`0018` (`OPS-03`: `P7-DB-03`–`04`).
   - Separate optional SQL cleanup of empty `conversation_contexts` / legacy mock rows (`OPS-04`).
   - Restoring backup only to disposable branch (`P7-BAK-04`), never live `neondb`.
6. **Security, Architecture & Code Decisions:**
   - Document encryption at rest, OCR, and AV scanning policy before setting `DOCUMENTS_ENABLED=true` (`OPS-08`).
   - Markdown playbook body contract decision (`N-08`, `NEW-07`).
   - Implement `I-09` (time-window & style parameter preservation in `interpretationToResolvedIntent`) before `P2-16` can pass.
   - Engage external human auditor for `E-02` (`P6-07`).
7. **Local Runtime Installation:**
   - Install **Node.js 24** (`NEW-02`: `P6-01`–`03`; note `.nvmrc` is absent from repo root).

---

## 13. Issues Without a Standalone Safe Manual Test

These issues cannot be safely or meaningfully verified with a single standalone owner manual test today:

| Issue ID | Tracker Status | Why No Standalone Safe Manual Test Exists | Recommended Path |
|---|---|---|---|
| `OPS-04` | `DEFERRED` | Read-only check confirmed `conversation_contexts=0` rows, but cleaning historical `chat_id = 4242` / mock `ai_request_usage` rows safely requires inspecting exact candidate rows and running a backed-up, owner-approved, reversible `SELECT` → `DELETE` script — not a generic manual test step. | Keep separate from `OPS-03`; take `P7-BAK-01`–`02` backup first, then review targeted SQL explicitly. |
| `OPS-08` *(doc policy subset)* | `PARTIALLY RESOLVED` | Backup/restore (`P7-BAK-01`–`05`) and `/health` (`P7-HLT-01`–`07`) are testable, but **document encryption at rest, OCR, and malware scanning** are not implemented yet — they are an architecture/policy decision. | Keep `DOCUMENTS_ENABLED=false` until designed, approved, and implemented. |
| `P1-D10` | `PARTIALLY RESOLVED` | `scripts/offline-test-env.ts` intentionally leaves `node:net`, `node:tls`, `node:dns`, and subprocesses unblocked so `pg` DB tests and temp-copy mutation checks can run. That is an explicit offline-test boundary, not a live runtime feature. | Verified via `P6-08` (`AUDIT-F-06`: 10 HTTP/WS traps pass). |
| `I-09` | `NOT STARTED` | Time-window & style parameter preservation in `interpretationToResolvedIntent` has **no implementation yet**, so manual testing now would only confirm the known missing feature. | Implement `I-09` first (and close `P-02`), then execute `P2-16`. |
| `N-08`, `NEW-07` | `PARTIALLY RESOLVED` | Frontmatter parity & `RUNTIME_CAPABILITY_MANIFEST` are already enforced (`P5-01`, `P5-04`), while natural-language Markdown playbook bodies remain human guidance rather than an executable DSL. Deciding whether to adopt a structured step DSL is a governance/architecture choice, not a manual test. | Owner records decision: prose guidance under strict frontmatter contract vs. future DSL. |
| `E-02` *(external independence)* | `IMPLEMENTED, NOT VERIFIED` | Automated suites (`P6-03`, `P6-04`) can be re-run locally, but proving **independent** assurance requires a separate human / third-party reviewer who did not author the fixes. | Run `P6-07` with an external reviewer and 5 new adversarial phrasings. |
| `P1-D11`, `P1-D14`, `N-11` *(already `VERIFIED`)* | `VERIFIED` | Already confirmed via code guards and PostgreSQL suites (`0` unguarded scripts, lowercase PG normalization, concurrency/dedup E2E). | Optional spot-checks inside `P6-03`, `P1-06`, `P1-09`–`10`, `P7-TG-06`. |
