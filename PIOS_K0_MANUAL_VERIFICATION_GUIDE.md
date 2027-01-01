# PIOS Phase K0 Manual Verification & Handover Guide

**Subsystem:** Document Intelligence, Knowledge & Information Management (`CAP-001`–`CAP-090`, Roadmap `K0`–`K7`)  
**Repository Track Preservation:** Preserves the 7-phase PIOS remediation roadmap, all **85 original PIOS issue IDs**, and all **90 Document Intelligence capability IDs** (`CAP-001`–`CAP-090`).  
**Budget & Policy Rule:** Strict **₦0 operating budget** (no payment cards, no paid subscriptions, `AI_ALLOW_PAID_MODELS=false`, `R2_STATUS=DISABLED_PENDING_ZERO_COST_VERIFICATION`).  
**Scope:** Central manual verification & decision handover for completing **Phase K0** and gating **Phase K1+**. **Phase K1 implementation has NOT started.**

---

## 1. Classification of All Outstanding K0 Items

### A. Automated Verification Completed (Re-confirmed in Current Workspace)

*(Exact re-run outputs and exit codes recorded below and synced in `HANDOVER.md` / `CHANGELOG.md` after final edits.)*

| Item Verified | Exact Command | Scope & Condition | Outcome |
|---|---|---|---|
| K0 Domain Constants, Privacy Gating (`G-02`), Secret Redaction, Single Redacted `bot.catch()` | `npx tsx scripts/test-knowledge-k0.ts` | Offline isolated env (`0` outbound HTTP) | **PASS** (`8/8`, exit `0`) |
| K0 Batch 2 Storage Lock (`DisabledR2BlobStore`), Source-Aware Size Ceilings (`20 MB` TG / `50 MB` Drive), UTF-16/HTML `splitTelegramMessage()`, `replyAndStore()`, Zero Truncation | `npx tsx scripts/test-knowledge-k0-batch2.ts` | Offline isolated env (`0` outbound HTTP) | **PASS** (`9/9`, exit `0`) |
| Document Extraction (TXT/PDF/DOCX), Rejection of Empty/Malformed/Oversized Buffers, Mock Resend Idempotency | `npx tsx scripts/test-document-processing.ts` | Offline isolated env (`0` outbound HTTP) | **PASS** (`5/5`, exit `0`) |
| Telegram Command Routing & Safe DB-Failure Responses (`/remind`, `/watch`, `/docsearch`) | `npx tsx scripts/test-telegram-command-routing.ts` | Offline isolated env (`0` outbound HTTP) | **PASS** (`15/15`, exit `0`) |
| Free-Only AI Policy (`AI_ALLOW_PAID_MODELS=false`), 4-Key Pool Separation, Cooldowns, Playground Guard | `npx tsx scripts/test-phase2-dispatcher-and-free-only.ts` & `npx tsx scripts/test-ai-infrastructure.ts` | Offline isolated env (`0` outbound HTTP) | **PASS** (`9/9` & `10/10`, exit `0`) |
| Context & Pending Clarification Lifecycle (`C-01`–`C-07` offline + blackbox) | `npm run test:phase3` | Offline isolated env (`0` outbound HTTP) | **PASS** (`6/6` + `1/1`, exit `0`) |
| Playbook Registry, Capability Manifest & Fail-Closed Gate (`P-01`–`P-14`, `L-01`–`L-04`) | `npm run test:phase5` | Offline isolated env (`0` outbound HTTP) | **PASS** (`15/15`, exit `0`) |
| Independent Safety Matrix (`BYP-1`–`BYP-9`, `U1`–`U6`, cross-phase interactions) | `npm run test:phase6` | Offline isolated env (`0` outbound HTTP) | **PASS** (`58 PASS, 0 FAIL, 15 DIAGNOSTIC_NOW_PASSING`, exit `0`) |
| Adversarial Destructive Safety Regressions | `npm run test:safety` | Offline isolated env (`0` outbound HTTP) | **PASS** (`22+5+11+8`, exit `0`) |
| TypeScript Build & Full Typecheck (`src/` + `scripts/`) | `npm run build` & `npm run lint` | Local compiler (`tsc` & `tsc --noEmit`) | **PASS** (exit `0`) |

### B. Manual Verification Required (Owner / External Access)

1. **Test Group 1 (`MAN-DB-01`–`MAN-DB-03`):** Live Neon PostgreSQL read-only inspection (`drizzle.__drizzle_migrations`, `public` tables, legacy `conversation_contexts`, SHA-256 parity against repo).
2. **Test Group 2 (`MAN-OAUTH-01`–`MAN-OAUTH-04`):** Google Cloud Console Drive API activation, OAuth Audience selection (`Personal` vs `External Production`), `drive.file` scope setup, and post-K1 token lifecycle verification.
3. **Test Group 3 (`MAN-DRV-01`–`MAN-DRV-06`):** Real Google Drive upload/download/SHA-256/versioning/error/trash verification (gated until K1 implements the Google Drive client).
4. **Test Group 4 (`MAN-TMP-01`–`MAN-TMP-04`):** Host environment `/tmp` cleanup, restart/eviction resilience, and temp exhaustion verification (gated until K1+/K6 adds temp-dir processing and target deployment host is chosen).
5. **Test Group 5 (`MAN-AI-01`–`MAN-AI-04`):** Live free Gemini/OpenRouter validation (`OPS-06`), K4 embedding availability/failure fallback tests, and PostgreSQL FTS/`pg_trgm`/`pgvector` retrieval verification.
6. **Test Group 6 (`MAN-TG-01`–`MAN-TG-05`):** Live Telegram document upload (`<=20 MB` / `>20 MB`), `/docsearch`, Q&A long-message delivery, and post-K1–K6 Drive 50 MB / 5-file batch / document editing + `sendDocument` export workflows.

### C. Genuine Technical Issues Requiring Resolution (Repository / Toolchain)

*Note: Missing `.env` / `DATABASE_URL` / owner Google Cloud access in this sandbox are owner/environment access boundaries — NOT technical code defects.*

1. **`OPS-03` — Drizzle Migration, Snapshot & Journal Drift (High, `BLOCKED`):**
   - **Problem:** `drizzle/` contains **20** `.sql` files while `drizzle/meta/_journal.json` lists **19** entries (`0000`–`0018`). File `drizzle/0009_high_hellion.sql` (`CREATE TABLE "conversation_contexts"`) duplicates prefix `0009` outside `_journal.json` and has zero `src/` references, while `drizzle/meta/0009_snapshot.json` was generated against `0009_high_hellion.sql` rather than active `0009_conversational_context_and_playbooks.sql`, and **`0010`–`0018` have no `_snapshot.json` files** at all. Historical handovers also state `drizzle.__drizzle_migrations` on Neon stopped at `0011` (`13` rows incl. `0009_high_hellion`), with `0012`–`0018` executed out-of-band in SQL.
   - **Impact:** Running `drizzle-kit migrate` or `drizzle-kit generate` before inspecting live DB and aligning snapshots/journal rows risks replaying un-idempotent DDL (`0011`) or producing corrupt diff migrations in **K1**.
   - **Required Correction:** After owner completes read-only `MAN-DB-01`–`MAN-DB-03`, create a Neon snapshot, reconcile live `drizzle.__drizzle_migrations` factually (never wiping prior entries), resolve `0009_high_hellion.sql` (`OPS-04`), and regenerate/align Drizzle snapshot baseline before writing any K1 DDL.
2. **`OPS-04` — Legacy DB Hygiene & Synthetic Test Rows (Medium, `DEFERRED`):**
   - Empty `public.conversation_contexts` (if confirmed present by `MAN-DB-01`), historical `chat_id = 4242` synthetic rows, mock `ai_request_usage` rows, and disabled broken `NITDA` RSS feed remain queued for a separate owner-approved reversible SQL cleanup.
3. **Unimplemented Subsystem Runtime Pieces Reserved for K1–K6 (Not K0 Failures — Planned Scope):**
   - Zero `/tmp` disk-scratch handler exists yet in `src/` (current K0 ingestion processes `<= 20 MB` streams in memory).
   - Zero live Google Drive OAuth/storage client exists yet (`createUnconfiguredGoogleDriveStore()` fails cleanly).
   - Document search in `src/documents/store-document.ts` currently uses PostgreSQL `ilike` + multi-token fallback (FTS `tsvector`/`pg_trgm` and `pgvector` belong to **K1/K4**).
   - Zero outgoing `telegram.sendDocument` handler exists yet in `src/telegram/` (needed for **K6** exports).
4. **Preserved Core PIOS Backlog Items (Outside K0 Scope, Tracked in Phase 6/7):**
   - `NEW-02` (`BLOCKED`: container Node `v22.24.0` vs declared `24.x` in `.nvmrc`), `P1-D10` (`VERIFIED` offline: multi-layer network isolation traps incl. `undici`/`node:http`/`node:https`/`node:net`/`node:dns`/`WebSocket`), `P1-D11` (`VERIFIED` offline: `0` unguarded scripts; all 10 legacy scripts + `test-pending-clarifications-db.ts` migrated onto `test-db-guard.ts`; `55` `test-*.ts` scripts incl. K0 suites), `P1-D14` (`VERIFIED`: PostgreSQL branches return `normalizedToken` consistently), `OPS-01` (`DEFERRED`: bot token rotation), `OPS-05` (`BLOCKED`: Resend HTTP 401), `OPS-07` (`BLOCKED`: bounded live Telegram acceptance).

### D. Owner Decisions Required Before or During K1

| Decision ID | Decision Required | Available Options | Technical Implications | Cost Implications | Recommended Option & Gate Scope |
|---|---|---|---|---|---|
| **`DEC-K0-01`** | Authorize non-destructive `OPS-03` Drizzle reconciliation plan after running `MAN-DB-01`–`MAN-DB-03` | (1) Neon branch snapshot → factual SQL journal backfill + snapshot alignment + archive `0009_high_hellion.sql`; (2) Keep applying K1 SQL manually via transactional scripts without `drizzle-kit` | Option 1 restores clean `drizzle-kit generate` / `migrate` tooling for all K1–K7 tables; Option 2 risks cumulative snapshot drift | **₦0** (Neon Free branch/snapshot included) | **Recommend Option 1.** **Blocks K1 migrations**; does **not** block K0 doc/offline sign-off. |
| **`DEC-K0-02`** | Select Google Drive OAuth User Type (Audience) for K1+ | (1) **`Personal`** (single creator Google account only); (2) **`External — In Production (Unverified)`** (`drive.file` scope) | **`Personal`:** No 7-day expiry, no unverified warning screen, **IRREVERSIBLE** (locked to creator account forever). **`External Production`:** No 7-day expiry after re-auth, clickable unverified warning screen once per auth, allows changing/adding up to 100 accounts later | **₦0** for both (`drive.file` is non-sensitive; Drive API Standard Tier requires no billing card) | **Recommend Option 1 (`Personal`)** *only if* PIOS stays permanently tied to your project creator Google account; otherwise **Option 2**. **Blocks K1 Drive OAuth implementation**, **not** K0 closure. |
| **`DEC-K0-03`** | Confirm working/temporary storage design with Cloudflare R2 disabled (`DISABLED_PENDING_ZERO_COST_VERIFICATION`) | (1) Per-job ephemeral `/tmp` scratch + Google Drive (`drive.file`, 15 GB quota) as durable artifact store; (2) Enable R2 despite card-on-file requirement; (3) Source another strictly zero-card object store | Option 1 satisfies Principle #1 cleanly: intermediates live briefly per-job in `/tmp`, durable originals/versions/exports live in Google Drive, metadata/FTS live in Neon (`1 GB`). On free PaaS hosts with ephemeral disks, failed mid-job crashes re-fetch cleanly from Drive | Option 1: **₦0** (zero payment card). Option 2: **Fails ₦0 no-card rule** | **Recommend Option 1.** **Locks K0 storage architecture**; required before **K1/K6** disk handling. |
| **`DEC-K0-04`** | Finalize AI & embedding privacy posture (`Q3`) for external free tiers vs local retrieval | (1) Lock **`public`/`general`** allowed on verified free AI/embeddings (`gemini-embedding-001`), keep **`personal`/`confidential`** on local PG FTS (`tsvector`/`pg_trgm`), block **`highly_sensitive`** from all external egress; (2) Disable external embeddings completely | Preserves zero-leakage guarantees already implemented in `src/knowledge/domain/privacy.ts` (`G-02`), while leaving K4 free to benchmark `gemini-embedding-001` (768-dim MRL) or Cloudflare Workers AI (10k Neurons/day) solely for non-private text if desired | **₦0** | **Recommend Option 1.** Already enforced provisionally in K0 code; **owner sign-off confirms K4 scope** (does not block K0 offline closure). |
| **`DEC-K0-05`** | Confirm Telegram file-size ceiling policy (`20 MB` incoming Telegram / `50 MB` Google Drive) without Local Bot API server | (1) Accept `20 MB` Telegram / `50 MB` Drive ceiling at **₦0**; (2) Self-host Telegram Local Bot API server for `20–50 MB` Telegram uploads | `api.telegram.org` hard-caps `getFile` downloads at `20 MB`. Hosting a Local Bot API server adds persistent compute/VM cost & operational surface | Option 1: **₦0**. Option 2: Likely requires paid/always-on VPS | **Recommend Option 1.** Already implemented in K0 Batch 2; owner confirmation simply formalizes K0 policy. |

---

## 2. Manual Verification Procedures

---

## Test Group 1: Live Neon Database Reconciliation

### Test ID: MAN-DB-01

**Feature:** Read-only inspection of live Neon `drizzle.__drizzle_migrations` and `public` schema tables.  
**Current status:** READY FOR MANUAL TEST  
**Why manual testing is required:** `.env` is absent and `DATABASE_URL` / `PIOS_TEST_DATABASE_URL` are unset in the development environment.  
**Prerequisites:** Access to the Neon Console → Project → **SQL Editor** targeting the exact PIOS development/staging branch (`neondb`), plus local copies of `src/db/schema.ts`, `drizzle/meta/_journal.json`, and `drizzle/*.sql`.  
**Procedure:**

1. Open Neon Console → select the PIOS project and branch → open **SQL Editor** (confirm read-only inspection only; **do NOT** run `drizzle-kit migrate` or any `INSERT`/`UPDATE`/`DELETE`/`DROP`).
2. Execute Query 1 (database identity + existing Drizzle migration rows):
   ```sql
   SELECT current_database() AS db, current_schema() AS schema_name;
   SELECT id, hash, created_at
   FROM drizzle.__drizzle_migrations
   ORDER BY id;
   ```
3. Execute Query 2 (all live `public` tables):
   ```sql
   SELECT table_name
   FROM information_schema.tables
   WHERE table_schema = 'public'
   ORDER BY table_name;
   ```
4. Compare Query 1 hashes against the repository `.sql` SHA-256 checksums in `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md` Appendix A (specifically checking whether `drizzle.__drizzle_migrations` stops at `0011` or includes `0012`–`0018`, and whether row 9 has `1ec49f79...` [`0009_high_hellion.sql`] vs `d8e9a43c...` [`0009_conversational_context_and_playbooks.sql`]).
5. Compare Query 2 table list against the **24** tables declared in `src/db/schema.ts`:
   `ai_request_usage`, `brief_items`, `briefs`, `conversation_context`, `destructive_confirmations`, `documents`, `email_deliveries`, `email_preferences`, `gemini_model_daily_usage`, `news_items`, `news_sources`, `pending_clarifications`, `playbook_executions`, `reminders`, `retention_policies`, `scheduled_deliveries`, `scheduler_job_runs`, `scheduler_jobs`, `telegram_message_contexts`, `telegram_message_entity_links`, `telegram_messages`, `topic_watcher_matches`, `topic_watchers`, `users`.

**Expected result:** Query 1 & Query 2 execute read-only; live `public` contains all 24 schema tables (plus possibly legacy `conversation_contexts`); exact match/drift between `drizzle.__drizzle_migrations` rows and `_journal.json` (`0000`–`0018`) is unambiguously captured.  
**Failure indicators:** Permission error on `drizzle.__drizzle_migrations` (schema missing), missing tables among the 24 in `src/db/schema.ts` (indicates an out-of-band SQL file among `0012`–`0018` was never applied), or unexpected `hash` values not matching any local `.sql` file.  
**Evidence to collect:** Full CSV/JSON/text copy of Query 1 and Query 2 result grids (sanitized of any connection strings or host secrets) + branch name and timestamp.  
**Safety considerations:** Strictly read-only `SELECT` queries. Do **not** drop tables, alter columns, insert journal rows, or run `drizzle-kit migrate` here.  
**Final result:**  

---

### Test ID: MAN-DB-02

**Feature:** Two-step non-destructive existence & row-count check for legacy `public.conversation_contexts` (`0009_high_hellion.sql` / `OPS-04`).  
**Current status:** READY FOR MANUAL TEST  
**Why manual testing is required:** Live Neon `DATABASE_URL` is unavailable in the development environment.  
**Prerequisites:** Same Neon SQL Editor session as `MAN-DB-01`.  
**Procedure:**

1. Run Query A **first** (do NOT reference `conversation_contexts` in a `FROM` clause before verifying existence):
   ```sql
   SELECT to_regclass('public.conversation_contexts') AS legacy_table;
   ```
2. Record whether `legacy_table` returned `conversation_contexts` (exists) or `NULL` (does not exist).
3. **Only if Query A returned non-null**, run Query B:
   ```sql
   SELECT count(*) AS legacy_rows
   FROM public.conversation_contexts;
   ```
4. If `legacy_table` was `NULL`, skip Query B and record `legacy_table = NULL (skipped Query B)`.

**Expected result:** Query A succeeds cleanly without throwing `relation does not exist`; if non-null, Query B returns `legacy_rows = 0` (confirming historical `OPS-04` empty-table claim) or an exact integer count for cleanup review.  
**Failure indicators:** Unexpected non-zero row count in `public.conversation_contexts` (requires inspecting rows before any future `OPS-04` cleanup), or accidentally running Query B when Query A is `NULL`.  
**Evidence to collect:** Exact output of Query A and (if applicable) Query B.  
**Safety considerations:** Strictly read-only. Do **not** run `DROP TABLE public.conversation_contexts` during verification; that belongs to `OPS-04` only after review and Neon backup.  
**Final result:**  

---

### Test ID: MAN-DB-03

**Feature:** Read-only column & index parity spot-check for historical out-of-band migrations `0012`–`0018` (`OPS-03`).  
**Current status:** READY FOR MANUAL TEST  
**Why manual testing is required:** Live Neon `DATABASE_URL` is unavailable in the development environment, and local `drizzle/meta/` lacks `_snapshot.json` files for `0010`–`0018` while historical notes report `0012`–`0018` were applied outside `drizzle.__drizzle_migrations`.  
**Prerequisites:** Completed `MAN-DB-01`.  
**Procedure:**

1. Do **not** assume `0012`–`0018` are applied merely because `.sql` files exist locally. Run this read-only parity query in Neon SQL Editor:
   ```sql
   SELECT table_name, column_name, data_type
   FROM information_schema.columns
   WHERE table_schema = 'public'
     AND (
       (table_name = 'conversation_context' AND column_name IN ('style_preferences', 'last_reminder_id', 'last_reminder_title'))
       OR (table_name = 'news_sources' AND column_name IN ('source_category', 'acquisition_method', 'review_status'))
       OR (table_name = 'news_items' AND column_name IN ('acquisition_method', 'retrieval_status', 'evidence_status'))
       OR (table_name = 'playbook_executions' AND column_name IN ('telegram_update_id', 'normalized_message', 'interpretation_source'))
     )
   ORDER BY table_name, column_name;
   ```
2. Check indexes added by `0010`, `0012`, `0013`, `0015`–`0018`:
   ```sql
   SELECT tablename, indexname
   FROM pg_indexes
   WHERE schemaname = 'public'
     AND indexname IN (
       'telegram_message_contexts_chat_created_idx',
       'email_deliveries_category_created_idx',
       'reminders_due_idx',
       'playbook_executions_telegram_update_idx',
       'destructive_confirmations_chat_expiry_idx',
       'ai_request_usage_quota_day_idx',
       'pending_clarifications_chat_status_expires_idx',
       'telegram_messages_chat_created_idx'
     )
   ORDER BY tablename, indexname;
   ```
3. Compare returned columns (expected: **12** rows) and indexes (expected: **8** rows) against `drizzle/0010`–`0018`.

**Expected result:** All 12 `ALTER TABLE` columns from `0011`, `0013`, `0014`, `0015` and all 8 indexes from `0010`, `0012`, `0013`, `0015`–`0018` are present in `neondb`.  
**Failure indicators:** Missing columns or missing indexes (proves an out-of-band SQL script was partially applied or skipped on the active Neon branch).  
**Evidence to collect:** Full query outputs from Steps 1 and 2.  
**Safety considerations:** Strictly read-only. Never modify `drizzle.__drizzle_migrations` or schema during verification.  
**Final result:**  

---

## Test Group 2: Google Drive OAuth Configuration

### Test ID: MAN-OAUTH-01

**Feature:** Google Cloud Project, Drive API activation (`Standard Tier`, `$0`), OAuth Audience mode, and `drive.file` scope setup.  
**Current status:** READY FOR MANUAL TEST  
**Why manual testing is required:** Requires owner's Google Cloud Console account and browser session; repository currently has **zero** Google OAuth code or credentials.  
**Prerequisites:** Owner Google Account with access to [Google Cloud Console](https://console.cloud.google.com/). Owner decision `DEC-K0-02` (`Personal` vs `External — In Production (Unverified)`).  
**Procedure:**

1. Sign in to Google Cloud Console using your intended PIOS Google account and select or create a dedicated PIOS project. Verify **Billing** shows **No billing account linked** (`₦0` compliance).
2. Navigate to **APIs & Services → Library**, search for **Google Drive API**, enable it, and confirm under **Quotas / Overview** that it operates on the free **Standard Tier** without a billing account.
3. Navigate to **Google Auth Platform → Overview / Audience** (formerly *OAuth consent screen*) and inspect/configure:
   - Check available **User Type / Audience** options (`Personal` vs `External`). Remember: selecting **`Personal`** locks the project permanently to your single creator Google Account (no 7-day expiry, no unverified warning), whereas **`External`** starts in *Testing* (7-day refresh token expiry) and must be published to **`In Production`** (unverified) to remove the 7-day limit while showing a clickable warning screen.
4. Navigate to **Google Auth Platform → Data Access (Scopes)**:
   - Add **only** `https://www.googleapis.com/auth/drive.file` (non-sensitive per-file scope). Confirm broad scopes (`.../auth/drive`, `.../auth/drive.readonly`) are **not** present.
5. Navigate to **Google Auth Platform → Clients**:
   - Inspect or prepare an OAuth Client ID (`Web application` with exact PIOS redirect URI if local/hosted callback is decided in K1, or `Desktop app` if headless/CLI local authorization is selected). Do **not** download or share the client secret into chat or git-tracked files.

**Expected result:** Google Drive API is enabled with **$0 billing linked**; Audience is clearly configured (`Personal` or `External — In Production`, **not** stuck in `External Testing`); Data Access shows **only** `drive.file`; OAuth Client ID type and authorized redirect URI match planned K1 callback flow.  
**Failure indicators:** Billing prompt blocking Drive API activation, Audience left on `External Testing` (causes 7-day `invalid_grant` expiry), broad restricted Drive scopes added by mistake, or `Personal` selected under the wrong Google account (irreversible).  
**Evidence to collect:** Screenshot or redacted text summary showing: (1) Billing status = Disabled/None, (2) Google Drive API = Enabled, (3) Audience Type & Publishing Status, (4) Scopes list (`drive.file` only), (5) Client Type + Redirect URI string (without Client ID/Secret). **NEVER paste client secrets or credentials.**  
**Safety considerations:** Verify you are logged into the **intended** Google account before choosing `Personal` because Google Cloud prohibits converting `Personal` to `External`/`Internal` later. Never commit or paste `client_secret`.  
**Final result:**  

---

### Test ID: MAN-OAUTH-02

**Feature:** End-to-end OAuth authorization code exchange, refresh-token issuance & persistence (`drive.file`).  
**Current status:** BLOCKED *(waiting on K1 Google Drive OAuth client implementation + `MAN-OAUTH-01`)*  
**Why manual testing is required:** Requires browser consent login to owner's Google Account and owner-controlled OAuth credentials; also blocked technically until K1 implements the OAuth callback & encrypted token persistence.  
**Prerequisites:** `MAN-OAUTH-01` completed, local/private `.env` populated with owner OAuth credentials, and K1 Google Drive OAuth client implemented.  
**Procedure:**

1. Launch PIOS in local/controlled test mode and start the Drive authorization flow.
2. Complete consent in a browser signed into the intended Google Drive account; if using `External — In Production (Unverified)`, click `Advanced → Go to <app>` and confirm the consent screen lists **only** per-file Drive access (`drive.file`).
3. Inspect the database/token store check (via redacted CLI status or masked query, **never printing token values**) verifying `access_token`, `refresh_token` present (`true`), `scope === "https://www.googleapis.com/auth/drive.file"`, and `expires_at` timestamp.
4. Confirm Google Account → **Security → Third-party apps & services** lists the PIOS app with Drive per-file access.

**Expected result:** Authorization completes cleanly; persistent `refresh_token` is stored safely; zero credentials logged to stdout/Telegram; consent screen displays no broad Drive read/write permissions.  
**Failure indicators:** `refresh_token` missing (`access_type=offline` / `prompt=consent` omitted), `redirect_uri_mismatch` error, or raw token/secret appearing in Fastify/bot logs.  
**Evidence to collect:** Timestamped redacted status output (`hasRefreshToken: true`, `scope: "...drive.file"`, `expiresAt`), screenshot of Google Account third-party permission entry (app name + scope only).  
**Safety considerations:** Keep `.env` untracked; do not share token values or raw HTTP debug headers.  
**Final result:**  

---

### Test ID: MAN-OAUTH-03

**Feature:** Automated access-token refresh & >7-day token survival (no weekly `invalid_grant`).  
**Current status:** BLOCKED *(waiting on K1 Google Drive OAuth client implementation + `MAN-OAUTH-02`)*  
**Why manual testing is required:** Requires live Google OAuth token endpoint calls over elapsed time (`> 1 hour` access-token expiry and `> 7 days` for Testing-vs-Production proof).  
**Prerequisites:** `MAN-OAUTH-02` passed with `Personal` or `External — In Production` mode. *(Note: if the app was previously in Testing and then switched to Production, old tokens MUST be revoked and re-authorized cleanly first.)*  
**Procedure:**

1. Allow access token to expire (`> 60 minutes` or force local expiry timestamp check in K1 refresh test) and execute a read-only `drive.file` metadata call. Verify silent refresh succeeds and logs zero tokens.
2. Repeat a read-only `drive.file` check **at least 8 days after initial authorization** without re-authenticating in browser.

**Expected result:** Day-0 forced expiry and Day-8+ API call both refresh cleanly and return HTTP `200`, confirming the 7-day *Testing* expiration trap is avoided.  
**Failure indicators:** HTTP `400 invalid_grant` ("Token has been expired or revoked") after 7 days (indicates app was still in Testing or Testing-issued token was reused after switching to Production).  
**Evidence to collect:** Sanitized HTTP status logs (`refresh=ok`, `status=200`) with Day-0 and Day-8+ timestamps.  
**Safety considerations:** Do not expose bearer headers or refresh tokens in logs.  
**Final result:**  

---

### Test ID: MAN-OAUTH-04

**Feature:** User revocation recovery & clean re-authorization behaviour.  
**Current status:** BLOCKED *(waiting on K1 Google Drive OAuth client implementation + `MAN-OAUTH-02`)*  
**Why manual testing is required:** Requires manual access revocation from owner's Google Account security settings.  
**Prerequisites:** `MAN-OAUTH-02` passed.  
**Procedure:**

1. Open Google Account → **Security → Third-party apps & services** → remove PIOS access.
2. Trigger a PIOS Drive operation and verify PIOS detects `invalid_grant` / `401`, surfaces an actionable owner re-authorization prompt without crashing or deleting local metadata, and succeeds once re-authorized.

**Expected result:** Controlled, fail-closed error message prompting `/connect_drive` (or owner re-auth flow), no data loss, clean recovery after re-consent.  
**Failure indicators:** Unhandled crash, infinite retry loop burning quota, or silent fake success on upload.  
**Evidence to collect:** Error handling output before re-auth + sanitized confirmation after re-auth.  
**Safety considerations:** Test with a synthetic file only; keep real library metadata untouched.  
**Final result:**  

---

## Test Group 3: Google Drive Storage

*Current architecture vs implementation boundary:* `src/knowledge/domain/contracts.ts` defines `OriginalDocumentStore` (`uploadOriginal`, `downloadOriginal`, `trashOriginal`) and `src/knowledge/domain/adapters.ts` provides `createUnconfiguredGoogleDriveStore()` (failing safely with `AdapterConfigurationError("google_drive", "missing_credentials", ...)`). **No Google Drive HTTP client or storage adapter implementation exists yet.** Google Drive storage **must NOT** be claimed operational until K1 implements the adapter and all tests below pass.

### Test ID: MAN-DRV-01

**Feature:** Upload original document, download it back, and verify SHA-256 integrity (`CAP-001`–`CAP-005`).  
**Current status:** BLOCKED *(waiting on K1 Google Drive adapter implementation + `MAN-OAUTH-02`)*  
**Why manual testing is required:** Requires live Google Drive API access and owner Drive quota (`15 GB` pooled free tier).  
**Prerequisites:** K1 Drive adapter implemented; `MAN-OAUTH-02` passed; dedicated PIOS test folder on owner's Drive.  
**Procedure:**

1. Prepare a clean test PDF and DOCX (`< 5 MB`), compute local SHA-256 hashes beforehand.
2. Invoke PIOS Drive `uploadOriginal()` path to upload both files into the PIOS folder via `drive.file`.
3. Inspect Google Drive web UI to confirm file existence, name, and size.
4. Invoke `downloadOriginal()` and recompute SHA-256 on downloaded bytes.

**Expected result:** Uploaded Drive `fileId` + metadata persist in Neon; downloaded bytes match original local SHA-256 bit-for-bit.  
**Failure indicators:** Byte mismatch, silent conversion to Google Docs format altering binary hash, or missing Neon linkage.  
**Evidence to collect:** Pre-upload SHA-256, Drive `fileId` metadata, post-download SHA-256 match output.  
**Safety considerations:** Clean up synthetic test files after Group 3 finishes (`15 GB` Drive quota is pooled with Gmail/Photos).  
**Final result:**  

---

### Test ID: MAN-DRV-02

**Feature:** Creating an edited/revised document version while preserving immutable original (`Principle #1`, `CAP-048`–`CAP-055`).  
**Current status:** BLOCKED *(waiting on K1/K6 Google Drive versioning implementation)*  
**Why manual testing is required:** Requires live Google Drive file creation & revision checks.  
**Prerequisites:** `MAN-DRV-01` passed + K1/K6 document versioning metadata support.  
**Procedure:**

1. Upload `contract_v1.docx` as original (`v1`) and record its Drive `fileId` and SHA-256.
2. Run a revision/edit flow creating `contract_v2.docx` (either separate Drive version artifact or new revision per locked schema).
3. Download both `v1` and `v2` via PIOS and inspect hashes and Neon version rows.

**Expected result:** `v1` original bytes and SHA-256 remain **100% unchanged**; `v2` reflects edits with clear parent/version lineage.  
**Failure indicators:** Original `v1` overwritten in place without preserving recoverable `v1` hash, or broken `parent_version_id` link.  
**Evidence to collect:** `v1` & `v2` Drive IDs, hashes, and Neon version metadata snapshot.  
**Safety considerations:** Test only on synthetic files.  
**Final result:**  

---

### Test ID: MAN-DRV-03

**Feature:** Duplicate filenames & interrupted upload recovery.  
**Current status:** BLOCKED *(waiting on K1 Google Drive adapter implementation)*  
**Why manual testing is required:** Live Drive allows identical filenames with distinct `fileId`s; resumable upload interruption requires real network/API testing.  
**Prerequisites:** `MAN-DRV-01` setup.  
**Procedure:**

1. Upload two distinct files both named `notes.txt` with different contents. Verify PIOS keys them by `driveFileId` + `sha256` without overwriting the first file's Drive object.
2. Start a larger (`~25–45 MB`) upload and abort mid-transfer (drop network or cancel task), then inspect Drive folder & Neon DB state.

**Expected result:** Both distinct `notes.txt` files remain addressable without silent overwrite; interrupted upload creates **no** "complete" DB record and either resumes cleanly or leaves clear retryable/failed status without dangling orphan files.  
**Failure indicators:** Filename collision overwrites original content, or Neon claims `stored/ready` for a partial/failed Drive upload.  
**Evidence to collect:** DB rows for both `notes.txt` IDs + interrupted upload state logs.  
**Safety considerations:** Keep total upload within `50 MB` source ceiling and clean temporary synthetic uploads afterward.  
**Final result:**  

---

### Test ID: MAN-DRV-04

**Feature:** Expired/revoked OAuth token, storage quota error (`403 storageQuotaExceeded`), and trash/recovery behavior.  
**Current status:** BLOCKED *(waiting on K1 Google Drive adapter implementation)*  
**Why manual testing is required:** Requires real Google Drive API error responses and live Trash restoration validation.  
**Prerequisites:** `MAN-DRV-01` passed.  
**Procedure:**

1. Test expired/revoked token handling (`MAN-OAUTH-03`/`04`) during an attempted upload (verify clean user error, zero silent fallback to R2/local permanence).
2. Simulate or inspect handling of HTTP `403 storageQuotaExceeded` / `429 rateLimitExceeded` in adapter integration tests + real API response format.
3. Call `trashOriginal()` on a synthetic test file, verify it moves to Google Drive Trash (recoverable within Drive's 30-day trash retention) rather than bypassing recovery, then restore it from Drive Trash and confirm Neon/PIOS detects recovery or updates status accurately.

**Expected result:** Clean explicit error handling on auth/quota failures; soft-delete lands in Drive Trash and can be restored cleanly without orphan corruption.  
**Failure indicators:** Permanent `files.delete` bypassing Trash on normal delete, silent fallback to `DisabledR2BlobStore`, or crash on quota errors.  
**Evidence to collect:** Screenshot of synthetic file in Drive Trash + restored state verification logs.  
**Safety considerations:** Never delete real personal Drive files; test solely on newly created synthetic files.  
**Final result:**  

---

## Test Group 4: Temporary File Handling

*Code vs environment baseline:* Today, `src/documents/download-telegram-file.ts` and `src/documents/extract-document.ts` process `<= 20 MB` Telegram / `<= 50 MB` source buffers in memory; **no `/tmp` scratch file code exists yet in `src/`**. Furthermore, `docs/22-deployment-and-operations.md` confirms **PIOS is local-only and has no cloud host configured** (do not assume Render or any specific PaaS unless configured later).

### Test ID: MAN-TMP-01

**Feature:** Code-level per-job temporary directory isolation, cleanup on success & failure, and orphan sweeper.  
**Current status:** BLOCKED *(waiting on K1+/K6 implementation of `/tmp/pios-doc-<uuid>` scratch workspace)*  
**Why manual testing is required:** Requires executing actual disk-backed extraction/conversion (e.g., DOC/PDF/XLSX generation in K6) on the target runtime OS filesystem and inspecting OS temp directories.  
**Prerequisites:** K1+/K6 temp workspace helper implemented using unique `/tmp/pios-doc-<uuid>` paths and `try { ... } finally { rm }` cleanup.  
**Procedure:**

1. Before running a conversion/extraction job, list existing `pios-doc-*` entries in `os.tmpdir()`.
2. Run a valid job to completion and inspect `os.tmpdir()` immediately after completion.
3. Run a failing job (corrupt DOCX/PDF or intentional throw inside conversion) and inspect `os.tmpdir()` immediately after error return.
4. Pre-create a stale synthetic `pios-doc-stale-test` directory older than TTL and restart the worker/process to verify the startup orphan sweeper removes stale artifacts.

**Expected result:** Zero leftover `pios-doc-*` temp files/dirs after both success and failure; stale orphan test dir removed cleanly on startup.  
**Failure indicators:** Any leaked temp directory after error exit or uncaught cleanup exception masking primary error.  
**Evidence to collect:** Directory listing (`ls -la /tmp/pios-doc-*`) before, during, and after success/failure/startup tests.  
**Safety considerations:** Restrict cleanup glob strictly to PIOS's owned prefix (`/tmp/pios-doc-*`) so unrelated OS temp files are never touched.  
**Final result:**  

---

### Test ID: MAN-TMP-02

**Feature:** Target host `/tmp` exhaustion, streaming & file-size ceiling enforcement (`20 MB` Telegram / `50 MB` Drive), and process restart re-fetch resilience.  
**Current status:** BLOCKED *(waiting on K1+/K6 temp implementation AND owner target host selection per `docs/22-deployment-and-operations.md`)*  
**Why manual testing is required:** OS scratch-disk quota, container OOM behavior, and ephemeral wipe-on-restart cannot be accurately verified without running on the chosen host environment. *(Offline size-limit enforcement for `20 MB` / `50 MB` in `extract-document.ts` & `download-telegram-file.ts` is already `PASS` in `test-knowledge-k0-batch2.ts`.)*  
**Prerequisites:** Decided target host (local host vs chosen PaaS); K1 Drive adapter + K6 temp handling implemented.  
**Procedure:**

1. Submit a `51 MB` non-Telegram file / `21 MB` Telegram file and verify immediate rejection before writing full bytes to `/tmp`.
2. Verify what happens if disk space in `os.tmpdir()` is constrained (`ENOSPC` simulation or small tmpfs mount): verify clean job failure + cleanup of partial file without crashing the Fastify/Telegram process.
3. Stage an original document in Google Drive (`MAN-DRV-01`), start a secondary transform/re-extract job, restart the PIOS server (clearing ephemeral `/tmp`), and verify PIOS detects missing `/tmp` cache and **re-fetches cleanly from Google Drive** (never treating `/tmp` as durable storage).

**Expected result:** Oversized files rejected cleanly; `ENOSPC` fails gracefully; server restart wipes `/tmp` cleanly without losing original document accessibility because PIOS re-fetches from Google Drive.  
**Failure indicators:** Container OOM/crash on 50 MB export, `ENOENT` permanent document breakage after restart, or unbounded `/tmp` accumulation across jobs.  
**Evidence to collect:** Host memory/disk inspection (`df -h /tmp`), server logs across restart re-fetch, and rejection confirmation messages.  
**Safety considerations:** Do not fill the host's root filesystem outside an isolated/bounded test tmpfs or controlled quota check.  
**Final result:**  

---

## Test Group 5: AI and Embedding Behaviour

*Already verified offline (`PASS` in Step 5):* `test-phase2-dispatcher-and-free-only.ts` (`9/9`) & `test-ai-infrastructure.ts` (`10/10`) enforce `AI_ALLOW_PAID_MODELS=false` and block paid models; `test-knowledge-k0.ts` (`8/8`) verifies `G-02` privacy gating & secret redaction (`summarizeDocumentPassages`, `GET_RESEARCH_INFORMATION`); `test-knowledge-k0-batch2.ts` (`9/9`) verifies `createUnconfiguredEmbeddingIndex()` refuses calls without external network access.

### Test ID: MAN-AI-01

**Feature:** Live free-tier Gemini (`GEMINI_API_KEY1..4`) and OpenRouter free-only orchestration (`OPS-06`), including zero paid-model fallback confirmation.  
**Current status:** READY FOR MANUAL TEST  
**Why manual testing is required:** Live outbound API calls to Google Gemini and OpenRouter require owner API keys in private `.env` and authorization to send real provider traffic.  
**Prerequisites:** Valid free-tier `GEMINI_API_KEY1..4` and/or `OPENROUTER_API_KEY` in owner `.env`, `AI_ALLOW_PAID_MODELS=false`, and explicit owner execution outside offline test sandboxes.  
**Procedure:**

1. Confirm `.env` sets `AI_ALLOW_PAID_MODELS=false` and verify `/ai` status (or local diagnostic probe) shows only free models enabled and paid fallback `false`.
2. Run a controlled non-sensitive prompt via authorized diagnostic check (e.g., owner-approved test on `public` text only — **never** sensitive personal files) and inspect `ai_request_usage` / logs.
3. Simulate invalid/rate-limited Gemini slot (e.g., temporary bad key in isolated test env, **never** modifying production keys permanently) to confirm dispatcher falls back strictly within free OpenRouter models or returns deterministic fallback — never invoking a paid model or charging billing.

**Expected result:** Requests use strictly free-tier Gemini / OpenRouter `:free` models; `estimated_cost_usd` remains `0` / free; Google AI Studio & OpenRouter dashboards report `$0.00` charge.  
**Failure indicators:** Any paid model ID appearing in `actual_model_id`, unexpected paid-tier invoice/charge, or silent PII transmission on `highly_sensitive` test flags.  
**Evidence to collect:** Sanitized `ai_request_usage` query summary (`provider`, `actual_model_id`, `cost_tier`, `status` — no keys/prompts) + AI Studio/OpenRouter zero-cost billing screenshot.  
**Safety considerations:** Verify billing is disabled/capped at `$0` on both AI Studio and OpenRouter before live runs; use non-sensitive test text only.  
**Final result:**  

---

### Test ID: MAN-AI-02

**Feature:** Sensitive/confidential boundary enforcement against free-tier models (`CAP-078`, `G-02`) and live local retrieval (`searchStoredDocuments` today / PostgreSQL `tsvector` + `pg_trgm` in K1+).  
**Current status:** READY FOR MANUAL TEST *(live Neon + Telegram verification of existing `G-02` & `searchStoredDocuments`; note `tsvector`/`pg_trgm` GIN indexes are K1/K4 roadmap additions)*  
**Why manual testing is required:** Verifying end-to-end DB retrieval (`documents` table) + live external AI prompt isolation requires owner `.env`, live Neon DB, and live Telegram/AI access.  
**Prerequisites:** Running PIOS local instance connected to owner Neon DB (`MAN-DB-01` done) and Telegram owner chat.  
**Procedure:**

1. Store a synthetic document containing a unique canary token (e.g., `CANARY_PRIVATE_SPEC_9842`) via `/docsearch` / upload flow.
2. Ask a research/document question (`GET_RESEARCH_INFORMATION` path or document summary) and inspect debug logs / Neon DB retrieval.
3. Confirm stored document matches are returned under `"Local stored document matches (withheld from external AI for privacy)"` when `research-methodology` runs in `"standard"` mode, and `summarizeDocumentPassages` falls back locally with privacy disclosure when no `verified_no_train` model is configured.
4. *(Post-K1/K4 check)* Once `tsvector` + `pg_trgm` GIN indexes are added in K1/K4, re-test exact phrase + fuzzy typo retrieval (`pg_trgm`) directly against Neon PostgreSQL.

**Expected result:** Local stored document retrieval succeeds even with all external AI/embedding providers disabled; canary private text is **never** injected into `"standard"` outbound external AI prompts.  
**Failure indicators:** Canary document text appearing in outbound `"standard"` prompt logs, crash when external AI is offline, or missing search match.  
**Evidence to collect:** Sanitized Telegram reply screenshot/transcript + server debug trace proving local fallback / withholding.  
**Safety considerations:** Use synthetic canary text only; delete synthetic test document afterward.  
**Final result:**  

---

### Test ID: MAN-AI-03

**Feature:** Embedding provider availability, unavailability fallback, and future K4 `pgvector` hybrid retrieval (`CAP-034`, `Q3`, `Q6`).  
**Current status:** BLOCKED *(waiting on K4 `pgvector` schema migration + embedding provider decision `DEC-K0-04`)*  
**Why manual testing is required:** Requires real Neon `pgvector` extension check, real embedding API latency/quota behavior (e.g., `gemini-embedding-001` on `public` data only), and live fallback under outage.  
**Prerequisites:** `DEC-K0-04` approved, Neon `CREATE EXTENSION vector` verified on owner branch, and K4 hybrid search implemented.  
**Procedure:**

1. Confirm Neon Free branch supports `CREATE EXTENSION IF NOT EXISTS vector;` and measure row size using MRL **768-dim** vectors (`vector(768)`) against the 1 GB limit.
2. Index a `public` document and verify semantic + lexical (`tsvector`/`pg_trgm`) hybrid hit.
3. Disable/block the embedding adapter (`AdapterConfigurationError` / HTTP 429 simulation) and run both ingestion and document search (`personal` & `public`).

**Expected result:** Ingestion and lexical PostgreSQL retrieval continue working normally with zero crash when embedding provider is unavailable; `personal`/`confidential`/`highly_sensitive` records are never sent to free external embedders (`verified_may_train`).  
**Failure indicators:** Search completely fails when embedding API errors, `3072-dim` vectors bloating Neon storage, or private doc text embedded externally without owner opt-in.  
**Evidence to collect:** `pg_extension` output, Neon storage size delta, and fallback search logs during simulated embedder outage.  
**Safety considerations:** Only index synthetic `public` data when calling free external embedding APIs.  
**Final result:**  

---

## Test Group 6: Telegram Document Workflows

### Test ID: MAN-TG-01

**Feature:** Live Telegram document upload (`<= 20 MB` accepted, `> 20 MB` rejected clearly), extraction, `/docsearch`, and Q&A (`existing K0 code`).  
**Current status:** READY FOR MANUAL TEST *(code already exists; live bot acceptance pending owner `OPS-07` / `.env`)*  
**Why manual testing is required:** Requires owner's real Telegram account, live `TELEGRAM_BOT_TOKEN`, and Neon `documents` table.  
**Prerequisites:** Running PIOS bot polling/webhook connected to owner `.env` (`DOCUMENTS_ENABLED=true`, valid owner chat ID).  
**Procedure:**

1. Send a valid UTF-8 `.txt`, text `.pdf`, and `.docx` under **20 MB** in owner Telegram chat.
2. Send a file larger than **20 MB** (or confirm Telegram's 20 MB `getFile` rejection behavior cleanly on an oversized attachment).
3. Run `/docsearch <keyword>` against the uploaded file and ask a natural-language question referencing the document.

**Expected result:** Files `<= 20 MB` extract and persist cleanly (duplicate SHA-256 reported without duplicating rows); `> 20 MB` fails cleanly with clear 20 MB Telegram explanation (`downloadTelegramFile` / `bot.ts`); `/docsearch` and Q&A return accurate content.  
**Failure indicators:** Unhandled grammY crash, leaked bot token in error log (`OPS-02`), generic `10 MB` error string, or silent drop.  
**Evidence to collect:** Redacted Telegram chat screenshots + sanitized `[telegram]` server logs (`0` token strings).  
**Safety considerations:** Upload synthetic non-sensitive documents only; rotate `TELEGRAM_BOT_TOKEN` per `OPS-01` if previously exposed.  
**Final result:**  

---

### Test ID: MAN-TG-02

**Feature:** Long Telegram response multi-part delivery (`> 4,096` chars) without silent tail truncation (`splitTelegramMessage` + `replyAndStore`).  
**Current status:** READY FOR MANUAL TEST *(already implemented in K0 Batch 2 & verified offline; live Telegram API delivery pending owner run)*  
**Why manual testing is required:** Verifies real `api.telegram.org` `sendMessage` length & HTML entity rendering across multiple sequential messages.  
**Prerequisites:** Running PIOS bot in owner chat + multi-paragraph synthetic document producing `> 4,500`-char response (`localDocSection` + answer).  
**Procedure:**

1. Upload a long synthetic document and trigger a response (`GET_RESEARCH_INFORMATION` or verbose `/docsearch`) whose total length exceeds `4,096` characters.
2. Inspect all Telegram messages delivered in chat and query `telegram_messages` in Neon.

**Expected result:** Response arrives sequentially as `(1/N)`, `(2/N)`… messages each `<= 4,096` chars with clean HTML formatting; tail `localDocSection` is **intact** (no `.slice(0, 3900/4000)` cutoff); every part is persisted in `telegram_messages`.  
**Failure indicators:** `400 Bad Request: message is too long`, broken HTML tags causing raw `<` artifacts, missing final part, or missing `localDocSection`.  
**Evidence to collect:** Screenshots of all `(i/N)` chat messages + `telegram_messages` count check.  
**Safety considerations:** Do not paste bot tokens or private chat IDs in reports.  
**Final result:**  

---

### Test ID: MAN-TG-03

**Feature:** Approved non-Telegram source ingestion (`50 MB` single-file limit) & multi-file batch limits (`5 files / 200 MB` total).  
**Current status:** BLOCKED *(offline contract `validateBatchLimits` & `extractDocument({ source })` exist and PASS; live Drive / external-source intake UI/pipeline belongs to K1)*  
**Why manual testing is required:** Requires K1 Google Drive ingestion pipeline + owner Drive files (`21–50 MB` & `51 MB`) + live Telegram progress notification.  
**Prerequisites:** K1 Google Drive connector implemented (`MAN-DRV-01` done).  
**Procedure:**

1. Trigger ingestion of a `30–48 MB` file from Google Drive (`> 20 MB` Telegram limit, `<= 50 MB` Drive limit) and verify acceptance.
2. Trigger a `51 MB` file from Drive and verify clean `50 MB` rejection.
3. Submit a `6`-file batch (`<= 200 MB`) and a `5`-file batch exceeding `200 MB`; verify both are rejected cleanly with exact policy message.

**Expected result:** Drive file between `20–50 MB` processes; `> 50 MB`, `> 5 files`, and `> 200 MB` batches fail closed with clear user messages.  
**Failure indicators:** Hardcoded 20 MB rejection on Drive files, or acceptance of `> 50 MB` / `> 5 files` / `> 200 MB`.  
**Evidence to collect:** Telegram status replies + server ingestion audit logs.  
**Safety considerations:** Watch container RAM when testing `45–50 MB` files (`DEC-K0-03`).  
**Final result:**  

---

### Test ID: MAN-TG-04

**Feature:** Telegram-driven document editing, revised artifact generation, original preservation, and returning exported file via `sendDocument` (`K6`, `CAP-048`–`CAP-055`).  
**Current status:** BLOCKED *(waiting on K6 document editing/generation & Telegram `sendDocument` — `0` `sendDocument` calls exist today)*  
**Why manual testing is required:** Requires real Telegram file attachment delivery (`sendDocument`, `<= 50 MB` bot API upload ceiling) and live Drive version verification.  
**Prerequisites:** K1 Drive versioning + K6 DOCX/PDF/XLSX editor & `sendDocument` implemented.  
**Procedure:**

1. Upload synthetic `draft.docx` and request a controlled edit via Telegram (`CAP-048`–`CAP-055` flow with confirmation if destructive/overwrite semantics apply).
2. Download the returned file delivered via Telegram `sendDocument`, open it locally to verify clean formatting & requested edits, and confirm original `v1` in Drive remained untouched (`MAN-DRV-02`).
3. Verify failure handling if export exceeds `50 MB` Telegram upload ceiling (saved in Drive and Drive link/explanation returned instead of crashing) or if download/extraction/delivery fails mid-flow.

**Expected result:** Revised DOCX/PDF returns intact via Telegram attachment (`<= 50 MB`); original `v1` stays immutable in Drive; delivery/extraction errors return explicit recovery messages and clean `/tmp` workspace.  
**Failure indicators:** Broken/corrupt DOCX attachment, missing `v1` original, unhandled `sendDocument` error, or leftover temp files.  
**Evidence to collect:** Screenshot of delivered Telegram attachment + verified opened export + Drive `v1`/`v2` parity check.  
**Safety considerations:** Use synthetic test documents only.  
**Final result:**  

---

## Appendix A: Drizzle `.sql` SHA-256 Reference Checksums (For `MAN-DB-01`)

Compare `drizzle.__drizzle_migrations.hash` values from Neon SQL Editor directly against these repository SHA-256 digests:

| Migration File | In `_journal.json`? | Exact Repo File SHA-256 |
|---|---|---|
| `0000_serious_micromacro.sql` | Yes (`idx: 0`) | `5441746a63b8b8fb31943136b66af4add42d839b0606fcfe71520b2d40f111bd` |
| `0001_pink_bedlam.sql` | Yes (`idx: 1`) | `e4f5c2b804a911c1f90ff916fd36e1c151ac28f0a66dfdeaafdc0ff47fbf60f1` |
| `0002_dazzling_mercury.sql` | Yes (`idx: 2`) | `3883d4264a140a827c530778fb59af7f86a6399ca3757826923613b29cafdd3f` |
| `0003_equal_vance_astro.sql` | Yes (`idx: 3`) | `ebfbe6863b9d08e85394dc8feed2f844dc2947fa012385c22abe1434488540f8` |
| `0004_free_gateway.sql` | Yes (`idx: 4`) | `b92a39afd1273ce3b7e0b85fa19600679538adbb76b531129aa1ad7891639561` |
| `0005_condemned_network.sql` | Yes (`idx: 5`) | `c1360016cae2b23c690204ac6fb977a429f88ad40ef5f9e60ca2c6457770a698` |
| `0006_youthful_professor_monster.sql` | Yes (`idx: 6`) | `7385961aeffcb286ba64b38f837d862558493bb966163fa5ec648e28373e7f35` |
| `0007_complex_miek.sql` | Yes (`idx: 7`) | `2a69fe2c9712b7a53e311c98cd6b242cff820f55cca3ec2273f5d7b4b9913495` |
| `0008_special_lucky_pierre.sql` | Yes (`idx: 8`) | `82d6339888f9f1c46adadb2447170d2c97ff5b0f8f8642eb66771c30e15e1111` |
| `0009_conversational_context_and_playbooks.sql` | Yes (`idx: 9`) | `d8e9a43cfc7269e575b543a12ac0bd92133ad3c0bc9433ecfda73aed0cb16e3` |
| `0009_high_hellion.sql` | **No (Orphan)** | `1ec49f79dd7e3e2da61967e17f937816c4504c26625aaeead9830cf6e88fba48` |
| `0010_telegram_message_contexts.sql` | Yes (`idx: 10`) | `55a0bc06dcd890b823454a1fb3dc825dad260a2b6fce53381f1a2303cccb70e8` |
| `0011_conversation_style_preferences.sql` | Yes (`idx: 11`) | `9337cd1a5fd5a6f097dbc39c0b36b92919510fba84b5dbe076b852302be35294` |
| `0012_email_intelligence.sql` | Yes (`idx: 12`) | `065140625f28c751514016486a84477be722a6e60e4fc534844d6186d5691f57` |
| `0013_layer11_reminders_retention.sql` | Yes (`idx: 13`) | `866f377eb712d44f0200eb9a4e238b003433e671a1a4c177a4ac9a710fb71e57` |
| `0014_acquisition_expansion.sql` | Yes (`idx: 14`) | `1ef477e0253218b14446912c0f4e3af8ca2ed1598a00225e7846990fb7bafadf` |
| `0015_execution_trace_correlation.sql` | Yes (`idx: 15`) | `7fac3b262ef7ba3a7fa2497751d8c5f762a7e7201f3935164560f4a19b9be6d7` |
| `0016_destructive_confirmations.sql` | Yes (`idx: 16`) | `de4bbdb40cc3cf52e889322efc152f8fd905174619064838b2cfcda05262d99a` |
| `0017_ai_usage_ledger.sql` | Yes (`idx: 17`) | `82d1923a8961506974c24d6283092cad90f17bf582d0b149d750630fabdad153` |
| `0018_pending_clarifications.sql` | Yes (`idx: 18`) | `ab73c2f4b249a37800f2d847afd7339971a89060898824d5c428561f31aac6ac` |
