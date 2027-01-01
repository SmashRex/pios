# PIOS Engineering Handover

## Document Intelligence Phase K0 Finalization: Manual Verification Handover — 2027-01-01

- **Status:** **`K0 ENGINEERING COMPLETE OFFLINE; FORMAL K0 CLOSURE & K1 DDL BLOCKED PENDING OWNER MANUAL VERIFICATION / DECISIONS`** (`0` runtime `src/` changes, `0` DB writes/migrations, `.env` untouched, **K1 NOT started**, `NO_GIT` workspace).
- **New Handover Artifacts Created:**
  - `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md` — Complete owner verification manual organized into **Categories A–D** (Automated Completed, Manual Verification Required, Genuine Technical Issues, Owner Decisions `DEC-K0-01`–`DEC-K0-05`) and **Test Groups 1–6** (`20` formatted procedures: `MAN-DB-01`–`03`, `MAN-OAUTH-01`–`04`, `MAN-DRV-01`–`04`, `MAN-TMP-01`–`02`, `MAN-AI-01`–`03`, `MAN-TG-01`–`04`), plus Appendix A Drizzle SHA-256 checksums.
  - `PIOS_K0_MANUAL_VERIFICATION_TRACKER.md` — Central owner status register covering all `20` manual tests (`8` `READY FOR MANUAL TEST`, `12` `BLOCKED` on future K1/K4/K6 code; `0` marked `PASS` without live evidence).
- **Clean Separation of Blockers vs Unimplemented K1–K6 Scope:**
  - **Already completed & automated-verified (`PASS`):** K0 constants/contracts (`CAP-001`–`CAP-090`), `DisabledR2BlobStore` / `R2_STATUS`, `20 MB`/`50 MB`/`5 files`/`200 MB` limits, UTF-16/HTML `splitTelegramMessage` + `replyAndStore`, `G-02` privacy gating + secret redaction, `AI_ALLOW_PAID_MODELS=false`, Phase 3/5/6/Safety tests, `npm run build`, and `npm run lint`.
  - **Immediately actionable by owner (`READY FOR MANUAL TEST`):** `MAN-DB-01`–`03` (read-only Neon SQL inspection), `MAN-OAUTH-01` (Google Cloud Console Drive API + Audience + `drive.file` check), `MAN-AI-01`–`02` (live free Gemini/OpenRouter + `G-02`/DB retrieval check), and `MAN-TG-01`–`02` (live `<=20 MB` / `>4096` char Telegram delivery).
  - **Genuine technical blockers:** `OPS-03` (Drizzle `0000`–`0018` vs orphan `0009_high_hellion.sql`, `0009_snapshot.json` mismatch, missing `0010`–`0018` snapshots, out-of-band `0012`–`0018` SQL), `OPS-04`, `NEW-02` (`v22.24.0` vs `24.x`), plus unimplemented K1–K6 modules (`/tmp` scratch code, Google Drive client, `tsvector`/`pg_trgm`/`pgvector`, `sendDocument`).
- **Conditional K1 Continuation Gate:** Do **not** begin K1 DDL until **`MAN-DB-01`–`03`** output is returned and **`DEC-K0-01` (`OPS-03` reconciliation)** is resolved. Once `MAN-DB-01`–`03` and `DEC-K0-01`–`DEC-K0-03` are settled, K1 can start conditionally without blocking on K4 `pgvector` (`MAN-AI-03`) or K6 `sendDocument` (`MAN-TG-04`).

## Document Intelligence Phase K0 Closure Investigation (Pre-K1 Gate Audit) — 2026-12-31

- **Status:** **`BLOCKED BY OWNER/ENVIRONMENT`** (`NO_CODE_CHANGES` — investigation & documentation update only; **K1 NOT started**; **zero DB writes/migrations**; **zero `.env` modifications**; **NO_GIT** workspace).
- **Live Neon DB Reconciliation (`OPS-03` / `OPS-04`):** **`BLOCKED` in this environment** — `.env` is absent and `DATABASE_URL` / `PIOS_TEST_DATABASE_URL` are `UNSET`, although `pg` (`pg.Client`) is installed. Zero live queries executed. Historical records (`HANDOVER.md:152,168`, `PIOS_REMEDIATION_ISSUE_TRACKER.md:61,194,304,339`) remain **unverified live (`Unresolved`)** pending owner-run read-only Neon SQL inspection:
  - Repository inventory verified cleanly: `src/db/schema.ts` defines **`24` tables**, `drizzle/meta/_journal.json` lists **`19` entries (`0000`–`0018`, with `idx: 9` = `0009_conversational_context_and_playbooks`)**, `drizzle/*.sql` contains **`20` files** (`19` journaled + obsolete/duplicate `0009_high_hellion.sql` `CREATE TABLE "conversation_contexts"` with zero `src/` refs), and `drizzle/meta/` contains **only `0000`–`0009_snapshot.json`** (`0009_snapshot.json` matches `0009_high_hellion.sql`; `0010`–`0018` lack snapshots).
  - Exact SHA-256 checksums recorded in `PIOS_DOCUMENT_INTELLIGENCE_ALIGNMENT_REVIEW.md` / closure report. Safe non-destructive reconciliation plan prepared (Neon branch snapshot → read-only hash & table parity check → isolate `0009_high_hellion.sql` after `OPS-04` confirmation → factual SQL journal backfill for `0012`–`0018` / verified `0009` + snapshot alignment without running blind `drizzle-kit migrate`).
- **Locked Storage Architecture & Ephemeral `/tmp` Strategy:**
  - **Google Drive (`drive.file`, 15 GB pooled free quota):** Persistent originals, edited versions, generated exports (PDF/DOCX/XLSX), and user document library.
  - **Temporary Cloud Storage (`/tmp` per-job scratch):** Extraction/conversion intermediates ONLY (deleted in `finally {}`, startup sweeper, streaming I/O capped to `20 MB` Telegram / `50 MB` Drive, zero reliance across restarts; accounts for Render Free Web Service 512 MB RAM & ephemeral wipe on redeploy/15-min idle spin-down).
  - **Neon PostgreSQL (1 GB free, hard stop):** Structured metadata, chunks/knowledge records, evidence, relationships, version metadata, FTS (`tsvector`/`pg_trgm`), and planned 768-dim `pgvector`.
  - **Cloudflare R2:** Locked **`DISABLED_PENDING_ZERO_COST_VERIFICATION`** (card-on-file requirement violates ₦0 budget).
  - **Telegram Export Returnability:** Outgoing `sendDocument` supports up to `50 MB` (`0` `sendDocument` calls exist yet in `src/telegram/`); K6 will save exports to Drive (`drive.file`) and deliver via `sendDocument` before `/tmp` cleanup.
- **Google Drive OAuth Readiness (No client code yet):** Verified official Google Auth Platform rules: **`Personal`** mode (single creator account only, no 7-day expiry, no warning screen, $0, **irreversible** once chosen) vs **`External — In Production (Unverified)`** (no 7-day expiry after Testing→Production re-auth, clickable unverified warning, reversible, `drive.file` classified **non-sensitive** per-file scope avoiding CASA audit, **$0 / no Cloud Billing card** on Drive API Standard Tier) vs **`External — Testing`** (unsuitable 7-day refresh token expiry). Exact step-by-step owner setup checklist recorded.
- **Zero-Cost AI & Embedding Strategy:** Preserves existing free Gemini + OpenRouter orchestrator (`Q3`). `gemini-embedding-001` free tier has product-improvement/training data caveat; Cloudflare Workers AI allows 10k Neurons/day; HF Inference Providers has $0 free monthly credits; local Q8 ONNX embeddings (~250–350 MB peak RAM) risk OOM on 512 MB free PaaS containers. **Provisional rule locked:** `public/general` may use verified free external AI/embeddings when enabled; `personal/confidential` stays on local PostgreSQL FTS (`tsvector`/`pg_trgm`); `highly_sensitive` never silently leaves approved boundary; `pgvector` (768-dim) remains planned for K4+ hybrid search.
- **Exact Continuation Gate Before Closing K0 / Starting K1:**
  1. Execute authorized read-only Neon inspection (`drizzle.__drizzle_migrations` + `information_schema.tables` + `public.conversation_contexts` count) and reconcile `OPS-03` + `0009_high_hellion.sql` safely.
  2. Owner sign-off on: (a) Google Drive OAuth User Type (`Personal` vs `External Production Unverified`) & Google account setup; (b) confirmation that local/ephemeral `/tmp` + Drive (`drive.file`) satisfies working-storage needs without R2; (c) provisional privacy posture (`Q3`) keeping `personal`/`confidential`/`highly_sensitive` off free external embedding tiers.

## Document Intelligence Phase K0 Batch 2: Closure Hardening, ₦0 Storage Lock & Long-Response Delivery — 2026-12-31

- **Status:** **`PARTIAL` overall** (`K0 Batch 2` offline implementation & negative verification **`PASS`**; live Neon `OPS-03` read-only inspection **`BLOCKED`** due to unset `DATABASE_URL`/no `.env`; workspace still has **no `.git` directory**, so no commit hash exists). **K1 NOT started; zero DB writes/migrations; zero new packages; zero outbound HTTP.**
- **Files created/modified in Batch 2:**
  - Created: `src/knowledge/domain/adapters.ts`, `src/telegram/message-splitter.ts`, `scripts/test-knowledge-k0-batch2.ts`.
  - Modified: `src/knowledge/domain/{constants,contracts,index}.ts`, `src/documents/{extract-document,download-telegram-file}.ts`, `src/telegram/{bot,store}.ts`, `src/intelligence/interaction/{conversation-service,response-formatter}.ts`, `scripts/{test-knowledge-k0,test-document-processing}.ts`, `PIOS_DOCUMENT_INTELLIGENCE_ALIGNMENT_REVIEW.md`, `PIOS_REMEDIATION_ISSUE_TRACKER.md`, `CHANGELOG.md`, `HANDOVER.md`.
- **Key Batch 2 guarantees implemented:**
  1. **`R2_STATUS = "DISABLED_PENDING_ZERO_COST_VERIFICATION"`:** `DisabledR2BlobStore` rejects `put/get/delete/exists` with `AdapterConfigurationError("r2", "r2_disabled", ...)` and `resolveActiveBlobStore()` rejects `null`, any `"r2"` store (even spoofed), and disabled backends without silent fallback.
  2. **Source-aware file limits:** Telegram incoming capped at **20 MB** (no Local Bot API server; cannot be bypassed via `maxSingleFileBytes` override), Google Drive & `direct_approved` capped at **50 MB**, batch max **5 files** / **200 MB**. All `10 MB` strings in `extract-document.ts`, `download-telegram-file.ts`, and `bot.ts` replaced.
  3. **Telegram long-response delivery:** `splitTelegramMessage()` splits UTF-16-safely and HTML-length-aware into `(i/N)\n` parts `<= 4,096` chars; `replyAndStore()` sends all parts in order, persists each part, and fails explicitly (`TelegramDeliveryError`) on non-parse errors. Silent `.slice(0, 3900/4000)` truncations removed from `GET_RESEARCH_INFORMATION` (`localDocSection` preserved in AI and fallback paths), `/docsearch`, and `applyStylePreferencesToText()`.
  4. **Drive OAuth readiness documented:** Zero Drive OAuth code exists yet; single-owner production deployment must publish consent screen to *"In Production"* (unverified, `drive.file` scope, `<= 100` users, free) to avoid the 7-day *"Testing"* refresh-token expiry.
- **Database reconciliation state:** Repository analysis completed (`24` tables in `schema.ts`, `19` journal entries `0000`–`0018`, `20` SQL files with obsolete orphan `0009_high_hellion.sql`, `OPS-03` internal tracker contradiction fixed factually while keeping `OPS-03` **`BLOCKED`**). Live Neon `drizzle.__drizzle_migrations` read-only verification could NOT run (`DATABASE_URL` unset in sandbox).
- **Exact continuation point before closing K0 / starting K1:**
  1. Run authorized read-only Neon check (`SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id;` + check `information_schema.tables` for `0000`–`0018` + legacy `conversation_contexts`) and resolve `OPS-03`.
  2. Owner decisions needed: (a) confirm zero-cost working/generated artifact storage alternative with Cloudflare R2 disabled (`local_dev_only` ephemeral temp + Drive, or another zero-card provider), (b) approve free-tier AI/embedding privacy posture (`Q3`), (c) perform manual Google Cloud OAuth Consent Screen (*"In Production"* unverified, `drive.file` scope) when authorizing Drive setup in K1+.

## Document Intelligence Phase K0 Batch 1: Foundations, Privacy Hardening & ₦0 Alignment — 2026-12-31

- **Status:** **`PARTIAL` overall** (`K0 Batch 1` code/contracts/offline hardening **`PASS`**; live Neon `OPS-03` + orphan `drizzle/0009_high_hellion.sql` reconciliation **`BLOCKED`** pending authorized read-only DB inspection). Kept strictly separate from the existing 7-phase PIOS remediation roadmap (`K0`–`K7` track). **Zero migrations created/run; zero new packages; `.env` untouched; zero secrets printed; zero outbound HTTP.**
- **Git commit note:** This environment is **not** a Git repository (`git status --short` exits `128`: `fatal: not a git repository`), so no local commit hash could be created.
- **Files created (5):**
  1. `src/knowledge/domain/constants.ts` (9 domains, 4 sensitivities, 21 record types, 11 review states, 6 decision statuses, 6 authority levels, 10 epistemic states, 18 doc classes, `DEFAULT_KNOWLEDGE_LIMITS`).
  2. `src/knowledge/domain/contracts.ts` (Zod schemas incl. `evidenceLinkSchema`, provider-independent `BlobStore`/`OriginalDocumentStore`/`TranscriptionAdapter`/`EmbeddingIndex` interfaces, `validateBatchLimits()`).
  3. `src/knowledge/domain/privacy.ts` (`resolveMaxKnowledgeSensitivity()`, `resolveOutboundAiSensitivity()`, `redactSensitiveSecretsForAi()`).
  4. `src/knowledge/domain/index.ts` (barrel export).
  5. `scripts/test-knowledge-k0.ts` (8-test offline K0 verification suite).
- **Files modified (4 + tracking docs):**
  1. `src/telegram/bot.ts` (token redaction in primary `bot.catch()`, removed duplicate overwriting `bot.catch()`).
  2. `src/intelligence/interaction/conversation-service.ts` (`summarizeDocumentPassages()` sensitivity gate + redaction + local fallback; `GET_RESEARCH_INFORMATION` withholds stored doc excerpts from standard AI prompts and labels them locally).
  3. `src/intelligence/playbooks/registry.ts` (inline privacy-gate comment on `research-methodology`).
  4. `PIOS_DOCUMENT_INTELLIGENCE_ALIGNMENT_REVIEW.md` (Addendum H: verified ₦0 free-tier facts/caveats, TinyASR evaluation, `gemini-embedding-01` replacement, K0 status).
- **Key verified ₦0 caveats & repo corrections:**
  - **Cloudflare R2:** 10 GB free, $0 egress, **BUT requires a valid payment method on file** and bills post-paid overages with no hard auto-stop cap — owner must approve before enabling, and K1 must include app-level quota circuit breakers + alerts.
  - **Neon Free:** 1 GB/project, 100 CU-hrs/mo, 5 GB egress/mo, hard stop; supports `pgvector` natively (use MRL **768-dim** embeddings, not 3072-dim).
  - **Google Drive API:** 15 GB pooled; OAuth *"Testing"* mode expires refresh tokens in **7 days** (switch to *"In Production"* unverified single-owner mode to avoid weekly re-auth).
  - **Telegram Bot API:** Public `api.telegram.org` caps incoming `getFile` downloads at **20 MB**; 20–50 MB incoming files require a self-hosted Local Bot API server.
  - **Embeddings:** `text-embedding-004` retired Jan 14, 2026; use **`gemini-embedding-001`** (free tier has same `verified_may_train` privacy caveat as free Gemini chat).
  - **TinyASR:** Apache-2.0 CPU-only candidate (~30–38 MB INT4 model/language); evaluate accuracy/RAM on Nigerian-accented voice notes behind `TranscriptionAdapter` in K2.
  - **Repo corrections:** `src/db/schema.ts` has **24** `pgTable(` definitions (not 19); `jszip` is in `devDependencies` only; `OPS-03` has an internal contradiction in `PIOS_REMEDIATION_ISSUE_TRACKER.md` (lines 61 vs 194) plus orphan `drizzle/0009_high_hellion.sql`.
- **Minor edge case noted:** In `conversation-service.ts` `GET_RESEARCH_INFORMATION`, `${disclosure}\n\n${answer.text.slice(0, 3500)}${localDocSection}`.slice(0, 4000) could truncate `localDocSection` if `answer.text` approaches 3,500 chars; reserve explicit tail budget in a follow-up cleanup.
- **Exact continuation point before K1:**
  1. Run an authorized read-only inspection of live Neon `drizzle.__drizzle_migrations` and reconcile `OPS-03` + orphan `drizzle/0009_high_hellion.sql` **before** authoring any K1 migration.
  2. Owner decision needed: (a) accept/decline Cloudflare R2 card-on-file for working storage (or defer to Drive/local fallback); (b) confirm privacy posture for `gemini-embedding-001` free tier vs local/deferred embeddings; (c) confirm whether incoming 20–50 MB files require a Local Bot API server.
  3. Move `jszip` to `dependencies` if runtime DOCX creation/editing is added in K1+.

## Phase 7: Security and Operational Reliability — 2026-12-31 (Reconciled After K0, 2027-01-01)

- **Status:** **`COMPLETE OFFLINE WITH DEFERRED OPERATIONAL RISKS`** — Code hardening, centralized secret/error redaction, health/shutdown lifecycle, Resend fail-closed configuration, `N-11` concurrency/dedup tests, and `P1-D14` token normalization are implemented and verified offline. Live external services, bot token rotation (`OPS-01`), live Neon reconciliation (`OPS-03`), DB hygiene (`OPS-04`), Resend HTTP 401 (`OPS-05`), live Telegram acceptance (`OPS-07`), and backup/restore + doc encryption/OCR/AV policy (`OPS-08`) remain owner-side deferred/blocked items. **No Phase 8 created; no Git commands executed; `.env`/`.env.example` untouched; zero secrets or `DATABASE_URL` printed.**
- **2027-01-01 Post-K0 Reconciliation Note:** A subsequent Document Intelligence Phase K0 session had overwritten/dropped the Phase 7 & Phase 6 Closure records from `HANDOVER.md`, `CHANGELOG.md`, and `PIOS_REMEDIATION_ISSUE_TRACKER.md`, and reverted safeguards in `src/documents/download-telegram-file.ts`, `src/telegram/store.ts`, and `src/telegram/bot.ts`. **All Phase K0 work was preserved intact**, and the reverted Phase 6/7 safeguards were merged back into those 3 files (plus aligning `scripts/test-knowledge-k0.ts` Test 8 to `redactSensitiveText` and `scripts/test-knowledge-k0-batch2.ts` Test 6 to a valid-format synthetic bot token):
  - `src/documents/download-telegram-file.ts`: kept K0 `MAX_TELEGRAM_DOCUMENT_BYTES`/`formatBytesAsMb` AND restored `validateTelegramTokenFormat()` + `redactSensitiveText(err, { knownSecrets: [token, trimmedToken] })`.
  - `src/telegram/store.ts`: kept K0 `splitTelegramMessage`/`TelegramDeliveryError` AND restored `redactSensitiveText(err)` on delivery error message and DB persistence warning.
  - `src/telegram/bot.ts`: kept K0 `MAX_TELEGRAM_DOCUMENT_BYTES`/`formatBytesAsMb` AND restored `gateSlashDestructivePreparation()` (`playbookRegistry`/`loadPlaybook` deps) on `/watch remove`, `/docdelete`, and `/remind cancel`, centralized `redactSensitiveText()` in `bot.catch()`, `/brief`, `message:document`, and replaced all 9 bare silent `catch {}` blocks with redacted error logging.
- **Key Phase 7 modules verified intact on disk:**
  - `src/security/redact-error.ts`: Centralized secret/DB-URL/URL-userinfo/header/Bearer/API-key/Telegram bot token (`TELEGRAM_BOT_TOKEN_RE`) redaction.
  - `src/health/runtime-status.ts`: Full runtime readiness tracker (`ready`/`degraded`, `unhandledErrorCount`, scheduler cycle `onCycleSuccess`/`onCycleError`, Telegram/DB state).
  - `src/server.ts`: `evaluateWebhookStartupConfig()` (`AUDIT-WH-01`), `/health` (`200` ready / `503` degraded), sanitized `/health/db` (`503` `"Database health check failed"` with zero host/password/stack leak), sanitized `/`.
  - `src/index.ts`: `KNOWN_SECRETS`, `unhandledRejection`/`uncaughtException` degradation tracking, isolated `onClose` graceful shutdown, `config.PORT`.
  - `src/config.ts`: `validateTelegramTokenFormat()`, `validateResendConfiguration()`.
  - `src/scheduler/worker.ts` & `src/scheduler/handlers.ts`: `onCycleSuccess`/`onCycleError` callbacks; terminal `"failed"` state on `outcome.retryable === false`.
  - `src/email/resend-client.ts` & `src/email/email-service.ts`: preflight validation, timeout handling, non-retryable `ResendError` (`retryable?: boolean`).
  - `src/safety/destructive-confirmations.ts` (`P1-D14`): returns `normalizedToken` consistently across all 8 PostgreSQL branches (matches in-memory lowercase normalization).
  - `scripts/test-phase7-operational-reliability.ts`: 11-test offline operational reliability suite (incl. `OPS-02`, `OPS-04`, `OPS-05`, `OPS-06`, `OPS-08`, `P1-D14`, `N-11`, `P1-D11`).
- **Master Manual Testing Guide:** `MANUAL_TESTING_GUIDE.md` (1,003 lines, **102** deduplicated manual checks across Phases 1–7, all initialized **`NOT STARTED`**; supersedes deleted `PHASE7_MANUAL_TESTING_GUIDE.md`; `0` missing among 85 original + 6 `AUDIT-*` IDs).
- **Owner-Side Operational Runbooks (Preserved for Reference):**
  - **`OPS-01` Bot Token Rotation (5 steps):** (1) Rotate via BotFather `/revoke` (never paste in chat/logs); (2) update host secrets manager & local `.env`; (3) update webhook secret if `TELEGRAM_MODE=webhook`; (4) restart single PIOS instance and verify `/health` = `200` + zero `409` conflicts; (5) test owner `/start` + confirm unauthorized chat ignored.
  - **`OPS-03` Drizzle Migration Reconciliation Proposal (Non-Destructive):** Historical `neondb` observation noted `drizzle.__drizzle_migrations` = `13` rows (`0000`–`0009_high_hellion`–`0011`, with `0012`–`0018` applied out-of-band); K0 Closure also confirmed `0009_snapshot.json` matches orphan `0009_high_hellion.sql` and `0010`–`0018` lack snapshot files. Sequence: Neon branch snapshot → read-only `MAN-DB-01`–`03` parity check → isolate `0009_high_hellion.sql` after owner approval → factual SQL journal backfill + snapshot alignment (never run blind `drizzle-kit migrate`).
  - **`OPS-08` Backup & Restore Runbook:** Named Neon branch snapshot → `pg_dump` custom archive encrypted off-repo → `pg_restore --list` integrity check → restore into disposable DB and run DB suites → record RTO, clean up temp restore branch, keep `DOCUMENTS_ENABLED=false` until encryption/OCR/AV policy is signed off.
  - **`OPS-07` 11-Topic Telegram Acceptance Checklist:** Covered in full in `MANUAL_TESTING_GUIDE.md` (auth/owner restriction, dedup/overlap, `/start`/`/ai`/`/brief`, `/watch`, `/docsearch`/`/docdelete`, `/remind`, `/confirm` lifecycle, natural-language destructive safety, follow-up/context, error recovery & redaction, HTTP `/health` vs Telegram `/health`).
- **Verification Evidence (Re-run after 2027-01-01 merge, Node `v22.24.0`, `0` outbound HTTP):**
  - `compile_applet`: **PASS**; `lint_applet`: **PASS** (`tsc --noEmit` + `scripts/tsconfig.json`).
  - `npx tsx scripts/test-phase7-operational-reliability.ts`: exit `0` — **`11/11 PASS`**.
  - `npx tsx scripts/test-phase6-audit-remediation.ts`: exit `0` — **PASS**.
  - `npx tsx scripts/test-telegram-command-routing.ts`: exit `0` — **`16/16 PASS`** (incl. slash destructive gate failure tests for `/watch remove`, `/docdelete`, `/remind cancel`).
  - `npx tsx scripts/test-knowledge-k0.ts`: exit `0` — **`8/8 PASS`**.
  - `npx tsx scripts/test-knowledge-k0-batch2.ts`: exit `0` — **`9/9 PASS`**.
  - `npx tsx scripts/test-document-processing.ts`: exit `0` — **`5/5 PASS`**.
  - `npm run test:phase6`: exit `0` — **`77` rows (`62 PASS`, `0 FAIL`, `0 DIAGNOSTIC_KNOWN_DEFERRED`, `15 DIAGNOSTIC_NOW_PASSING`)**.
  - `npx tsx scripts/test-phase6-mutation-checks.ts`: exit `0` — **`11/11 KILLED`, `0` survived, `0` skipped, `finishCatchFaultInjectionPassed=true`**.
  - `npm run test:phase5`: exit `0` — **`15/15 PASS`**.
  - `npm run test:safety`: exit `0` — **`22 + 5 + 11 + 8 = 46` checks PASS**.
  - **Prior Phase 7 DB baseline (not re-run in sandbox because `DATABASE_URL` is unset):** `test:confirmations:db` **`9/9`**, `test-pending-clarifications-db.ts` **`5/5`**, `test:phase4:db` **`6/6`**, `test:phase5:db` **`PASS`**.
- **Exact continuation point:** Owner executes `MANUAL_TESTING_GUIDE.md` (102 checks, all `NOT STARTED`) alongside `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md` (`MAN-DB-01`–`03`, `DEC-K0-01`–`05`), rotates bot token (`OPS-01`), reconciles `OPS-03`, validates Resend (`OPS-05`), runs live Telegram acceptance (`OPS-07`), and verifies on Node `24.x` (`NEW-02`).

## Phase 6 Closure Remediation Pass (`AUDIT-F-01`, `AUDIT-F-NEW-01`, `AUDIT-F-02`, `AUDIT-F-05`, `AUDIT-F-06`, `AUDIT-WH-01`, `P1-D10`, `P1-D11`) — 2026-12-31 (Reconciled After K0, 2027-01-01)

- **Status:** **`CLOSED WITH DEFERRED RISKS`** (same-agent verification; external human/third-party audit, live providers/Telegram replay, and Node `24.x` remain open).
- **Remediations confirmed intact on disk:**
  - **`AUDIT-F-01` (Central destructive playbook gate):** `evaluatePlaybookExecutionGate()` enforces `DESTRUCTIVE_CAPABILITY_APPROVAL_MAP` (`document_delete`, `reminder_cancel`, `topic_watcher_delete`), `approvalMode` (`"prepare_confirmation"` / `"validate_confirmation"` / `"execute"`), and `snapshotVerified === true` in `execute` mode; `conversation-service.ts` uses `preConsumeGate` + `topApprovalMode` + `snapshotVerified`; **restored** `gateSlashDestructivePreparation()` on `/watch remove`, `/docdelete`, and `/remind cancel` in `src/telegram/bot.ts`.
  - **`AUDIT-F-NEW-01` (Hedged / deliberative / reported-past destructive safety):** `hasCleanTrailingDecisiveOverride`, `REPORTED_PAST_DESTRUCTIVE_RE`, and `HEDGED_DESTRUCTIVE_RE` intact in `src/intelligence/interaction/intent-resolver.ts` (`M-11` killed, `A-14` PASS).
  - **`AUDIT-F-02` (Centralized secret & error redaction):** `src/security/redact-error.ts` (`TELEGRAM_BOT_TOKEN_RE`), `redactDiagnosticError()` in `conversation-service.ts`, and restored `redactSensitiveText()` across `src/telegram/bot.ts`, `src/telegram/store.ts`, and `src/documents/download-telegram-file.ts`.
  - **`AUDIT-F-05` (Regex alternation precedence):** `NFKD` + `(?:oppotunity|opportunity)` intact in `src/intelligence/interaction/language-normalizer.ts`.
  - **`AUDIT-F-06` & `P1-D10` (Multi-layer offline network isolation):** `scripts/offline-test-env.ts` intact including `WebSocket`, `undici`, `node:http`, `node:https`, `node:net`, and `node:dns` traps.
  - **`AUDIT-WH-01` (Webhook startup fail-closed):** `evaluateWebhookStartupConfig()` in `src/server.ts` rejects missing webhook secret cleanly and degrades `/health` (`503`).
  - **`P1-D11` (Script isolation migration):** All 10 formerly unguarded legacy scripts and `test-pending-clarifications-db.ts` enforce `test-db-guard.ts` without static DB client imports (`0` unguarded scripts; total `test-*.ts` scripts now `55` including K0 suites).
- **Evidence (re-verified 2027-01-01, `0` outbound HTTP):** `npm run test:phase6` (**`77` rows: `62 PASS`, `0 FAIL`, `15 DIAGNOSTIC_NOW_PASSING`**), `test-phase6-mutation-checks.ts` (**`11/11 KILLED`**, `finishCatchFaultInjectionPassed=true`), `test-phase6-audit-remediation.ts` (**`PASS`**), `test-telegram-command-routing.ts` (**`16/16 PASS`**).

## Phase 6 Defect-Fix Pass: Safety, Conversation Integrity & AI Reliability — 2026-12-31

- **Status:** **`IMPLEMENTED & VERIFIED OFFLINE — PARTIAL overall`** (awaiting external human/third-party audit, live providers/Telegram replay, Node `24.x`, and Phase 7) — **Phase 7 NOT started**; **no Git commands executed**; `.env` untouched; zero secrets or `DATABASE_URL` printed; zero live Gemini/OpenRouter/Telegram/Resend calls.
- **Production `src/` files modified (5):**
  1. `src/intelligence/interaction/language-normalizer.ts`: Added `.normalize("NFD")` before `.replace(COMBINING_MARKS_RE, "")` in `normalizeForSafetyCheck()` (`BYP-1`/`BYP-2`, `P1-D01`).
  2. `src/intelligence/interaction/intent-resolver.ts`: Removed narrow `hasCombiningMarks` gate before tertiary `safetyNorm` pass (`if (safetyNorm && safetyNorm !== spaced)`); expanded `ACTION_NEGATION_RE` for modal/adverb/pronoun negation (`BYP-4`/`BYP-5`, `P1-D03`) and infinitive/reported-speech negation (`BYP-6`/`BYP-7`, `P1-D04`); added `TRAILING_STANDALONE_NEGATION_RE` guarded by `DESTRUCTIVE_VERB_RE` after `SCOPED_EXCLUSION_PATTERNS` (`BYP-3`, `P1-D02`); expanded `EXPLANATORY_OPERATIONAL_RE` with hypothetical verbs (`BYP-8`, `P1-D05`), bare noun/gerund `how deletion/cancellation/removal works` (`BYP-9`, `P1-D06`), and `U1`–`U6` (`P1-D08`; UUID-bearing `U2`/`U3`/`U6` return `mixed_ambiguous`, `U1`/`U4`/`U5` return `explanatory`).
  3. `src/intelligence/interaction/conversation-service.ts`: Moved targetless `isPendingCancellationMessage()` ahead of `!intent` in step `1b` (`C-07`, without weakening `analyzeOperationalSafety()`); wrapped `interpretLanguageUnderstanding()` with `redactDiagnosticError()` (max 200 chars, redacts DB URLs/`Bearer`/`sk-`/`AIza`/`re_`/bot tokens) + envelope validation + fallback `resolveIntent()` `try/catch` failing closed to `controlledInterpretationFallback()` (`F-05`/`N-10`).
  4. `src/intelligence/interaction/pending-clarification.ts`: Replaced single-phrase `isPendingCancellationMessage()` with clause-splitting compound matcher checking `PENDING_CANCEL_ATOM_RE` before filler stripping while strictly rejecting targeted commands (`C-07`); added `FRESH_NEWS_OR_BRIEF_RE` for verb-led news/brief/digest/summary/headlines requests (`C-02`).
  5. `src/ai/language-understanding.ts`: Updated `controlledInterpretationFallback()` from `{ confidence: 1, source: "llm" }` to `{ confidence: 0, source: "deterministic" }` and deterministic safety overrides in `arbitrateDestructiveInterpretations()`/`interpretationToResolvedIntent()` to emit `source: "deterministic"` (`E-03`).
- **Test files created/modified (2):**
  1. `scripts/test-phase6-independent-verification.ts`: Tightened `B-04` to assert `source === "deterministic"` and `confidence === 0`.
  2. `scripts/test-phase6-defect-fixes.ts` (new): 7 comprehensive regression groups covering `BYP-1`–`9`, `U1`–`U6` + positive controls, 12 destructive-confirmation scenarios, `F-05`/`N-10` redaction & malformed envelopes, `C-02`, `C-07`, and `E-03` across 5 paths.
- **Verification evidence (Node `v22.24.0` / npm `10.9.9` vs declared `24.x`, `0` outbound HTTP):**
  - `compile_applet`: **PASS**; `lint_applet`: exit `0`.
  - `npx tsx scripts/test-phase6-defect-fixes.ts`: exit `0` — **`7/7` groups passed**.
  - `npm run test:phase6`: exit `0` — **`73` rows: `58 PASS`, `0 FAIL`, `0 DIAGNOSTIC_KNOWN_DEFERRED`, `15 DIAGNOSTIC_NOW_PASSING`** upstream (`BYP-1`–`7` `negated`, `BYP-8` `explanatory`, `BYP-9` `mixed_ambiguous`, `U1/4/5` `explanatory`, `U2/3/6` `mixed_ambiguous`; `issuedConfirm=false`, `destroyed=0`).
  - `npx tsx scripts/test-phase6-mutation-checks.ts`: exit `0` — **`8/8 KILLED`, `0` survived, `0` skipped, `finishCatchFaultInjectionPassed=true`**, temp dir cleaned.
  - All **12/12** Phase 1–5 offline regression suites exited `0` (`test:phase3`, `test:safety`, `test:blackbox` re-run after final `conversation-service.ts` edit).
  - **Database verification:** **Not re-run** in this pure-logic pass (zero DB schema, query, Drizzle, or store changes). Prior Phase 6 `neondb` 4/4 PASS baseline (`1/40/5/426/0/0`) stands.
- **Honest status & remaining risks:** 12 `DEFERRED` rows (`I-01`, `I-02`, `E-02`, `N-01`, `NEW-03`, `P1-D01`–`P1-D06`, `P1-D08`) moved to **`IMPLEMENTED, NOT VERIFIED`** (same-agent verification, not external human audit). Open: `P1-D10` network module traps, `P1-D11` script migration, `P1-D14` token casing, `NEW-02` Node `24.x`, `I-09`/`P-02`, `N-11`, and `OPS-01`–`OPS-08`.
- **Exact continuation point:** Schedule external independent audit / owner-authorized live replay if desired, or authorize **Phase 7: Security and Operational Reliability** (NOT started).

## Phase 6: Rebuild Independent Verification (`E-01`–`E-06`, `P1-D10`, `P1-D11`, `P1-D13`, `NEW-02`) — 2026-12-31

- **Status:** **`PARTIAL` (Verification Complete — Zero `src/` Changes; Deferred Defects & 3 New Gaps Preserved)** — **Phase 7 NOT started**; **no 8th phase created**; no Git commands executed; `.env` untouched; zero secrets or connection strings printed; zero live Gemini/OpenRouter/Telegram/Resend calls; zero `eval/reports/*.json` snapshots overwritten.
- **Independence disclosure:** All Phase 6 tests, mutation checks, and reports were authored and run by the **same agent** in this session — **not** an external human or third-party auditor.
- **Verification artifacts created / hardened (zero production `src/` modifications):**
  - `scripts/test-phase6-independent-verification.ts` (`npm run test:phase6` in `package.json`): **73** matrix rows across Sections A–F (including 7 cross-phase interaction scenarios, `BYP-1`–`BYP-9` & `U1`–`U6` diagnostic probes, and `P1-D13`). Result: **`55 PASS`**, **`3 FAIL`**, **`10 DIAGNOSTIC_KNOWN_DEFERRED`** (`BYP-2/4/5/9` `issuedConfirm=true`, `U1`–`U6` `safety=none`), **`5 DIAGNOSTIC_NOW_PASSING`** downstream-only (`BYP-1/3/6/7/8` stopped at `clarification`, **still `safety=none`**), `0` outbound HTTP.
  - `scripts/test-phase6-mutation-checks.ts`: isolated `/tmp/pios-phase6-mut-*` copy (cleaned in `finally`) executing **8/8 targeted mutants (`M-01`–`M-08`)** asserting exact scenario `PASS -> FAIL` flips (**`8/8 KILLED`, `0` survived, `0` skipped**) + **`finishPlaybookExecution()` DB-failure `catch` branch fault injection (`PASS`, `exit=0`)**.
  - `scripts/eval-language-understanding.ts` & `scripts/eval-ai-first-adversarial-deterministic.ts`: added non-overwriting `--dry-run`, `--out <path>`, and `--force` guards (`E-01` — default runs refused overwrite, `exit=1`) plus explicit unmatched-fallback metrics (`E-03`: `eval:language --dry-run` `27/200 = 13.5%`, `eval:ai-first:deterministic --dry-run` `32/90 = 35.6%`, `0` invalid).
  - `scripts/offline-test-env.ts` (`P1-D10`): added 7 previously uncleared env vars (`OPENROUTER_SITE_URL`, `RESEND_FROM`, `RESEND_TO`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID1`, `TELEGRAM_WEBHOOK_SECRET`, `AI_MAX_DAILY_COST_USD`). `undici`/`node:http`/`node:https`/`node:net`/`node:dns` traps remain open.
- **3 genuine new `src/` gaps discovered (preserved unfixed for separate remediation approval):**
  1. **`C-02` (`FAIL`):** `isFreshUnrelatedCommand("Show me my latest news brief")` → `false` (`src/intelligence/interaction/pending-clarification.ts` — regex misses optional `"my "`).
  2. **`C-07` (`FAIL`):** `isPendingCancellationMessage("never mind, cancel that")` → `false` (`src/intelligence/interaction/pending-clarification.ts` — rejects compound cancel phrases).
  3. **`F-05` (`FAIL`, `N-10`):** `handleConversationMessage()` propagates raw `interpretLanguageUnderstanding()` errors uncaught (`src/intelligence/interaction/conversation-service.ts:1314-1317` — no `try/catch`).
  - Also noted (`E-03`): `controlledInterpretationFallback()` sets `confidence: 1, source: "llm"` (`src/ai/language-understanding.ts`).
- **Database verification (authorized dev/test `neondb`, process-local guard vars):**
  - `BASELINE_BEFORE === BASELINE_AFTER`: `reminders=1`, `scheduled_deliveries=40`, `scheduler_jobs=5`, `playbook_executions=426`, `pending_clarifications=0`, `destructive_confirmations=0`.
  - `test:confirmations:db` (**9/9 PASS**), `test-pending-clarifications-db.ts` (**5/5 PASS**, note: reads `.env` directly and fails if caller sets `RESEND_API_KEY=""`), `test:phase4:db` (**6/6 PASS**), `test:phase5:db` (**PASS**).
- **Regressions & runtime (Node `v22.24.0` / npm `10.9.9` — `NEW-02` `BLOCKED` for `24.x`):** `compile_applet`, `lint_applet`, and all **12/12** offline regression suites exited `0` (`0` outbound HTTP).
- **Script isolation inventory (`P1-D11`):** `77` `.ts` scripts (`48` `test-*.ts`): `26` `OFFLINE+NOFETCH`, `6` `DB_GUARDED`, `1` shared guard (`test-db-guard.ts`), `1` direct `.env` DB script (`test-pending-clarifications-db.ts`), `4` pure local helpers, `10` legacy static-import scripts.
- **Exact continuation point:**
  1. Review Phase 6 report & decide whether to authorize remediation of deferred Phase 1 bypasses (`P1-D01`–`P1-D06`, `P1-D08`, `P1-D14`) and the 3 new Phase 6 gaps (`C-02`, `C-07`, `F-05`).
  2. Next roadmap phase (NOT started): **Phase 7: Security and Operational Reliability**.

## Phase 5: Enforce Playbook Architecture (`P-01`–`P-14`, `L-01`–`L-04`, `N-08`, `N-09`, `NEW-05`–`NEW-07`) — 2026-12-31

- **Status:** **Implemented and Verified Offline + Disposable PostgreSQL Round-Trip (`PASS`)** — `L-02`, `L-03`, `P-08`, `P-13` promoted to **`VERIFIED`**; `P-11` promoted to `IMPLEMENTED, NOT VERIFIED`; `N-08` and `NEW-07` moved to `PARTIALLY RESOLVED` (strict frontmatter/registry/capability/approval contract enforced in code; Markdown instruction bodies intentionally remain natural-language guidance rather than a DSL). **Phases 6 and 7 NOT started**; **no 8th phase created**; no Git commands executed; `.env` untouched; zero secrets or connection strings printed; zero outbound HTTP calls.
- **Playbook Contract Established:**
  - `PLAYBOOK_REGISTRY` (`src/intelligence/playbooks/registry.ts`) is authoritative for identity, status, capabilities, approvals, precedence (`PLAYBOOK_INTENT_PRECEDENCE`), and AI requirements.
  - `RUNTIME_CAPABILITY_MANIFEST` (`src/intelligence/playbooks/capabilities.ts`) tracks 14 implemented runtime capabilities and 14 planned/unimplemented capabilities; replaces the previous hard-coded 8-item `Set` in `conversation-service.ts`.
  - `loadPlaybook()` (`src/intelligence/playbooks/loader.ts`) enforces strict parity between registry and Markdown frontmatter on `id`, `name`, `status`, `version`, `description`, `intents` (set equality), plus any declared `requiredCapabilities`, `toolboxAssets`, `qualityChecks`, and `requiresOwnerApprovalFor` (also fixed inline `[]` parsing).
  - `evaluatePlaybookExecutionGate()` (`src/intelligence/playbooks/capabilities.ts`) runs for **ALL** playbooks (destructive and non-destructive, including `/confirm <uuid>` routed via `src/telegram/handle-text-message.ts` → `handleConversationMessage`) before `startPlaybookExecution()`. Fails closed on missing/corrupt frontmatter, inactive status, unsupported intent, unavailable capability, undeclared approval, or mismatched approval.
  - `resolvePlaybookForIntent()` (`src/intelligence/playbooks/resolver.ts`) records unregistered, mismatched, planned, draft, or disabled recommended/preferred playbooks in `rejectedRecommendations` and **never** lets them block an eligible active alternative; resolves active overlaps by explicit precedence or distinct `priority`, returning `executable: false, status: "ambiguous"` on unresolved ties.
- **Live contradiction discovered & fixed:** `playbooks/core/reminder-management.md` had `requiresOwnerApprovalFor: []`, contradicting `PLAYBOOK_REGISTRY` (`["cancel_reminder"]`). Updated to `requiresOwnerApprovalFor:\n  - cancel_reminder`.
- **Execution persistence hardening:** `src/intelligence/playbooks/executor.ts` now returns `durablyRecorded: false` and explicit error text if finish persistence fails. `conversation-service.ts` records `selectionReason`, `rejectedRecommendations`, `capabilityCheck`, `approvalCheck`, `frontmatterValidated`, and `validatedAssets` inside existing `playbook_executions.input_summary` (`jsonb`) — no schema migration required.
- **Test-harness updates:** Added `scripts/test-phase5-playbook-architecture.ts` (`npm run test:phase5`) and `scripts/test-phase5-playbooks-db.ts` (`npm run test:phase5:db`). Updated partial `loadPlaybook` stubs in `scripts/test-adversarial-destructive-safety.ts`, `scripts/test-phase1-critical-followup.ts`, and `scripts/test-phase1-targeted-remediation.ts` to provide `frontmatter.intents` and `validatedAssets` matching the enforced contract.
- **Verification evidence (Node `v22.24.0` vs declared `24.x`, all exit `0`, `0` outbound HTTP):**
  - `compile_applet` & `lint_applet` (`tsc --noEmit && tsc --noEmit -p scripts/tsconfig.json`): exit `0`
  - `npm run test:phase5`: exit `0` — **`PASS` (15/15 test groups covering all 16 scenarios)**
  - `npm run test:phase5:db`: exit `0` — **`PASS` on authorized `neondb`** (verified `NODE_ENV=test` guard blocks DB write, exercised real `startPlaybookExecution` / `finishPlaybookExecution` / `updatePlaybookDeliveryStatus` SQL, fresh `pg.Client` read-back confirmed enriched `input_summary`, `capabilities_invoked`, `delivery_status`, exact baseline `playbook_executions=426` restored)
  - `npm run test:intelligence`: exit `0` — **`PASS` (19 + 24 + 10 + 6 = 59 checks)**
  - `npm run test:safety`: exit `0` — **`PASS` (4 suites)**
  - `npm run test:phase3`: exit `0` — **`PASS` (6/6 + 1/1)**
  - `npm run test:phase4`: exit `0` — **`PASS` (6/6 + 1/1)**
  - `npm test`: exit `0` — **`PASS` (7 suites)**
- **Known limits / unverified items:** Live Telegram `/confirm` delivery (`OPS-07`), DB-outage finish-catch fault injection (`executor.ts` catch branch reviewed in code; `!record.durablyRecorded` path tested offline), `P-02`/`I-09` time-window/style parameter preservation, and Node `24.x` (`NEW-02`).
- **Exact continuation point:**
  1. Phase 5 is ready for review/acceptance.
  2. Next authorized phase: **Phase 6: Rebuild Independent Verification** (not started).

## Phase 4: Final PostgreSQL Verification (`I-08`, `N-03`, `N-04`, `P1-D07`) — 2026-12-31

- **Status:** **PostgreSQL + Offline Verification Complete (`PASS`)** — **Phase 4 eligible for formal acceptance** (`I-08`, `N-03`, `N-04`, `P1-D07` **`VERIFIED`**; `NEW-04` and `P1-D13` retained as `IMPLEMENTED, NOT VERIFIED` pending independent Phase 6 audit; live Telegram delivery unverified — mocked transport only). **Phase 5 NOT started**; **no 8th phase created**; no Git commands executed; `.env` untouched; zero secrets or connection strings printed; zero `src/` files changed in this verification pass.
- **Database identity & guard configuration:**
  - Confirmed `DATABASE_URL` targets authorized dev/test PostgreSQL `neondb` (`PostgreSQL 18.7`, host `ep-late-haze-zah4oxqe-pooler.c-2.eu-west-2.aws.neon.tech`).
  - Baseline row counts before tests: `reminders=1` (cancelled, `next_notify_at=null`), `scheduled_deliveries=40`, `scheduler_jobs=5`. Confirmed `reminders_chat_status_idx`, `reminders_due_idx`, and `scheduled_deliveries_idempotency_key_unique` exist.
  - Guard variables supplied process-locally via `child_process.spawnSync` (without modifying `.env` or printing credentials, and omitting all AI/Telegram/Resend env vars): `NODE_ENV=test`, `PIOS_DISABLE_ENV_FILE=true`, `PIOS_ALLOW_DB_TESTS=true`, `DATABASE_URL` + `PIOS_TEST_DATABASE_URL` (same authorized URL), `PIOS_ALLOW_SAME_URL_TEST_DB=true`, `PIOS_CONFIRM_TEST_DB_NAME=neondb`.
- **Finding & minimal harness correction (`scripts/test-phase4-reminders-db.ts`):**
  - Initial run passed 4/5 and failed Test 5 (`DB N-04 stale snapshot`) because the synthetic reminder title embedded a full UUID (`suffix`), which `resolveIntent()` correctly treated as `reminderReference.reminderId`. Replaced with a 10-char non-UUID `shortTag`.
  - Expanded test coverage to verify all 7 requested areas (A–G): separate `pg.Client` connection read simulating restart, invalid updates (`title: "   "`, `timeZone: "Invalid/Zone_Name"`), explicit `cancelReminder()` terminal guards, future-reminder exclusion, cancelled/completed recovery exclusion, mid-failure `status === "pending"` check on partial `both` delivery, bounded 5-attempt retry exhaustion, and exact baseline count verification across `reminders`, `scheduled_deliveries`, and `scheduler_jobs`.
- **Verification evidence (Node `v22.24.0` vs declared `24.x`, `0` outbound HTTP):**
  - `npm run test:phase4:db` (initial): exit `1` (4/5; Test 5 UUID-in-title harness bug; cleanup left `1 / 40 / 5`).
  - `npm run test:phase4:db` (re-run): exit `0` — **`PASS` (6/6 PostgreSQL tests, `0` outbound HTTP, clean teardown verified `reminders=1`, `scheduled_deliveries=40`, `scheduler_jobs=5`, `0` leftover synthetic rows)**.
  - `npm run test:phase4`: exit `0` — **`PASS` (6/6 unit + 1/1 black-box acceptance, `0` outbound HTTP)**.
  - `compile_applet` & `lint_applet`: exit `0`.
  - Preserved earlier same-day offline evidence (no `src/` changes since): `npm test` (`7/7`), `npm run test:intelligence` (`59` checks), `npm run test:safety` (`46` checks), `npm run test:phase3` (`6/6 + 1/1`).
- **Exact continuation point:**
  1. Phase 4 is ready for formal acceptance review (with `P1-D13`/`NEW-04` retained for independent Phase 6 adversarial verification and live Telegram delivery verification tracked in Phase 7 `OPS-07`).
  2. Next authorized phase: **Phase 5: Enforce Playbook Architecture** (`N-08` / `NEW-07`, `P-01`–`P-14`, `L-01`–`L-04`).

## Phase 4: Repair Reminders (`P1-D07` / `N-03`, `P1-D13`, `I-08`, `N-04`, `NEW-04`) — 2026-12-31

- **Status:** **Implemented and Verified Offline (`PASS`); Live PostgreSQL Verification `BLOCKED`** (`PIOS_ALLOW_DB_TESTS` and `PIOS_TEST_DATABASE_URL` are unset; only `DATABASE_URL` is configured in `.env`, so the existing DB was untouched). **Phase 5 NOT started**; **no 8th phase created**; all original issue IDs and Phase 1–3 deferred defects preserved; `.env` untouched; zero secrets printed; zero outbound HTTP calls across all executed tests.
- **Git commit note:** This environment is **not** a Git repository (`git status -s` exits `128`: `fatal: not a git repository`), so no local commit hash could be created or recorded.
- **Key Phase 4 changes completed:**
  - `src/intelligence/interaction/language-normalizer.ts`: Expanded Unicode hyphen/dash detection (`\u2010`–`\u2015`, `\u2212`) and `CORRUPTED_UUID_RE`/`findCorruptedUuids()` (`P1-D13`).
  - `src/intelligence/interaction/intent-resolver.ts` & `src/ai/language-understanding.ts`: Added `hasMultiReminderTargets()`, hardened `extractReminderQuery()`, prevented `LIST_REMINDERS` from intercepting destructive verbs (`"Cancel all my reminders"`), and enforced fail-closed clarification for multi-target and corrupted-UUID inputs (`P1-D07` / `N-03`).
  - `src/reminders/reminder-parser.ts`: Tightened timezone alias resolution (bare city names like `"London office"` preserve default TZ), added calendar-date validation, bounded `advanceRecurrenceToFuture()`, `"next week"`, past/zero-offset rejection, and `parseReminderUpdate()`. Fixed leading period stripping (`/^[\s,.:;-]+|[\s,.:;-]+$/g`) in `stripScheduleAndMetadataTokens()` and `cleanReminderTitle()` (fixing a Phase 3 regression where `"8 in the morning."` leaked `". to submit..."` into the title) and preserved `"When should I move..."` in the no-change clarification prompt.
  - `src/reminders/reminder-store.ts` & `src/scheduler/handlers.ts`: Added strict `UUID_RE` checks, explicit status-transition guards, attempt/error reset on reschedule, claim lease recovery (`leaseMs`/`nextNotifyAt: leaseUntil`), exponential retry backoff (`[60_000, 120_000, 300_000, 600_000]`), recurring future catch-up with attempt reset, `reserveOrReclaimDelivery()`, and channel-level idempotency in `runDeliverRemindersJob()` (partial failure on `both` retries only the failed channel without duplicating Telegram delivery).
  - `src/intelligence/interaction/conversation-service.ts` & `src/telegram/bot.ts`: Wired `parseReminderUpdate()` with `pendingTitle` preservation and richer update replies; added `/remind` `pause`/`resume`/`unpause`, `update`/`reschedule`/`move`/`rename`, `reminder_list` context saving, corrupted UUID checks, `isMultiOrPluralCommandRef()` (catching bare `both`/`all`/`every`/`multiple`/`several`/`them`/`these`/`those`), and stale/ambiguous lookup messages.
  - Tests & scripts (`package.json`, `scripts/test-layer11-reminders-retention.ts`, `scripts/test-phase4-reminders-unit.ts`, `scripts/test-phase4-blackbox-acceptance.ts`, `scripts/test-phase4-reminders-db.ts`): Added `test:phase4` and `test:phase4:db`; fixed `bot.botInfo` stubs, `defaultContextStore` usage, `SendTrackedEmailResult` mock shapes, `schema.ts` table names (`conversationContext`, `telegramMessageContexts`), `schedulerJobs.runAt`, and `pool.end()`.
- **Verification evidence (Node `v22.24.0` vs declared `24.x`, all executed commands exit `0`, `0` outbound HTTP):**
  - `npm run lint` (`tsc --noEmit && tsc --noEmit -p scripts/tsconfig.json`): exit `0`
  - `npm run build` (`tsc`): exit `0`
  - `npm test`: exit `0` — **`PASS`** (7 suites)
  - `npm run test:intelligence`: exit `0` — **`PASS`** (19 + 24 + 10 + 6 = 59 checks)
  - `npm run test:safety`: exit `0` — **`PASS`** (22 + 5 + 11 + 8 = 46 checks)
  - `npm run test:phase3`: exit `0` — **`PASS`** (6/6 + 1/1)
  - `npm run test:phase4`: exit `0` — **`PASS`** (6/6 unit + 1/1 black-box acceptance)
  - `npm run test:phase4:db`: **`BLOCKED`** — `PIOS_ALLOW_DB_TESTS` and `PIOS_TEST_DATABASE_URL` not configured; DB concurrency (`FOR UPDATE SKIP LOCKED`), lease recovery, partial `both` idempotency, and `N-04` DB race remain **unverified against live PostgreSQL**.
- **Exact continuation point:**
  1. Provision a disposable test PostgreSQL DB (`PIOS_ALLOW_DB_TESTS=true`, `PIOS_TEST_DATABASE_URL=...`) and run `npm run test:phase4:db` to verify live PostgreSQL reminder CRUD, concurrent claim locking, lease recovery, partial-channel idempotency, and `N-04` stale-snapshot race rejection before formally closing Phase 4.
  2. When ready to proceed after Phase 4 DB verification, next authorized phase is **Phase 5: Enforce Playbook Architecture** (`N-08` / `NEW-07`, `P-01`–`P-14`, `L-01`–`L-04`).

## Phase 3: Final PostgreSQL Verification (`C-03`–`C-05` & Migration `0018`) — 2026-12-30

- **Status:** **PostgreSQL + Offline Verification Complete (`PASS`)** — **Phase 3 eligible for formal acceptance** (`C-03`, `C-04`, `C-05`, `C-06` **`VERIFIED`**; `C-01`, `C-02`, `C-07` offline verified with live document/reminder DB & Telegram acceptance deferred/pending). **Phases 4–7 NOT started**; **no 8th phase created**; all Phase 1 & Phase 2 deferred defects preserved; no Git commands executed; `.env` untouched; zero secrets or connection strings printed.
- **Database identity & migration inspection:**
  - Verified target `DATABASE_URL` points to PIOS dev/test PostgreSQL `neondb` (`PostgreSQL 18.7`, host `ep-late-haze-zah4oxqe-pooler.c-2.eu-west-2.aws.neon.tech`, existing PIOS schema with 24 `public` tables prior to migration `0018`).
  - Migration history consistency finding (`OPS-03`): `drizzle.__drizzle_migrations` holds 13 entries (`0000`–`0009_high_hellion`–`0011`, max `created_at=1798350000000`), while migrations `0012`–`0017` were already applied in `public` without journal rows. Following the established incremental SQL procedure (`scripts/apply-0017-ai-usage-ledger.ts`), applied `drizzle/0018_pending_clarifications.sql` in a transaction via `scripts/apply-0018-pending-clarifications.ts` without blindly rerunning `0012`–`0017` or manually editing `drizzle.__drizzle_migrations`. Confirmed `public.pending_clarifications` (14 columns, PK, `pending_clarifications_chat_status_expires_idx`) and `telegram_messages_chat_created_idx` exist cleanly.
- **Defect discovered & fixed during Phase 3 PostgreSQL verification:**
  - `src/db/schema.ts`: Added `"superseded"` to `PendingClarificationStatus` (`"active" | "resolved" | "cancelled" | "superseded" | "expired"`).
  - `src/intelligence/interaction/pending-clarification.ts`: Updated `save()` to mark prior active rows as `"superseded"` (and already-expired active rows as `"expired"`); hardened `transition()` with a runtime target-status allowlist (`ALLOWED_TRANSITION_TARGETS`), strict UUID format validation (`UUID_RE` preventing Postgres `22P02` errors), and expiry guard rejecting attempts to resolve/cancel already-expired rows.
  - Updated `scripts/test-phase3-blackbox-acceptance.ts` (`"superseded"` mock status) and added offline assertions in `scripts/test-phase3-context-and-state.ts`.
- **Verification evidence (all exit `0`):**
  - `npx tsx scripts/apply-0018-pending-clarifications.ts`: exit `0` (clean transactional migration + schema/constraint/index inspection).
  - `npx tsx scripts/test-pending-clarifications-db.ts`: exit `0` — **`PASS` (5/5)**: B persistence across independent `pg.Client` connections, C `chatId` ownership & hijack rejection, D superseding + cross-chat preservation, E controlled-timestamp TTL expiry, F all 5 lifecycle states (`active`, `resolved`, `cancelled`, `superseded`, `expired`) + invalid target/UUID/expired transition rejection (`Cleanup verified: pending_clarifications=0, conversation_context=0, telegram_messages=0`).
  - `npm run test:confirmations:db`: exit `0` — **`PASS` (9/9)** against confirmed dev/test `neondb` (atomic 2-client race, consumed-first ordering, wrong-chat/action/target/expiry rejection, orchestrator doc/reminder/watch lifecycle cleanup, AI keys disabled).
  - `npm run test:phase3`: exit `0` — **`PASS` (6/6 + 1/1)** (`0` outbound HTTP).
  - Regression suites: `npm test` (`7/7`), `npm run test:safety` (`4/4`, `46` checks), `npm run test:intelligence` (`59` checks), `npm run test:blackbox` (`6/6`), `npm run test:ai-first` (`PASS`) — all exit `0`, `0` outbound HTTP.
  - `compile_applet` & `lint_applet`: exit `0` (post-edit verification).
- **Exact continuation point:**
  1. Phase 3 is ready for formal closure review (with `OPS-03` migration-journal reconciliation and live Telegram/AI probes tracked in Phases 6–7).
  2. Next authorized phase: **Phase 4: Repair Reminders** (`P1-D07` / `N-03` multi-reminder deterministic parsing bug, `I-08`, `N-04`, `NEW-04`).

## Phase 3: Repair Context and Conversation State (`C-01` to `C-07`) — 2026-12-30

- **Status:** **Implemented and Verified Offline; Live PostgreSQL Verification `BLOCKED`** (`PIOS_TEST_DATABASE_URL` unset; shared `neondb` untouched and `npm run test:db` not executed). **Phases 4–7 NOT started** (`P1-D07`/`N-03` multi-reminder bug remains explicitly in Phase 4); **no 8th phase created**; all Phase 1 & Phase 2 deferred defects preserved; no Git commands executed; `.env` untouched; zero secrets printed; zero outbound HTTP calls across all test runs.
- **Runtime limitation:** Node `v22.24.0` / npm `10.9.9` (`package.json` declares `24.x` / `11.x`); `PIOS_TEST_DATABASE_URL` unset.
- **Key context & conversation-state changes (`C-01`–`C-07`):**
  - **PostgreSQL-Persisted Pending Clarification Store (`src/db/schema.ts`, `drizzle/0018_pending_clarifications.sql`, `drizzle/meta/_journal.json`, `src/intelligence/interaction/pending-clarification.ts`):** Added `pending_clarifications` table (non-null `expires_at timestamptz`, `chat_id` + `status` + `expires_at` indexes, `telegram_messages_chat_created_idx`, and extended `MessageContextType` with `"document_results" | "reminder_list"`). Implemented `defaultPendingClarificationStore` with transactional `save` superseding older active rows, atomic `chatId`-scoped `transition` and `cancelAllActive`, and TTL enforcement in `getActive()` that transitions expired rows to `"expired"` (`C-03`, `C-04`, `C-05`), plus full in-memory test parity.
  - **Bounded Conversation History & Reply Precedence (`src/intelligence/interaction/history-context.ts`, `src/intelligence/interaction/context-resolver.ts`):** Added bounded recent-turn storage & prompt builder (`<= 6` turns, `<= 320` chars/turn, `<= 1600` total chars) that prioritizes explicit Telegram replies (`repliedToMessageId`/`repliedMessageContext`) above active pending clarifications and newer implicit context (`C-06`), suppresses stale context on fresh standalone topics, and restricts `storyContexts` lookup to `STORY_CONTEXT_TYPES` so document/reminder/watch lists never pollute story disambiguation.
  - **Document Reference Resolvability (`C-01` — `src/documents/store-document.ts`, `src/intelligence/interaction/intent-contract.ts`, `src/intelligence/interaction/intent-resolver.ts`, `src/ai/language-understanding.ts`, `src/telegram/bot.ts`, `src/intelligence/interaction/conversation-service.ts`):** Updated `searchStoredDocuments` for filename + body + tokenized fallback matching; added `getStoredDocumentWithTextById` and `searchWithinDocument`; extended `documentReferenceSchema` with `position` (`1..20`) and `sectionQuery`; isolated document ordinals/follow-ups from story discussion; persisted document upload context in `bot.ts`; added multi-match `document_disambiguation` clarification & section narrowing.
  - **Reminder Reference Resolvability (`C-02` — `src/reminders/reminder-store.ts`, `src/reminders/reminder-parser.ts`, `src/intelligence/interaction/conversation-service.ts`):** Updated `findReminderByReference` to return `{ status: "stale", reminder }` when `options.id` references completed/cancelled/sent reminders; set `lastReminderId` on `LIST_REMINDERS` only when `items.length === 1` (`"reminder_list"` context otherwise); added spoken daypart parsing (`"8 in the morning"`, `"7:30 in the evening"`, etc.) and stateful `update_reminder` schedule clarification & meridiem follow-up.
  - **Conflict & Safety Guarantees (`C-07`):** Multiple selections trigger focused clarification rather than guessing; `DELETE_DOCUMENT`, `CANCEL_REMINDER`, and `REMOVE_TOPIC_WATCH` never bypass `CONFIRM <uuid>` via pending or conversational state.
- **Offline verification evidence (Node `v22.24.0`, all exit `0`, `0` outbound HTTP requests):**
  - `npm run test:phase3`: **`PASS`** (`scripts/test-phase3-context-and-state.ts` **6/6** + `scripts/test-phase3-blackbox-acceptance.ts` **1/1**)
  - `npm run eval:language`: **`PASS`** (`200` examples, `0` outbound fetch attempts; `accuracy: 0.73`, `macroF1: 0.737`, `clarificationAccuracy: 0.89`, `contextualReferenceAccuracy: 0.995` — note: updated `eval/reports/language-understanding-after.json`)
  - `npm test`: **`PASS`** (`7/7` core suites)
  - `npm run test:safety`: **`PASS`** (`4/4` Phase 1 suites, `46` checks)
  - `npm run test:intelligence`: **`PASS`** (`19 + 24 + 10 + 6 = 59` checks)
  - `npm run test:blackbox`: **`PASS`** (`6/6` suites)
  - `npm run test:ai-first`: **`PASS`**
  - `npx tsx scripts/test-phase2-ai-remediation.ts`: **`PASS`** (`8/8`)
  - `npx tsx scripts/test-phase2-dispatcher-and-free-only.ts`: **`PASS`** (`9/9`)
- **Exact continuation point:**
  1. When an isolated disposable PostgreSQL DB (`PIOS_TEST_DATABASE_URL`) is provisioned, apply `drizzle/0018_pending_clarifications.sql` and run live PostgreSQL verification for `C-03`–`C-05` persistence/expiry/isolation alongside `npm run test:confirmations:db` and `npm run test:db`.
  2. Next authorized remediation phase: **Phase 4: Repair Reminders** (`P1-D07` / `N-03` multi-reminder deterministic parsing bug, `I-08`, `N-04`, `NEW-04`), keeping Phase 3 context contracts intact.

## Phase 2 Completion, Intelligent AI Routing, Provider Reliability & Telegram Experience — 2026-12-30

- **Status:** **Phase 2: Accepted with Deferred Defects** (offline implementation & verification passed **8/8 suites**, `compile_applet`, and `lint_applet` with `0` outbound HTTP requests). Live Gemini/OpenRouter calls, live DB ledger persistence, `I-09` (time windows & style parameter preservation in `interpretationToResolvedIntent`), and Node `24.x` (`NEW-02`) remain **NOT VERIFIED / DEFERRED**. **Phases 3–7 NOT started**, **no 8th phase created**, no Git commands executed, `.env` and `eval/reports/*` untouched, zero secrets printed, zero live API calls, zero shared DB mutations.
- **Engineering standards verified:** Read complete `/AGENTS.md` (lines 1–74), `/senior-backend-engineering skill/SKILL.md` (lines 1–319), `README.md`, and `CHECKLIST.md`; inspected `standards/` (6 files) and `workflows/` (7 files) listings.
- **Runtime limitation:** Node `v22.24.0` / npm `10.9.9` (`package.json` declares `24.x` / `11.x`); `PIOS_TEST_DATABASE_URL` is unset.
- **Key policy & architecture changes implemented:**
  - **Absolute OpenRouter Free-Only Policy (unconditional, non-overridable):** Removed `openai/gpt-4o-mini` and `meta-llama/llama-3.3-70b-instruct` from `AI_ALLOWED_MODELS` in `src/ai/ai-policy.ts` (now 15 active free-only models: 7 Gemini + 8 verified-free OpenRouter; 2 paid OpenRouter entries kept in `MODEL_REGISTRY` solely as permanently blocked reference records so `getRegisteredModel()` identifies and rejects them). Enforced `isOpenRouterVerifiedFree()` BEFORE any allowlist or flag in `src/ai/model-registry.ts`, `src/ai/openrouter-provider.ts` (always sends `max_price: { prompt: 0, completion: 0 }`), `src/ai/orchestrator.ts` (blocks across `options.registeredModels`, `strictSingleModel`, and fallback loops), and `src/ai/dispatcher.ts`. `AI_ALLOW_PAID_MODELS=true`, `allowPaid: true`, `AI_MAX_DAILY_COST_USD`, and misleading `:free` suffixes can **never** enable a paid or unverified OpenRouter model.
  - **Unverified Model Candidates Excluded:** Added `UNVERIFIED_MODEL_CANDIDATES` (8 user-supplied IDs/aliases) in `src/ai/model-registry.ts`, strictly excluded from `MODEL_REGISTRY`, `AI_ALLOWED_MODELS`, and active routing (zero invented pricing/capabilities).
  - **Conservative Privacy Eligibility:** Added `PrivacyPolicy`, `getEffectivePrivacyPolicy()`, and `isPrivacyEligible()` in `src/ai/model-registry.ts` (and `sensitivity?: AiDataSensitivity` on `AiRequest`). Models with `"unknown"` or `"verified_may_train"` privacy status are blocked for `sensitivity: "sensitive"` payloads (OpenRouter returns HTTP `403` `ModelUnavailableError`; `openrouter-provider.ts` also adds `data_collection: "deny"` when sensitive). Note: `document-intelligence` conservatively sets `sensitivity: "sensitive"`, so document analysis defers safely (`deferRecommended: true`) until a `verified_no_train` model is registered and verified.
  - **Capability-Aware Dispatcher & Deterministic Fallback (`src/ai/dispatcher.ts`):** Added `dispatchAiTask()`, `validateDispatchCandidate()`, `classifyAiFailure()`, `getDispatcherHealthSnapshot()`, and `resetDispatcherStatsForTest()`. Uses routine Gemini primary (`gemini-3.5-flash-lite`, `gemini-helium`) and verified-free OpenRouter secondary (`liquid/lfm-3-1.7b:free`, `z-ai/glm-5.3:free`); bounded `maxDispatchAttempts` (1–3, default 2) and `timeoutMs` (1–15s, default 8s); Zod-validates JSON output; independently validates every recommendation against hard policy/privacy/capability/health checks; skips AI dispatch for `complexity: "simple"` tasks to save quota; falls back deterministically (never a single point of failure); separates `task: "dispatch"` telemetry from execution calls; distinguishes `provider_failure`, `task_quality_failure`, and `policy_blocked`. Fixed offline simulation gap by adding optional `checkProviderConfigured?: boolean` (default `true`) on `getOrchestratedCandidates()`.
  - **Playbook Integration (`src/intelligence/playbooks/types.ts`, `src/intelligence/playbooks/registry.ts`):** Added optional `PlaybookAiRequirements` and populated `aiRequirements` across all 6 active playbooks (`general-conversation`, `news-intelligence`, `topic-monitoring`, `document-intelligence`, `research-methodology`, `reminder-management`) without altering any existing IDs, intents, or owner-approval rules.
  - **Observability, Secret Redaction & Telegram `/ai` (`src/ai/ai-provider.ts`, `src/ai/usage-ledger.ts`, `src/telegram/ai-status.ts`, `src/telegram/bot.ts`, `src/intelligence/interaction/system-introspection.ts`):** Added additive optional fields on `AiRequest`, `AiAttemptTrace`, `AiAnswer`, and `AiUsageEntry` (zero DB schema changes). Added `redactErrorSummary()` redacting `AIza...`, `sk-or-...`, and `Bearer ...` in both `errorSummary` and `fallbackReason`. Registered owner-restricted `/ai` command rendering all 12 operational sections (clearly distinguishing PIOS-observed estimates/counts from unverified live provider quotas, zero secrets). Updated `system-introspection.ts` to declare paid OpenRouter models unconditionally prohibited.
  - **Tests updated & created:** Updated `scripts/test-ai-infrastructure.ts` and `scripts/test-phase2-ai-remediation.ts` to assert unconditional OpenRouter free-only enforcement even with `AI_ALLOW_PAID_MODELS=true`, `AI_MAX_DAILY_COST_USD=100`, and `allowPaid: true`. Created independent offline suite `scripts/test-phase2-dispatcher-and-free-only.ts` (9 checks).
- **Offline verification evidence (Node `v22.24.0`, all exit `0`, `0` outbound HTTP requests):**
  - `scripts/test-phase2-dispatcher-and-free-only.ts`: **`PASS` (9/9)**
  - `scripts/test-phase2-ai-remediation.ts`: **`PASS` (8/8)**
  - `scripts/test-ai-infrastructure.ts`: **`PASS` (10/10)**
  - `scripts/test-gemini-timeout-fallback.ts`: **`PASS` (6/6)**
  - `scripts/test-ai-task-routing.ts`: **`PASS`**
  - `scripts/test-telegram-command-routing.ts`: **`PASS` (15/15)**
  - `scripts/test-blackbox-acceptance.ts`: **`PASS` (6/6 suites)**
  - `scripts/test-playbooks-toolbox-quality-gates.ts`: **`PASS` (10/10)**
  - `compile_applet`: **Build succeeded**
  - `lint_applet` (`tsc --noEmit && tsc --noEmit -p scripts/tsconfig.json`): **exit `0`**

### Telegram Rich Messages Assessment & Architecture Plan (Roadmap Placement: Phase 5/7 Experience Batch — NO 8th Phase)

- **Verified installed library (`node_modules/grammy/package.json` & `@grammyjs/types`):**
  - `grammy`: **`1.48.1`** (declared `^1.46.0` in `package.json`)
  - `@grammyjs/types`: **`5.2.0`**
- **Verified native Bot API methods supported (`@grammyjs/types/rich.d.ts`, `methods.d.ts`):**
  - `sendRichMessage(chat_id, rich_message, other, signal)` — persistent rich message delivery.
  - `sendRichMessageDraft(chat_id, draft_id, rich_message, other, signal)` — ephemeral 30-second streaming preview (requires final `sendRichMessage`).
  - `sendRichMessageEphemeralForCallback(...)` — callback-scoped ephemeral rich response.
  - `sendMessageDraft(chat_id, draft_id, text, other, signal)` — plain streaming preview draft.
  - `editMessageText(chat_id, message_id, text_or_rich_message, ...)` — supports editing with rich message payload.
  - `sendChecklist(business_connection_id, chat_id, checklist, ...)` — **caveat: requires `business_connection_id`**, NOT usable in ordinary private owner chats without Telegram Business connection!
- **Verified limits & formatting capabilities:**
  - Limits: **32,768 UTF-8 chars**, **500 blocks**, **16 nesting levels**, **50 media attachments**, **20 table columns**.
  - Formatting: `h1`–`h6`, bold/italic/underline/strike/mark/sub/sup/spoiler, inline & fenced code, links/email/tel/mentions/hashtags, `tg://emoji?id=...`, `tg://time?unix=...&format=...`, LaTeX math (`$...$`, `$$...$$`, ```` ```math ````), ordered/unordered/nested/task lists (`- [ ]` / `- [x]`), tables, block quotes, `<details><summary>` expandable blocks, `<aside>` pull quotes, `<tg-collage>`, `<tg-slideshow>`, `<tg-map>`, `<tg-button>` / `<tg-button-row>` (url, callback_data, copy_text, web_app, etc.).
- **Implementation architecture plan (do NOT create an 8th phase; place under Phase 5/7 Telegram presentation layer after Phase 2 acceptance):**
  1. Introduce a thin `src/telegram/rich-formatter.ts` adapter producing `RichMessage` payloads with safe HTML/Markdown escaping, chunking under 32,768 UTF-8 chars, and **mandatory automatic fallback to plain text** on any Telegram API rejection or unsupported-client error.
  2. Roll out incrementally: `/ai` status report (`<details>` per key pool + table of model statuses) → daily news briefs (`h2`, source tables, expandable summaries) → `/remind list` (task-list styling, NOT `sendChecklist`) → document/research answers with citations.
  3. Preserve owner-chat authorization, `delivery_status` persistence (`delivered` / `unknown` / `failed`), and plain-text parity in offline tests.

### Dependency-Aware Plan for Future Phases (Phases 3–7, Preserving Exact 7-Phase Roadmap)

1. **Before Phase 3:** Close or explicitly track remaining Phase 2 items (`I-09` parameter/time-window preservation, live Gemini 4-key & OpenRouter free probes, disposable DB ledger check).
2. **Phase 3 (Context & Conversation State):** Depends on Phase 2 AI contract stability; implements PostgreSQL-persisted, expiring, owner-bound pending clarification (`C-03`–`C-05`) and completes `C-01`, `C-02`, `C-07`.
3. **Phase 4 (Reminders):** Depends on Phase 3 context continuity; fixes multi-reminder deterministic parsing defect (`P1-D07` / `N-03`), verifies stale reminder snapshot checks (`N-04`), and tests isolated DB reminder lifecycle.
4. **Phase 5 (Playbook Architecture):** Depends on Phases 2–4 stable contracts; turns Markdown playbooks into enforced runtime contracts (`N-08` / `NEW-07`), validates duplicate intent precedence (`L-02` / `P-13`), replaces static capability allowlist (`P-08` / `L-03`), and verifies durable execution tracking (`P-11`, `P-14`).
5. **Phase 6 (Independent Verification):** Depends on Phases 2–5 implementations (plus disposable `PIOS_TEST_DATABASE_URL` and Node `24.x` `NEW-02`); hardens offline test isolation (`P1-D10`, `P1-D11`), adds non-overwriting eval flags (`E-01`), and runs full independent adversarial verification (including deferred Phase 1 defects `P1-D01`–`P1-D08`, `P1-D13`, `P1-D14`).
6. **Phase 7 (Security & Operational Reliability):** Owner token rotation (`OPS-01`), redacted bot/runner error logs (`OPS-02`), migration journal reconciliation (`OPS-03`), DB hygiene (`OPS-04`), Resend 401 (`OPS-05`), live Telegram acceptance (`OPS-07`), `/health/db` hardening & backup rehearsal (`OPS-08`), plus optional Telegram Rich Messages presentation layer.

### Ready-to-Use Future Prompts (All 6)

#### Prompt 1 — Phase 3: Repair Context and Conversation State
```
# PIOS Phase 3: Repair Context and Conversation State

Read AGENTS.md, senior-backend-engineering skill/SKILL.md (and supporting standards/workflows), HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md first.

Scope: Phase 3 only (C-01 to C-07). Preserve the 7-phase roadmap, all original issue IDs, Phase 1 deferred defects, unconditional OpenRouter free-only policy, owner-chat restrictions, Telegram deduplication, and timezone behavior.
Tasks:
1. Implement PostgreSQL-persisted, typed pending-clarification state bound strictly to owner chatId with TTL expiry (C-03, C-04, C-05).
2. Ensure follow-up document and reminder references resolve safely against canonical active records without guessing (C-01, C-02, C-07), preserving explicit reply precedence (C-06).
3. Add offline unit/adversarial tests (0 outbound HTTP) and isolated DB tests if PIOS_TEST_DATABASE_URL is provisioned.
4. Update HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md. Do not execute Git commands, edit .env, print secrets, contact live APIs, or start Phase 4.
```

#### Prompt 2 — Phase 4: Repair Reminders
```
# PIOS Phase 4: Repair Reminders

Read AGENTS.md, senior-backend-engineering skill/SKILL.md, HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md first.

Scope: Phase 4 only (P1-D07 / N-03, I-08, N-04, NEW-04). Preserve the 7-phase roadmap, all issue IDs, unconditional OpenRouter free-only policy, owner restrictions, confirmation rules, and timezone behavior.
Tasks:
1. Fix the multi-reminder deterministic parsing bug (P1-D07 / N-03: "Cancel reminder 1 and reminder 2." must clarify with needsClarification=true instead of falling back to extractReminderQuery).
2. Harden reminder reference preservation (I-08) and exact id/title/status/ISO dueAt snapshot revalidation before mutation (N-04), including Unicode-corrupted UUID handling if relevant (P1-D13).
3. Add targeted offline regression tests (0 outbound HTTP) and isolated DB reminder lifecycle tests only if PIOS_TEST_DATABASE_URL is provisioned.
4. Update HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md. Do not execute Git commands, edit .env, print secrets, contact live APIs, or start Phase 5.
```

#### Prompt 3 — Phase 5: Enforce Playbook Architecture
```
# PIOS Phase 5: Enforce Playbook Architecture

Read AGENTS.md, senior-backend-engineering skill/SKILL.md, HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md first.

Scope: Phase 5 only (N-08 / NEW-07, P-01 to P-14, L-01 to L-04, NEW-05, NEW-06). Preserve the 7-phase roadmap, all issue IDs, active playbook aiRequirements, and unconditional OpenRouter free-only policy.
Tasks:
1. Reconcile Markdown playbooks with executable runtime contracts or clearly separate code-enforced specs from documentation (N-08 / NEW-07).
2. Replace the static destructive capability allowlist with an authoritative runtime capability manifest check (P-08 / L-03) and enforce unique or explicitly ordered active intent routing precedence (L-02 / P-13).
3. Verify durable execution tracking (P-11, P-14) and fail-closed loader behavior on shared /confirm paths (P-06, P-12, NEW-05, NEW-06).
4. Run offline tests + typecheck + build (0 outbound HTTP). Update HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md. Do not run Git, touch .env, print secrets, or start Phase 6.
```

#### Prompt 4 — Phase 6: Rebuild Independent Verification
```
# PIOS Phase 6: Rebuild Independent Verification

Read AGENTS.md, senior-backend-engineering skill/SKILL.md, HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md first.

Scope: Phase 6 only (E-01 to E-06, P1-D10, P1-D11, NEW-01, NEW-02, plus re-verification readiness for deferred Phase 1 defects P1-D01..P1-D08, P1-D13, P1-D14). Preserve the 7-phase roadmap and all issue IDs.
Tasks:
1. Harden scripts/offline-test-env.ts to clear Telegram/Resend/OpenRouter/spend-cap env vars and block/assert zero outbound calls across undici, http, https, net, and dns (P1-D10).
2. Audit and guard the 19 unisolated scripts/test-*.ts files cleanly (P1-D11).
3. Add non-overwriting output-path and dry-run flags to eval scripts so eval/reports/* are never overwritten unintentionally (E-01), plus unmatched-fallback metrics (E-03).
4. Execute full offline suite and document exact Node runtime gaps (NEW-02) and disposable DB blockers (PIOS_TEST_DATABASE_URL). Update HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md. Do not run Git, edit .env, print secrets, or touch eval/reports/*.
```

#### Prompt 5 — Phase 7: Security and Operational Reliability
```
# PIOS Phase 7: Security and Operational Reliability

Read AGENTS.md, senior-backend-engineering skill/SKILL.md, HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md first.

Scope: Phase 7 only (OPS-01 to OPS-05, OPS-07, OPS-08, N-10, N-11, P1-D12). Preserve the 7-phase roadmap and all issue IDs.
Tasks:
1. Add sanitized/redacted error logging in Telegram bot/runner error handlers (OPS-02) and remove internal error detail from unauthenticated /health/db responses (OPS-08).
2. Add concurrent/duplicate destructive Telegram message tests (N-11) and DB/provider fault-injection coverage (N-10).
3. Document owner-required operational runbooks for Telegram token rotation (OPS-01), Drizzle migration journal reconciliation (OPS-03), legacy DB cleanup (OPS-04), Resend 401 verification (OPS-05), and bounded live Telegram acceptance replay (OPS-07). Never execute destructive SQL or expose credentials.
4. Run offline tests + typecheck + build. Update HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md. Do not run Git or modify .env.
```

#### Prompt 6 — Telegram Rich Messages Implementation (Experience Layer within Phase 5/7)
```
# PIOS: Implement Telegram Rich Messages Presentation Layer

Read AGENTS.md, senior-backend-engineering skill/SKILL.md, HANDOVER.md (Telegram Rich Messages Assessment), CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md first.

Scope: Reusable Telegram presentation layer (grammy 1.48.1 / @grammyjs/types 5.2.0) — do NOT create an 8th remediation phase and do NOT change safety/confirmation semantics or OpenRouter free-only rules.
Tasks:
1. Create src/telegram/rich-formatter.ts producing valid RichMessage payloads respecting Telegram limits (32,768 UTF-8 chars, 500 blocks, 16 nesting levels, 50 media, 20 table cols) with strict escaping and mandatory automatic plain-text fallback on delivery failure.
2. Do NOT use sendChecklist for private owner chats (requires business_connection_id); use rich Markdown task-list formatting instead.
3. Roll out progressively: /ai status report, daily news brief, /remind list, and document/research answers while preserving owner authorization and accurate delivery_status tracking.
4. Optionally add sendRichMessageDraft streaming previews for long answers with guaranteed final sendRichMessage persistence.
5. Add offline tests covering rich payload generation, size-limit chunking, escaping, plain-text fallback, and unauthorized-chat blocking (0 outbound HTTP). Update HANDOVER.md, CHANGELOG.md, and PIOS_REMEDIATION_ISSUE_TRACKER.md. Do not run Git, edit .env, print secrets, or call live Telegram.
```

## Phase 2: Gemini & OpenRouter Critical Remediation — 2026-12-30

- **Status:** **Implemented and verified offline (mocked HTTP only)**; live Gemini/OpenRouter calls, live DB ledger/spend-cap persistence, and Node `24.x` remain **NOT VERIFIED**. **Phase 3 not started**, no Git commands executed, `.env` and `eval/reports/*` untouched, zero secrets printed, zero live API calls, zero shared DB mutations.
- **Runtime limitation:** Node `v22.24.0` / npm `10.9.9` (`package.json` declares `24.x` / `11.x`); `PIOS_TEST_DATABASE_URL` is unset.
- **Reconciliation of prior slot-4 note:** Earlier `HANDOVER.md` notes described `GEMINI_API_KEY_1..3` + `GEMINI_API_KEY1` (or `GEMINI_API_KEY_1..4`). Current `src/config.ts` and `src/ai/gemini-keys.ts` now implement the exact required 4-slot mapping with generic `GEMINI_API_KEY` ignored (`"GEMINI_API_KEY" in config === false`):
  - `gemini-key-1` <- `GEMINI_API_KEY1` (default pool `gemini-pool-1`)
  - `gemini-key-2` <- `GEMINI_API_KEY_2` (default pool `gemini-pool-2`)
  - `gemini-key-3` <- `GEMINI_API_KEY_1` (default pool `gemini-pool-3`)
  - `gemini-key-4` <- `GEMINI_API_KEY_3` (default pool `gemini-pool-4`)
- **Remediation implemented (12 source files, 7 script/test files):**
  - **Config & Key Manager (`src/config.ts`, `src/ai/gemini-keys.ts`):** Exact 4-key mapping, generic `GEMINI_API_KEY` stripped from exported `config`, distinct default pools `gemini-pool-1..4` (explicit `GEMINI_KEY_*_QUOTA_POOL` overrides preserved), duplicate raw key detection (`detectDuplicateKeySlots()`), `getFirstConfiguredGeminiKey()`, auth quarantine propagation across duplicate raw keys, and cooling-key pool deduplication (`seenPools`).
  - **Fail-Closed Paid Policy & Spend Cap (`src/ai/ai-policy.ts`, `src/ai/model-registry.ts`, `src/ai/openrouter-provider.ts`, `src/ai/orchestrator.ts`):** `AI_ALLOW_PAID_MODELS=false` cannot be overridden by `allowPaid: true`; omitted `allowPaid` cannot bypass; unregistered `:free` IDs rejected (`meta?.costTier === "free"` only); `AI_MAX_DAILY_COST_USD=0` blocks paid spend (not unlimited); positive cap enforced centrally in both orchestrator and `openRouterProvider.generate()`; explicit `null` `estimatedCostUsd` falls back to `estimateCostUsd()`.
  - **Playground Auth (`src/playground/playground-routes.ts`):** Unset `PLAYGROUND_ACCESS_TOKEN` fails closed with HTTP `503` (never public); missing/wrong token returns `401`; valid Bearer token allowed; disabled returns `404`; tokens never echoed.
  - **Fallback, Structured Output & Cleanup (`src/ai/gemini-provider.ts`, `src/ai/openrouter-provider.ts`, `src/ai/ai-provider.ts`, `src/ai/orchestrator.ts`, `src/ai/count-model-requests.ts`, `src/ai/available-gemini-models.ts`, `src/intelligence/interaction/system-introspection.ts`):** Non-auth Gemini HTTP `400`/4xx mapped to `ModelUnavailableError(..., false, { statusCode })` so fallback continues to OpenRouter; `requireStructuredOutput: Boolean(request.jsonSchema)` enforced across legacy, `strictSingleModel`, `getOrchestratedCandidates()`, and `options.registeredModels` (excluding `google/gemma-4-31b-it:free` and `google/gemma-4-26b-a4b-it:free`); cross-request OpenRouter health/quarantine map (`30m` auth TTL, `15m` credits/free-quota TTL, cleared on success/expiry); in-memory pool-aware RPM & daily counters (zero DB schema changes); Gemini decoupled from DB model-level `filterModelsWithRoom()` and global `markModelRateLimited()`; `totalTimeoutMs` overall deadline (`60_000` ms default) clamping per-attempt timeout while preserving `30_000` ms default; retry sleep skipped when `timeoutMs <= RETRY_DELAY_MS` (`1_500` ms); `gemini-3.5-flash` marked `catalogOnly: true`; case-insensitive trimmed `getRegisteredModel()`; `AIza`/`sk-or-`/`Bearer` redaction in `gemini-provider.ts`; `!text.trim()` check on both providers; `available-gemini-models.ts` marked legacy compatibility module; `system-introspection.ts` reports all 17 `MODEL_REGISTRY` models with `catalogOnly` + quota-pool duplicates (preserving `Configured catalog:` label).
  - **Scripts & Tests:** Updated `scripts/ask-gemini-one-question.ts` & `scripts/list-gemini-models-for-my-key.ts` to the exact 4 env var names (`P1-D12`); added `fetchTrap.reinstall()` and explicit dummy API key in `scripts/test-gemini-timeout-fallback.ts` (`P1-D09`); updated `scripts/test-ai-infrastructure.ts`, `scripts/test-phase1-audit-remediation.ts`, `scripts/test-phase1-targeted-remediation.ts`; created `scripts/test-phase2-ai-remediation.ts` (8 offline tests).
- **Offline verification results (all exit `0`, `0` outbound HTTP requests):**
  - `scripts/test-phase2-ai-remediation.ts`: **`PASS` (8/8)**
  - `scripts/test-ai-infrastructure.ts`: **`PASS` (10/10)**
  - `scripts/test-gemini-timeout-fallback.ts`: **`PASS` (6/6)**
  - `scripts/test-ai-task-routing.ts`: **`PASS`**
  - `scripts/test-phase1-audit-remediation.ts`: **`PASS` (8/8)**
  - `scripts/test-phase1-targeted-remediation.ts`: **`PASS` (11/11)**
  - `scripts/test-blackbox-acceptance.ts`: **`PASS` (6/6 suites)**
- **Exact continuation point:**
  1. Finalize Phase 2 live verification when authorized (live Gemini 4-key rotation/fallback, live OpenRouter free/structured-output probe, live Playground `503`/`401`/`200` check).
  2. Provision disposable `PIOS_TEST_DATABASE_URL` to verify live DB ledger & daily spend-cap persistence (and deferred Phase 1 DB confirmation tests).
  3. Complete remaining Phase 2 items (`I-09` parameter/time-window preservation, live AI-first v2 evaluation) before starting Phase 3.

## Central Issues & Verification Register Consolidation — 2026-12-30

- **Status:** Documentation-only task completed; **no source, test, config, `.env`, or `eval/reports/*` files modified**, no Git commands executed, no live external calls made, **Phase 2 not started**.
- **Administrative decision:** **Phase 1: Accepted with Deferred Defects.** Latest Second Independent Adversarial Verification Audit returned **`FAIL`** (9 `CONFIRM <uuid>` bypasses `BYP-1`–`BYP-9`, `U1`–`U6`, `R12-DET`, isolation/diagnostic/casing findings). All 85 documented issues and 15 test groups are consolidated in [PIOS_REMEDIATION_ISSUE_TRACKER.md](PIOS_REMEDIATION_ISSUE_TRACKER.md).
- **Exact continuation point:** Superseded by Phase 2 Gemini & OpenRouter Critical Remediation above.

## Phase 1 Post-Audit Safety Fixes & Offline Test Isolation — 2026-12-29

- **Status:** **Implemented, awaiting independent Phase 1 verification** (NOT marked verified; Phase 2 NOT started; no Git commands executed; `.env` untouched; zero secrets printed).
- **Runtime limitation:** Node `v22.24.0` (declared target `24.x` unavailable in container).
- **Fixed defects:**
  1. Curly apostrophes (`\u2018`/`\u2019`/`\u2032`/`\u02BC`) normalized before safety/intent classification; `ACTION_NEGATION_RE` extended for `nobody` / `no one` / `no-one` directive negations while preserving unrelated relative-clause negations (`"Cancel reminder 1 for the meeting I didn't attend."`).
  2. Invisible Unicode handling expanded (soft hyphen `\u00AD`, variation selectors `\uFE00-\uFE0F` & `\u{E0100}-\u{E01EF}`, bidi controls, Hangul fillers, zero-width chars). `stripInvisibleUnicode()` preserves word boundaries between word chars (`did\u200Bnot` -> `did not`, `don\u00AD't` -> `don't`); dual-pass `collapseInvisibleUnicode()` catches intra-word obfuscations (`do\u200Bn't`) in fail-closed safety passes on `originalText` / `rawText`. `conversation-service.ts` extracts `confirmedToken` once with a strict UUID regex from `normalizedText` and reuses it across all 3 `consumeDestructiveConfirmation()` call sites.
  3. `EXPLANATORY_OPERATIONAL_RE` extended for `"if I were to ..."` and reversed `"If I ..., what would happen?"` conditionals; `SECONDARY_IMPERATIVE_AFTER_EXPLAIN_RE` expanded for stacked `please`/`also`/`just`/`now`/`then`/`actually`/`only`/`but`/`so` modifiers + `unsubscribe`. UUID-bearing hypotheticals stay fail-closed (`mixed_ambiguous`, zero tokens).
  4. `PRESERVATION_CLAUSE_RE`, `DESTRUCTIVE_CLAUSE_RE`, `splitOperationalClauses()`, and `compoundNegatedPositive` extended for `also`/`just`/`please`/`only`/`then`/`still`/`instead` modifiers so contradictory clauses fail closed (`mixed_ambiguous`).
  5. Offline test isolation hardened: `src/config.ts` skips `process.loadEnvFile()` when `PIOS_DISABLE_ENV_FILE=true`; new `scripts/offline-test-env.ts` clears all DB/AI/external env vars and provides `installNoExternalFetchTrap()`; removed `GEMINI_API_KEY1 = "test-ai-key"` from `scripts/test-adversarial-destructive-safety.ts`; added optional `aiEnabled?: boolean` on `ConversationDependencies` for stubbed AI-arbitration tests; updated all 12 offline test scripts.
- **Gemini slot configuration note:** Live server reports `geminiKeySlotsConfigured: 4` (slots 1–3 from `GEMINI_API_KEY_1..3` + slot 4 from distinct legacy `GEMINI_API_KEY1`; no `GEMINI_API_KEY_4` env var is present on the host, and generic `GEMINI_API_KEY` placeholder is ignored). Left `src/config.ts` key-slot resolution untouched to preserve all 4 active slots.
- **Verification:** `npm run test:safety` (**38/38**, `0 outbound HTTP requests`), `npm run test:reminders` (**6/6**), `npm run test:intelligence` (**59/59**), `npm test` (**7 suites**), `npm run test:blackbox` (**6 suites**), `scripts/test-ai-infrastructure.ts` (**10/10**), `npm run lint`, and `npm run build` all exited `0`.
- **Exact continuation point:**
  1. Run a fresh independent Phase 1 audit verifying the 5 remediation areas and zero-outbound-HTTP isolation.
  2. Provision a disposable isolated PostgreSQL DB (`PIOS_TEST_DATABASE_URL`) and run `PIOS_ALLOW_DB_TESTS=true PIOS_TEST_DATABASE_URL=... npm run test:confirmations:db` plus live DB atomic topic-watch snapshot/concurrency checks.
  3. Complete live owner-chat Telegram acceptance verification (and optionally migrate the 4th host secret from `GEMINI_API_KEY1` to `GEMINI_API_KEY_4` before removing the legacy slot-4 fallback in `src/config.ts`).
  4. Do NOT start Phase 2 until Phase 1 is independently verified.

## File-Based AI Policy Allowlist & `GEMINI_API_KEY_4` Env Cleanup — 2026-12-29

- **Status:** Implemented and verified (`geminiKeySlotsConfigured: 4`); **Phase 1 remains unverified** and **Phase 2 NOT started**; no Git commands executed; no secrets printed or modified.
- **Changes:**
  - Created `src/ai/ai-policy.ts` as the single non-secret source of truth for `AI_ALLOWED_PROVIDERS` (`gemini`, `openrouter`) and `AI_ALLOWED_MODELS` (all 17 registered models; paid OpenRouter models remain blocked unless `AI_ALLOW_PAID_MODELS=true`).
  - Updated `src/config.ts` to import allowlists directly from `src/ai/ai-policy.ts` instead of stale host-injected `AI_ALLOWED_PROVIDERS` / `AI_ALLOWED_MODELS` env vars, and removed `GEMINI_API_KEY_4` and `GEMINI_KEY_4_QUOTA_POOL` from `envSchema` and `.env.example`.
  - Updated `src/ai/gemini-keys.ts` (`envName` fallback `"GEMINI_API_KEY1"`), `src/ai/model-registry.ts` (rejection messages reference `src/ai/ai-policy.ts`), and `scripts/test-ai-infrastructure.ts` (allowlist assertions).
- **Important env-var note:** On the running server, the 4 real distinct Gemini keys are stored under `GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`, and `GEMINI_API_KEY1` (there is no `GEMINI_API_KEY_4` or `GEMINI_KEY_4_QUOTA_POOL` env var, and `GEMINI_API_KEY` is AI Studio's ignored placeholder). All 4 continue to load automatically (`geminiKeySlotsConfigured: 4`).
- **Verification:** `scripts/test-ai-infrastructure.ts` passed **10/10** with stale `AI_ALLOWED_PROVIDERS` / `AI_ALLOWED_MODELS` injected, and candidate resolution returned Gemini models first with `providers: ["gemini", "openrouter"]` and `modelCount: 17`.

## Four-Slot Gemini API Key Wiring & Allowlist Diagnostics — 2026-12-29

- **Status:** Implemented and verified live (`geminiKeySlotsConfigured: 4`); **Phase 1 remains unverified** and **Phase 2 NOT started**; no Git commands executed; no secrets printed or modified.
- **Root cause fixed:** The running server receives 4 distinct real Gemini keys (`GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`, and legacy `GEMINI_API_KEY1`; `GEMINI_API_KEY` is AI Studio's placeholder and is ignored). Previously `GEMINI_API_KEY_1` shadowed `GEMINI_API_KEY1`, dropping the 4th key.
- **Changes:**
  - `src/config.ts`: Added `GEMINI_API_KEY_4` and `GEMINI_KEY_4_QUOTA_POOL` (default `"gemini-legacy-pool"`), distinct slot-4 resolution across `GEMINI_API_KEY_4` / `GEMINI_API_KEY1` / `GEMINI_API_KEY`, `geminiKey4` in `isGeminiConfigured`, and a startup warning when `AI_ALLOWED_PROVIDERS` excludes `"gemini"`.
  - `src/ai/gemini-keys.ts`: Added `"gemini-key-4"` to `GeminiKeySlot` and `getGeminiKeySlots()` (and updated JSDoc to 4 slots).
  - `.env.example` & `scripts/test-ai-infrastructure.ts`: Documented slot 4 env vars and updated Gemini slot manager test coverage to 4 keys.
- **Verification:**
  - `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true npx tsx scripts/test-ai-infrastructure.ts`: exit `0` (**10 passed**).
  - Synthetic slot-4 resolution check: 4 distinct keys populate `GEMINI_KEY_4_SOURCE="GEMINI_API_KEY1"` (`gemini-legacy-pool`); single legacy `GEMINI_API_KEY1` leaves `GEMINI_API_KEY_4=""`.
  - `GET http://127.0.0.1:3000/` after restart: `"gemini":"configured","geminiKeySlotsConfigured":4,"openrouter":"configured","playground":"enabled"`.
- **Remaining external configuration requirement:** The host runtime injects `AI_ALLOWED_PROVIDERS` (missing `"gemini"`) and `AI_ALLOWED_MODELS` (OpenRouter `:free` models only, missing `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.5-flash`, `gemini-helium`, `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-hydrogen`). Allowlists were NOT bypassed; Gemini models will remain skipped in orchestrated routing until `"gemini"` and the desired Gemini model IDs are added or those env vars are cleared.

## OpenRouter Failover, Diagnostics & Cooldown Remediation — 2026-12-29

- **Resolved errors:** `openrouter/z-ai/glm-5.3:free`, `openrouter/openrouter/free`, `openrouter/google/gemma-4-31b-it:free` rate-limited (`Provider returned error`) and `openrouter/liquid/lfm-3-1.7b:free` timeout (`timeout after 3000ms`).
- **Root causes fixed:**
  1. `src/ai/openrouter-provider.ts` sent `provider.allow_fallbacks: false`, blocking OpenRouter from trying backup free hosts on transient `429`; replaced with `allow_fallbacks: true` + `max_price: { prompt: 0, completion: 0 }` (plus omitting `require_parameters: true` on `openrouter/free` when no `jsonSchema` is supplied).
  2. `src/ai/openrouter-provider.ts` dropped `body.error.metadata.provider_name` / `metadata.raw` and `x-ratelimit-reset`, hiding upstream causes and `free-models-per-day` daily limits, and threw unhandled `Error` on HTTP 400 (aborting fallback).
  3. `src/ai/orchestrator.ts` lacked in-memory OpenRouter 429 cooldowns and account-level key-scope short-circuiting (`401`/`402`/`free-models-per-day`).
  4. Expanded `src/ai/model-registry.ts` with 4 additional live-verified `$0/$0` OpenRouter models (`nvidia/nemotron-3.5-super-vl:free`, `google/gemma-4-26b-a4b-it:free`, `particle-ai/particle-1:free`, `prime-intellect/intellect-4:free`) across task fallback lists.
  5. Increased default AI request timeout to `30_000` ms across `src/config.ts`, `src/ai/openrouter-provider.ts`, `src/ai/gemini-provider.ts`, and `src/playground/playground-routes.ts` (UI synced to `policy.defaultTimeoutMs`), and clamped any `AI_REQUEST_TIMEOUT_MS < 10_000` up to `30_000` ms with a startup warning in `src/config.ts`.
- **Live verification & findings:**
  - `GET http://127.0.0.1:3000/` confirms `openrouter: "configured"`, `geminiKeySlotsConfigured: 3`, and `playground: "enabled"` (`401` without `PLAYGROUND_ACCESS_TOKEN`).
  - Inspecting the running server process environment (names/non-secret AI vars only) confirmed `AI_REQUEST_TIMEOUT_MS=3000` is injected directly into the running server process (absent from `.env` and reported absent from the Secrets UI) alongside `AI_ALLOWED_PROVIDERS=openrouter,nvidia,google,z-ai,prime-intellect,particle-ai,recursive,liquid,scaledown` (which excludes `gemini`).
  - Clamping `< 10_000` → `30_000` in `src/config.ts` immediately fixes the running server's effective timeout to `30_000` ms without breaking custom timeouts `>= 10_000` ms or per-request test timeouts.
  - Note: earlier run of `scripts/test-ai-infrastructure.ts` without `PIOS_DISABLE_DB_PERSISTENCE=true` recorded mock rows in `ai_request_usage`; always run it with `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true`.

## Phase 1 Targeted Remediation & Brave Search Removal — 2026-12-29

### Status & scope
- **Phase 1 status:** **Implemented, awaiting independent Phase 1 verification** (NOT verified; Phase 2 NOT started).
- **Git state:** No Git commands executed; no commit created.
- **Runtime limitation:** Executed on Node `v22.24.0` (declared target `24.x` unavailable in container).
- **Database safety:** Zero writes to shared `neondb`. `npm run test:confirmations:db` refused to run against non-disposable `DATABASE_URL` (`test-db-guard.ts`, exit `1`). No disposable isolated PostgreSQL database (`PIOS_TEST_DATABASE_URL`) is provisioned in this environment; live/disposable DB integration tests remain pending isolated DB provisioning (SQL `DELETE` predicates verified offline via Drizzle `PgDialect`).
- **Credentials & `.env`:** `.env` was not modified (verified no `BRAVE` entry exists). Zero secrets/keys printed.
- **Test-isolation observation on pre-existing suites:** `scripts/test-blackbox-acceptance.ts` and `scripts/test-layer11-reminders-retention.ts` only clear legacy `GEMINI_API_KEY1=""`, so when `.env` defines `GEMINI_API_KEY`, invoking them without `GEMINI_API_KEY="" GEMINI_API_KEY_1=""` triggers live Gemini API calls (causing non-deterministic intent drift on `test:blackbox:372` and `test:reminders:145`). With `GEMINI_API_KEY="" GEMINI_API_KEY_1=""`, all suites pass deterministically (`6/6`, `59/59`, and `6/6`).

### Exact continuation point
1. Conduct an independent Phase 1 audit verifying Defects 1–6 and Brave Search removal cleanly end-to-end.
2. Provision an isolated disposable PostgreSQL database (`PIOS_TEST_DATABASE_URL`) and run `PIOS_ALLOW_DB_TESTS=true PIOS_TEST_DATABASE_URL=... npm run test:confirmations:db` plus live DB atomic topic-watch concurrency/snapshot checks.
3. Run controlled owner-facing live Telegram verification for past-tense negations, zero-width obfuscated text, multi-UUID deletion prompts, `"What would happen if..."` questions, `/watch remove <id>`, and `/remind cancel`.
4. Do NOT begin Phase 2 until Phase 1 is independently verified.

## Scheduler Due-Feed Failure Fix (NITDA) — 2026-12-29

- **Resolved:** `[scheduler] checked 10 due feeds (1 failed)`. Root cause was `NITDA` still configured as `rss_atom` on `https://nitda.gov.ng/feed/` (which redirects to HTML `https://nitda.gov.ng/media/news`).
- **Applied:** Enhanced `src/news/parse-html-index.ts` (`<time datetime>` `publishedAt` parsing + substantive summary filtering), added failed-feed detail logging in `src/scheduler/handlers.ts`, added `scripts/fix-nitda-news-source.ts`, and updated the `NITDA` row in PostgreSQL `news_sources` to `static_html_index` (`https://nitda.gov.ng/media/news`).
- **Verified:** Live `checkSource(NITDA)` returned `{ outcome: 'ok', found: 23, added: 23 }`, and all 10 enabled rows in `news_sources` show `consecutiveFailures = 0` and `lastError = null`.

## Complete AI Infrastructure Upgrade — 2026-12-28

### Status & scope
- **AI Infrastructure Upgrade:** Implemented, built, and tested against offline suites, live Gemini API (slot 1), live OpenRouter public catalogue, and live PostgreSQL (`ai_request_usage` + isolated synthetic Phase 1 safety check).
- **Phase 1 status:** Remains **Implemented, awaiting full verification** (live PostgreSQL reminder/confirmation safety 7/7 passed with exact cleanup; document/watch live DB checks and live Telegram acceptance remain outstanding; Phase 2 NOT started).
- **Git state:** No Git commands executed; no commit created.
- **Runtime limitation:** Node `v22.24.0` observed (declared target `24.x`).
- **Missing credentials (reported honestly as NOT VERIFIED):** `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`, and `OPENROUTER_API_KEY` are NOT configured in `.env`. Do not claim live 3-key rotation or live OpenRouter generation until keys are added.

### Live findings to act on next
- **`gemini-3.5-flash-lite`** is the clear primary routine & intent-understanding model (8/8 live eval pass, median ~1.3s).
- **`gemini-helium`** works end-to-end (including playground + DB ledger persistence), with 3/3 completed intent evals accurate, but hit 30s timeouts on 5/8 calls — keep as secondary/fallback rather than primary.
- **`gemini-4-hydrogen`** is present in the live Gemini catalogue but timed out at 25s (smoke) and 30s (playground) — keep registered/selectable, do NOT make primary until upstream latency stabilizes.
- **`gemini-3.5-flash` & `gemini-3.6-flash`** returned HTTP 429 quota exceeded; **`gemini-3.8-flash`** timed out at 25s.
- **Security hardening applied during verification:** Added defense-in-depth secret redaction (`sanitizeAuthMessage`) in `src/ai/gemini-keys.ts` after `test-ai-infrastructure.ts` caught unredacted test keys passed directly into `recordGeminiKeyAuthError()`.

### Exact continuation point
1. Optionally add `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3` (separate Google Cloud projects if separate quota pools are desired) and `OPENROUTER_API_KEY` to `.env`, then rerun live rotation & OpenRouter generation checks.
2. Complete live PostgreSQL verification for `documents` and `topic_watchers` (reminders + confirmations passed 7/7 in `scripts/verify-phase1-live-db.ts`) and live Telegram owner acceptance testing.
3. Revisit `analyzeOperationalSafety` ordinal/query preservation (`"Don't touch the first reminder, but remove the second."`, `"Leave the other reminders alone. Only cancel the one about my meeting."`) — currently both fail closed to clarification (`mixed_ambiguous`), which is safe; decide whether to keep fail-closed or allow AI-validated resolution behind confirmation.
4. Keep Phase 1 open until verified; do not start Phase 2.

## Phase 1 Critical Follow-up Remediation — 2026-12-28

### Status & scope
- **Phase 1 status:** **Implemented, awaiting independent verification** (NOT verified; Phase 2 NOT started).
- **Git state:** No Git commands executed; no commit created.
- **Runtime limitation:** Node `v22.24.0` observed (declared target `24.x`; Node 24 unavailable in container).
- **Database safety:** No database modifications; `npm run test:db` was not run against shared `neondb`. No disposable isolated PostgreSQL database is available.
- **External APIs:** Zero live Telegram, Gemini, or email calls; `GEMINI_API_KEY=""` and `GEMINI_API_KEY1=""` passed for offline runs.
- **Unrelated files preserved:** `src/ai/gemini-provider.ts`, `src/ai/ask-ai-with-fallback.ts`, and `scripts/test-gemini-timeout-fallback.ts` were untouched.

### Files changed in this batch
- `src/intelligence/interaction/intent-resolver.ts` (`MAX_CONVERSATION_INPUT_CHARS = 4000`, `extractAllReminderPositions`, fail-closed `extractReminderPosition`, clause-based `scoped_exclusion` / `mixed_ambiguous`, expanded `EXPLANATORY_OPERATIONAL_RE` + `SECONDARY_IMPERATIVE_AFTER_EXPLAIN_RE`, input-length guard)
- `src/ai/language-understanding.ts` (scoped-exclusion `excludedPositions` enforcement in `arbitrateDestructiveInterpretations`)
- `src/safety/destructive-confirmations.ts` (required `id` in `doesTopicWatchSnapshotMatch`; strict `buildDocumentSnapshot` / `doesDocumentSnapshotMatch` and `buildReminderSnapshot` / `doesReminderSnapshotMatch`)
- `src/intelligence/interaction/conversation-service.ts` (top-of-handler `MAX_CONVERSATION_INPUT_CHARS` rejection, all `scopedExcludedReminderPositions` validated with `limit: 50` and plural preservation notes, strict document/reminder snapshot checks)
- `src/telegram/bot.ts` (`/docdelete` and `/remind cancel` use strict snapshot builders and fail closed)
- `scripts/test-adversarial-destructive-safety.ts` (completed 5 `getStoredDocumentById` mocks with `sha256` and `sizeBytes`)
- `scripts/test-phase1-critical-followup.ts` (new 5-test independent offline adversarial suite)
- `CHANGELOG.md`, `HANDOVER.md`, `PIOS_REMEDIATION_ISSUE_TRACKER.md`, `docs/23-development-status.md`

### Verification evidence (Node `v22.24.0`, offline/in-memory)
- `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true DATABASE_URL="" GEMINI_API_KEY1="" GEMINI_API_KEY="" npx tsx scripts/test-phase1-critical-followup.ts`: exit `0` (5 passed)
- `npm run test:safety`: exit `0` (22 passed)
- `npm run test:reminders`: exit `0` (6 passed)
- `npm run test:intelligence`: exit `0` (59 passed: 19 + 24 + 10 + 6)
- `npm run typecheck`: exit `0`
- `npm run typecheck:scripts`: exit `0`
- `npm run lint`: exit `0`
- `npm test`: exit `0` (7 suites passed)
- `npm run test:blackbox`: exit `0` (6 suites passed)
- `npm run build`: exit `0`

### Note on test fix during verification
- Initial run of `scripts/test-phase1-critical-followup.ts` exited `1` at line 209 because `GEMINI_API_KEY1=""` disabled `isGeminiConfigured`, so `handleConversationMessage` ran in deterministic mode (targeting reminder #2 safely) without calling the AI stub. Updated step 3 to exercise AI disagreement directly via `arbitrateDestructiveInterpretations()` while keeping `GEMINI_API_KEY=""` and `GEMINI_API_KEY1=""`; re-run exited `0` (5/5 passed).

### Exact continuation point
1. Run independent Phase 1 verification against a disposable isolated PostgreSQL database (separate from shared `neondb`) on Node `24.x`.
2. Complete owner-approved live Telegram acceptance testing for the 4 fixed defect groups (leading keep clauses, oversized messages, explanatory questions, complete confirmation snapshots).
3. Keep Phase 1 open until verified; do not start Phase 2.

## Gemini timeout fast-failover fix — 2026-12-28

### Summary
- Addressed `[ai] gemini-3.8-flash failed: gemini-3.8-flash: network error or timeout (The operation was aborted due to timeout)`.
- Files changed: `src/ai/gemini-provider.ts`, `src/ai/ask-ai-with-fallback.ts`, `scripts/test-gemini-timeout-fallback.ts`, `CHANGELOG.md`, `HANDOVER.md`.
- Kept `src/ai/available-gemini-models.ts` model routing unchanged (`brief_selection` and `document_analysis` contracts preserved).
- Verified offline via `scripts/test-gemini-timeout-fallback.ts`, `npm test`, `compile_applet`, and `lint_applet` (Node `v22.24.0`). No live Gemini, Telegram, or PostgreSQL calls were made.
- Note: Phase 1 remediation status remains unchanged (do not mark Phase 1 verified; do not start Phase 2).

## Phase 1 Final Remediation Batch handover — 2026-12-28

### Status & scope
- **Phase 1 status:** **Implemented, awaiting independent verification**. Must not be marked verified or production-ready.
- **Git state:** Git commands were prohibited for this batch; no commit was created and no commit hash is claimed.
- **Runtime limitation:** Executed on Node `v22.24.0` (no `nvm` or Node 24 in container); `.nvmrc` and `package.json` remain unchanged targeting Node `24.x`.
- **Database safety:** Zero database writes and zero connections to `neondb`. `scripts/test-confirmation-persistence-db.ts` no longer self-authorises `neondb` and fails closed when env guard vars are absent. Live/disposable PostgreSQL rerun is **Not tested / Blocked** until an isolated disposable DB is provisioned.
- **External APIs:** Zero live Telegram, Gemini, or email calls made; AI calls stubbed in tests.

### Files changed in this batch
- `src/intelligence/interaction/intent-resolver.ts` (Defects A, B + `removeWatchMatch` punctuation order fix)
- `src/ai/language-understanding.ts` (Defects A, B, D)
- `src/safety/destructive-confirmations.ts` (Defects C, E)
- `src/intelligence/interaction/conversation-service.ts` (Defects A, B, C, D)
- `src/telegram/bot.ts` (Defect C: `/watch remove` uses `buildTopicWatchSnapshot`)
- `scripts/test-confirmation-persistence-db.ts` (Defect F + consumed-first DB test + Drizzle race test + AI stubs)
- `scripts/test-adversarial-destructive-safety.ts` (22 tests covering Defects A–E)
- `CHANGELOG.md`, `HANDOVER.md`, `PIOS_REMEDIATION_ISSUE_TRACKER.md`, `docs/23-development-status.md`

### Verification evidence (Node `v22.24.0`)
- `npm run test:safety`: exit `0` (22 passed)
- `npm run test:reminders`: exit `0` (6 passed)
- `npm run test:intelligence`: exit `0` (59 passed: 19 + 24 + 10 + 6)
- `npm run typecheck`: exit `0`
- `npm run typecheck:scripts`: exit `0`
- `npm run lint`: exit `0`
- `npm test`: exit `0` (7 suites, 49 checks passed)
- `npm run test:blackbox`: exit `0` (6 suites passed)
- `npm run build`: exit `0`
- `npx tsx scripts/test-confirmation-persistence-db.ts` (no env vars): exit `1` (refused cleanly at `prepareIsolatedDbEnv`)
- Independent black-box Telegram `/watch remove` snapshot check (`buildBot`, in-memory): exit `0`

### Exact continuation point
1. Provision a disposable isolated PostgreSQL database (separate from `neondb`) on Node `24.x` and run `scripts/test-confirmation-persistence-db.ts` with externally supplied `PIOS_ALLOW_DB_TESTS=true` and `PIOS_TEST_DATABASE_URL`.
2. Perform independent Phase 1 verification (including real process restart, multi-worker concurrency, provider outage injection, and owner-approved live Telegram acceptance).
3. Do not start Phase 2 until explicitly approved.

## Current engineering handover — 2026-12-28

### Repository state
- **Branch:** `main`
- **HEAD before documentation:** `0ba3626 feat: Add AI-first language understanding evaluation scripts and update related configurations`
- **Working tree:** Source, test, lockfile, and documentation changes are uncommitted.
- **Phase 1 status:** Implementation has been completed locally, but independent verification remains outstanding. It must not be treated as verified or production-ready.
- **Phase 6 status:** Preliminary CI and lockfile preparation is complete; independent verification and final CI acceptance remain outstanding.
- **Next roadmap item:** Do not begin phase 2 until explicitly approved.

### Latest implementation work
- Repaired the stale lockfile and added Node 24 project/CI alignment.
- Added explicit confirmation for document deletion, reminder cancellation, and topic-watch removal.
- Added negation and ambiguous-pronoun blocking.
- Added active-reminder collection filtering and explicit reminder-position extraction.
- Added fail-closed loading, capability, approval, and execution-persistence checks for destructive natural-language orchestration.
- Added independent mocked adversarial safety tests.

### Files changed in the latest implementation session
- `src/safety/destructive-confirmations.ts`
- `src/intelligence/interaction/conversation-service.ts`
- `src/intelligence/interaction/intent-resolver.ts`
- `src/ai/language-understanding.ts`
- `src/reminders/reminder-store.ts`
- `src/documents/store-document.ts`
- `src/telegram/bot.ts`
- `src/intelligence/playbooks/registry.ts`
- `scripts/test-adversarial-destructive-safety.ts`
- `scripts/test-layer11-reminders-retention.ts`
- `scripts/test-telegram-command-routing.ts`
- `package.json`
- `package-lock.json`
- `.nvmrc`

### Tests run
- `npm ci` passed after lockfile repair.
- `npm run lint` passed.
- `npm run test:safety` passed 12 Batch A adversarial checks.
- `npm run test:reminders` passed 6 checks.
- `npm run test:intelligence` passed 59 checks.
- `npm test` passed the complete offline suite.
- `npm run test:blackbox` passed 6 suites.
- `npm run build` passed.
- Existing owner-facing, Gemini, production PostgreSQL, and live Telegram tests were not run.

### Known bugs and unresolved risks
- Confirmations use PostgreSQL-backed storage when database persistence is configured, but migration and atomic-consumption integration remain unverified.
- Offline/mock confirmation state remains process-local and is lost on restart.
- `/confirm` routing now enters the conversation orchestrator, but live Telegram and isolated execution verification remain outstanding.
- A confirmation request can be superseded by restart or database migration state until integration is proven.
- The natural-language confirmation implementation has not been live-Telegram verified.
- Live database capability validation and document/watch existence checks are only partially verified by mocks.
- Phase 2 was not started.

### Issue tracker
Use [PIOS_REMEDIATION_ISSUE_TRACKER.md](PIOS_REMEDIATION_ISSUE_TRACKER.md) for the consolidated seven-phase status.

### Exact next task
Do not begin implementation. The next explicitly approved task is independent Phase 1 verification: isolated PostgreSQL confirmation lifecycle, restart/multi-instance consumption, stale-target injection, and Telegram/command routing with real shared orchestrator dependencies.

## Phase 1 remediation implementation — 2026-12-28

- Added shared negation/mixed-scope destructive protection across deterministic and AI conversion paths.
- Routed Telegram `/confirm` through the conversation orchestrator.
- Added target snapshot revalidation for documents, reminders, and topic watches.
- Added PostgreSQL confirmation schema/migration support and atomic consumption.
- Replaced arbitrary `parseInt` reminder-command target parsing with exact-position or title/query parsing.
- Verified `npm run lint`, `npm run test:safety`, `npm run test:reminders`, `npm run test:intelligence`, `npm test`, `npm run test:blackbox`, and `npm run build`.
- Independent PostgreSQL migration, restart, multi-instance, live Telegram, and live provider verification remain outstanding.
- Phase 1 remains **Implemented, awaiting independent verification**.

## Documentation correction — 2026-12-28

- Restored the exact seven-phase remediation table in [docs/02-roadmap.md](docs/02-roadmap.md).
- Phase 1 remains **Implemented, awaiting independent verification**.
- Phase 6 is recorded as **Preliminary CI preparation completed** for CI/lockfile work.
- Corrected [CHANGELOG.md](CHANGELOG.md), [HANDOVER.md](HANDOVER.md), [PIOS_REMEDIATION_ISSUE_TRACKER.md](PIOS_REMEDIATION_ISSUE_TRACKER.md), and [docs/23-development-status.md](docs/23-development-status.md) to separate implementation status from verification status.
- No application source, test, dependency, configuration, or Git-history files were changed by this documentation correction.
- Exact continuation point: perform only the next explicitly approved Phase 2 or confirmation-state design work; do not begin independent Phase 1 testing in this session.

## Phase 1 Batch A — 2026-12-28

- Added deterministic/AI destructive arbitration.
- Added malformed and oversized AI parameter fallbacks.
- Low-confidence destructive AI interpretations now require clarification.
- Negated, ambiguous, action-conflicting, and target-conflicting destructive decisions cannot create confirmations or invoke capabilities.
- Added mock side-effect tests for AI/deterministic disagreements, malformed parameters, unknown intents, low confidence, matching positive destructive requests, and valid non-destructive AI behaviour.
- Tests passed: `npm run test:safety` (12 checks), `npm run test:intelligence`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:blackbox` (6 suites), and `npm run build`.
- `npm run test:db` exited 1 at the repository guard because the disposable-test guard flags were not configured; no database connection or migration was attempted.
- Live Gemini, live Telegram, isolated PostgreSQL, restart, and multi-process verification remain outstanding.
- Phase 1 remains **Implemented, awaiting independent verification**.
- The next batch is not started; continue only with explicit approval.

## Phase 1 Batch B — 2026-12-28

- Topic-watch removal now uses exact watch IDs and rejects missing or duplicate names.
- Reminder cancellation revalidates exact ID, title, status, and due time before mutation.
- Document deletion revalidates exact ID, filename, SHA-256, and size before mutation.
- Confirmation lookup and target/playbook prerequisite checks now precede atomic confirmation consumption.
- Telegram `/confirm` remains routed through the shared conversation orchestrator.
- Tests passed: `npm run test:safety` (16 checks), `npm run test:reminders`, `npm run test:intelligence`, `npm run lint`, `npm test`, `npm run test:blackbox`, and `npm run build`.
- `npm run test:db` exited 1 at the repository guard and did not connect or migrate.
- Phase 1 remains **Implemented, awaiting independent verification**.
- The next permitted work is Batch C or another explicitly approved Phase 1 verification batch; do not start without approval.

## Phase 1 Batch C — 2026-12-28

- Applied and verified additive migration `0016_destructive_confirmations.sql` in the original authorized development `neondb` database.
- Verified table columns, primary/unique/chat-expiry indexes, and zero remaining synthetic confirmation fixtures.
- `npm run test:confirmations:db`: 8 PostgreSQL checks passed.
- Two independent PostgreSQL clients concurrently consumed the same confirmation; exactly one succeeded.
- Synthetic document, reminder, and topic-watch fixtures were executed through the orchestrator and cleaned exactly.
- `npm run test:db`: scheduler/document suites passed against the original authorized database.
- Live application restart, separate workers, live Telegram, Gemini, and provider-failure behavior remain unverified.
- No commit was created because the working tree contains mixed earlier batches and Batch C changes overlap previously modified files.
- Phase 1 remains **Implemented, awaiting independent verification**.

## General test-suite database-client repair — 2026-12-28

- Root cause: unit scripts set persistence-disabled test mode, while modules statically import `src/db/client.ts`.
- `src/db/client.ts` now retains fail-fast production behavior and uses an explicit test-only fail-on-use guard for persistence-disabled unit tests.
- It does not provide mock persistence, and no unit test or production path silently falls back to an empty database.
- `npm test` passed the complete general suite.
- `npm run test:safety`, `npm run test:intelligence`, `npm run lint`, `npm run test:blackbox`, and `npm run build` passed after the repair.

## Latest architecture update — 2026-12-28

- Incoming natural-language text is sent through an AI-first structured interpretation stage before the orchestrator. Gemini availability is checked, the structured Zod contract is validated, and the deterministic resolver remains a fallback and backend validation aid.
- Ordinary conversation now bypasses specialized playbook execution. News, document, reminder, watch, and research workflows retain their registered playbook routing.
- Playbook architecture is documented in [PLAYBOOKS_AND_CAPABILITIES.md](docs/architecture/PLAYBOOKS_AND_CAPABILITIES.md).
- Migration `0015_execution_trace_correlation.sql` was applied to the configured `neondb` application database after confirming all six columns and the Telegram correlation index were missing. A live controlled insert/update/delivery test passed and the synthetic row was deleted.
- The live database has no discovered Drizzle migration history table, so the migration was applied transactionally as additive SQL. Repository migration history reconciliation remains pending rather than being falsified.
- The failed execution-start persistence issue is now distinguished at runtime: start persistence failures set `durablyRecorded=false`, are emitted with SQLSTATE/detail, and completion/delivery updates do not claim a durable execution record.
- Telegram startup now prevents duplicate polling starts within the same Node process and classifies 409 getUpdates conflicts as a competing-poller condition; it does not terminate processes or change webhooks.
- Telegram process inspection found both `npm run dev`/tsx watch and the application child process in the environment. The owner/manual terminal workflow must remain authoritative; no process was killed.
- Live Telegram owner testing verified greeting, capability introspection, Pidgin AI news, first-story follow-up, scholarship planned-capability rejection, destructive-delete clarification, and reminder create/cancel.
- Live AI-news routing initially resolved to planned `ai-intelligence` and was corrected to active `news-intelligence` by backend interpretation validation.
- Gemini live provider failures observed in owner testing included HTTP 503, invalid structured output, timeout, and later free-tier quota exhaustion.

**Latest review:** 2026-12-27
**Current implementation evidence:** `PIOS_CURRENT_HANDOVER_REPORT.md`

**Reviewed:** 2026-12-27
**Runtime mode:** `NODE_ENV=development`, `TELEGRAM_MODE=polling`, PostgreSQL via Drizzle (additive migrations `0000`–`0014`).

## Status at handover

- **Project:** Private, single-owner (`TELEGRAM_OWNER_CHAT_ID1`), Telegram-first Personal Intelligence OS.
- **Stage:** **MVP Layers 1–12 have implementation coverage**. Layer 11 reminders and retention are implemented in code and offline-tested but still require isolated PostgreSQL/live acceptance verification. V1–V3 (Layers 13–25) remain planned.
- **Latest verification:** 6 active / 6 planned playbooks; arXiv live discovery verified; Crossref live discovery verified on retry; Brave unavailable; live Resend probe returned 401. Actual Telegram acceptance is in progress: the owner's later terminal run answered a greeting, created a persisted watcher from a misspelled topic, and honestly declined an unsupported request after logs showed DNS/network failures and PostgreSQL timeouts. A token-help question received an unrelated runtime overview; earlier story, watch and inbound-persistence failures remain. See [PIOS Telegram Owner Acceptance Report](PIOS_TELEGRAM_OWNER_ACCEPTANCE_REPORT.md).
- **Credential status:** `DEFERRED: OWNER ACTION REQUIRED`. The exposed credential remains unsafe, but rotation is deferred by the owner and does not block unrelated engineering work. Preserve current credentials and polling process; the logging redaction follow-up is pending an owner-approved restart. The listener remained at the last process check, but the latest local health request failed; verify sustained DB connectivity/inbound persistence before calling the runtime stable.
- **Language evaluation:** 200-example baseline/final deterministic run; final accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%, clarification accuracy 89.5%. Gemini representative subset: 20 examples, 90.0% accuracy, 86.8% macro F1.
- **Core architecture:**
  - `src/telegram/`: Owner gate, per-chat update serialization, idempotent incoming/outgoing persistence (`telegram_messages`), explicit slash-command routing (`/start`, `/brief`, `/watch`, `/docsearch`, `/docdelete`), and natural-language delegation to the orchestrator.
  - `src/intelligence/`: Deterministic-first intent resolution with AI fallback (`intent-resolver.ts`), durable `conversation_context` & message-specific `telegram_message_contexts` (`context-resolver.ts`), precision word-boundary stored-news search (`stored-news-search.ts`), bounded runtime self-awareness (`system-introspection.ts`), per-chat conversational style preferences (`stylePreferences`), 6 active + 6 planned playbooks (`playbooks/`, `src/intelligence/playbooks/`), and execution/delivery telemetry (`playbook_executions` including `delivery_status` updated on Telegram send outcomes).
  - `src/news/` & `src/scheduler/`: SSRF-resistant feed/article HTTP boundary (`safe-http-fetch.ts`), PostgreSQL `FOR UPDATE SKIP LOCKED` job runner (`collect_news`, `daily_brief`) with lease expiration recovery, literal keyword `topic_watchers`, and optional Resend digest delivery.
  - `src/documents/`: Opt-in (`DOCUMENTS_ENABLED`) TXT/PDF/DOCX text extraction, SHA-256 deduplication, phrase search, and UUID deletion.

## Verified test & safety posture

- **Strict DB isolation for automated tests:** Offline commands disable live DB persistence and external keys. DB-mutating scripts require explicit guard variables and positive target identification. The original application database may be used only under the explicit authorized development/test scope described for Batch C; no new database or migration may be assumed safe.
- **Feed coverage note:** `NITDA` (`https://nitda.gov.ng/feed/`) fails upstream (`unexpected response content type` because NITDA migrated to Next.js HTML `/media/news`). Verified live replacements `FMCIDE Nigeria` (`https://fmcide.gov.ng/feed/`, Tier 1 official) and `TechCabal` (`https://techcabal.com/feed/`, Tier 2 press) were added additively to `news_sources` (`onConflictDoNothing`). Disabling `NITDA` and removing legacy synthetic `chat_id = 4242` rows or the unused `conversation_contexts` table remain gated behind explicit owner SQL approval.

## First files to read

1. [README.md](README.md) and [development status](docs/23-development-status.md)
2. `src/index.ts`, `src/config.ts`, `src/db/schema.ts`, `drizzle/`
3. `src/telegram/bot.ts`, `src/telegram/handle-text-message.ts`
4. `src/intelligence/interaction/conversation-service.ts`, `intent-resolver.ts`, `stored-news-search.ts`, `context-resolver.ts`, `response-formatter.ts`, `system-introspection.ts`
5. `src/news/safe-http-fetch.ts`, `src/scheduler/worker.ts`

## Next engineering work (MVP completion order)

1. **Preserve current Telegram testing runtime:** Do not rotate credentials, modify secrets, restart, or interrupt polling for credential-related reasons. Rotation remains `DEFERRED: OWNER ACTION REQUIRED`; do not claim the incident resolved. See the exact priority and logging audit in [PIOS Telegram Owner Acceptance Report](PIOS_TELEGRAM_OWNER_ACCEPTANCE_REPORT.md).
2. **Telegram acceptance blocker:** Verify sustained PostgreSQL connectivity and inbound persistence in a bounded owner acceptance session. The owner run logged DNS failures and pool timeouts, then later completed turns and persisted a watcher; this suggests an intermittent network/DNS event, not a confirmed schema defect.
3. **Logging redaction:** The grammY runner and bot error handler can emit raw credential-bearing errors. Queue sanitized structured logging and a regression test for an owner-approved restart; do not modify watched source while preserving the active poller.
4. **Owner-approved DB hygiene:** Produce and execute a separate reversible plan to disable broken `NITDA`, drop empty legacy `conversation_contexts`, and purge historical synthetic `chat_id = 4242` rows.
5. **Layer 11 live verification:** Verify reminder persistence, retry/recovery, duplicate delivery prevention, and retention execution against a disposable PostgreSQL database.
6. **Layer 12 hardening:** Provision a dedicated disposable PostgreSQL test DB for CI (`npm run test:db`), continue live Telegram/Resend/web-search acceptance, verify backup/restore and operator scheduler inspection, and decide document encryption/OCR policy before enabling `DOCUMENTS_ENABLED=true`.
