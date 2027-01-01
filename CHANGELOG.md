# Changelog

This summarizes repository changes, migrations, and the exact verification scope (offline unit/black-box, isolated DB, or live probe) for each milestone.

## 2027-01-01 — Document Intelligence Phase K0 Finalization: Manual Verification Handover

**Status:** **`K0 OFFLINE COMPLETE; FORMAL CLOSURE & K1 START PENDING OWNER MANUAL VERIFICATION / DECISIONS`** (`0` `src/` edits, `0` DB mutations, `.env` untouched, **K1 NOT started**, workspace remains `NO_GIT`).

### Changes applied
- Created `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md` categorizing all outstanding K0 items (**A** Automated Completed, **B** Manual Verification Required, **C** Genuine Technical Blockers, **D** Owner Decisions `DEC-K0-01`–`DEC-K0-05`) and specifying **20 structured manual verification procedures** across **Test Groups 1–6** (`MAN-DB-01`–`03`, `MAN-OAUTH-01`–`04`, `MAN-DRV-01`–`04`, `MAN-TMP-01`–`02`, `MAN-AI-01`–`03`, `MAN-TG-01`–`04`) plus Drizzle SHA-256 reference digests (Appendix A).
- Created `PIOS_K0_MANUAL_VERIFICATION_TRACKER.md` tracking all `20` manual checks with strict allowed statuses (`8` `READY FOR MANUAL TEST`, `12` `BLOCKED` pending K1/K4/K6 implementation; zero fake passes).
- Synchronized `PIOS_DOCUMENT_INTELLIGENCE_ALIGNMENT_REVIEW.md` (Section `H.4`), `HANDOVER.md`, and `PIOS_REMEDIATION_ISSUE_TRACKER.md` (preserving all 90 capability IDs, 85 issue IDs, and 7 remediation phases).

### Verification re-confirmed after documentation edits (Node `v22.24.0`, `0` outbound HTTP)
- All offline verification suites (`test-knowledge-k0`, `test-knowledge-k0-batch2`, `test-document-processing`, `test-telegram-command-routing`, `test-phase2-dispatcher-and-free-only`, `test-ai-infrastructure`, `test:phase3`, `test:phase5`, `test:phase6`, `test:safety`), `npm run build`, and `npm run lint` re-executed and exited `0` (detailed outputs recorded in `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md` and final report).

## 2026-12-31 — Document Intelligence Phase K0 Closure Investigation (Pre-K1 Gate Audit)

**Status:** **`BLOCKED BY OWNER/ENVIRONMENT`** (`0` runtime `src/` changes, `0` DB migrations/writes, `.env` untouched, **K1 NOT started**, workspace remains `NO_GIT`).

### Investigation & documentation updates (`PIOS_DOCUMENT_INTELLIGENCE_ALIGNMENT_REVIEW.md`, `HANDOVER.md`, `PIOS_REMEDIATION_ISSUE_TRACKER.md`)
- **Database & Drizzle reconciliation audit:**
  - Verified `DATABASE_URL` / `PIOS_TEST_DATABASE_URL` are `UNSET` and `.env` is absent in sandbox (`pg` driver present; live Neon inspection remains **`BLOCKED`** / **`Unresolved`**).
  - Audited all `20` `.sql` files in `drizzle/`, `drizzle/meta/_journal.json` (`19` entries `0000`–`0018`), `drizzle/meta/0000`–`0009_snapshot.json` (confirming `0009_snapshot.json` tracks `0009_high_hellion.sql` `conversation_contexts`, and `0010`–`0018` have no snapshot files), and `src/db/schema.ts` (`24` tables matching `0000`–`0018`). Recorded exact non-destructive read-only Neon check & journal backfill strategy without modifying DB state.
- **Storage & ephemeral `/tmp` lock:**
  - Locked split across Google Drive (`drive.file` persistent library/exports/versions), ephemeral `/tmp` (per-job scratch only, `finally {}` cleanup + streaming I/O within `20 MB`/`50 MB` ceilings, accounts for Render Free Web Service 512 MB RAM & 15-min idle wipe), Neon PostgreSQL (metadata/knowledge/evidence/FTS/planned 768-dim `pgvector`), and Cloudflare R2 (`DISABLED_PENDING_ZERO_COST_VERIFICATION`, no card). Verified `0` `sendDocument` implementations exist in `src/telegram/` ahead of K6 export work.
- **Google Drive OAuth & zero-cost embeddings:**
  - Documented exact Google Auth Platform comparison (`Personal` irreversible single-creator mode vs `External Testing` 7-day expiry vs `External In Production Unverified`, `drive.file` non-sensitive classification, `$0` / no Cloud Billing card on Drive API Standard Tier).
  - Evaluated free embedding limits/constraints (`gemini-embedding-001` free-tier data-use caveat, Cloudflare Workers AI 10k Neurons/day, HF Inference Providers `$0` free monthly credits, local Q8 ONNX ~250–350 MB peak RAM vs 512 MB PaaS limit) and locked the provisional `public`/`personal`/`confidential`/`highly_sensitive` routing boundary.

## 2026-12-31 — Document Intelligence Phase K0 Batch 2: Closure Hardening, Zero-Cost Storage Lock & Long-Response Delivery

**Status:** **`PARTIAL` overall** (offline code/contracts/limits/splitting/adapter hardening **`PASS`**; live Neon `OPS-03` read-only inspection **`BLOCKED`** due to unset `DATABASE_URL` and absent `.env`; workspace remains **non-Git** (`NO_GIT`) so no commit hash was created). **K1 NOT started; zero DB writes/migrations; zero new packages; `.env` untouched; zero secrets printed; zero outbound HTTP.**

### Changes applied
- **Zero-cost storage lock & adapter contracts (`src/knowledge/domain/{constants,contracts,adapters,index}.ts`):**
  - Locked `R2_STATUS = "DISABLED_PENDING_ZERO_COST_VERIFICATION"`, implemented `DisabledR2BlobStore` (every operation throws `AdapterConfigurationError("r2", "r2_disabled", ...)` without silent fallback) and `resolveActiveBlobStore()` (refuses `null`, any `"r2"` backend even if spoofed `isEnabled()=true`, or disabled non-R2 stores).
  - Added `isConfigured()` / `isEnabled()` contract methods and clean offline placeholders (`createUnconfiguredGoogleDriveStore`, `createUnavailableTranscriptionAdapter`, `createUnconfiguredEmbeddingIndex`) that never contact external APIs or silently fall back.
- **Source-aware file-size policy (`src/knowledge/domain/{constants,contracts}.ts`, `src/documents/{extract-document,download-telegram-file}.ts`, `src/telegram/bot.ts`, `scripts/test-document-processing.ts`):**
  - Centralized `DEFAULT_KNOWLEDGE_LIMITS`: **20 MB** max for Telegram incoming files (`telegramMaxFileBytes`, no Local Bot API server), **50 MB** max for Google Drive & other approved sources (`otherSourceMaxFileBytes`), **5 files** and **200 MB** combined batch ceilings.
  - Updated `validateBatchLimits()` (clamps caller overrides above source ceiling; fails closed to `"telegram"` 20 MB when `source` omitted), `extractDocument(..., { source })`, `downloadTelegramFile()`, and `bot.ts` to replace scattered `10 MB` strings/constants with source-aware limits and clear messages.
- **Telegram long-response splitting (`src/telegram/{message-splitter,store,bot}.ts`, `src/intelligence/interaction/{conversation-service,response-formatter}.ts`):**
  - Created UTF-16-safe, HTML-length-aware `splitTelegramMessage()` reserving headroom for `(i/N)\n` part headers so every delivered part fits `<= 4,096` characters in both plain and HTML modes.
  - Updated `replyAndStore()` to deliver split parts sequentially, persist every chunk to `telegram_messages`, and only fall back from HTML on parse/entity errors (re-throwing network/429 failures as `TelegramDeliveryError`).
  - Removed silent tail truncation from `GET_RESEARCH_INFORMATION` (now preserves `localDocSection` both on AI synthesis and fallback), `/docsearch`, and `applyStylePreferencesToText()`.
- **Database reconciliation & Google Drive OAuth investigation (`PIOS_DOCUMENT_INTELLIGENCE_ALIGNMENT_REVIEW.md`, `PIOS_REMEDIATION_ISSUE_TRACKER.md`):**
  - Documented full repository reconciliation: `src/db/schema.ts` has `24` tables, `_journal.json` has `19` entries (`0000`–`0018`), `drizzle/` has `20` `.sql` files with obsolete orphan `0009_high_hellion.sql` (`conversation_contexts`, zero `src/` refs, historically recorded in `neondb`'s `drizzle.__drizzle_migrations` + empty table noted under `OPS-04`). Identified `OPS-03` tracker inconsistency (line 194 vs lines 61/304/339).
  - Documented Google Drive OAuth readiness: zero Drive OAuth code exists yet; *"Testing"* mode expires refresh tokens in 7 days vs unverified *"In Production"* (`drive.file` sensitive scope, 100-user cap, ₦0 cost).
- **Tests (`scripts/test-knowledge-k0-batch2.ts`, `scripts/test-knowledge-k0.ts`, `scripts/test-document-processing.ts`):**
  - Added 9-test Batch 2 closure & negative-bypass suite (`scripts/test-knowledge-k0-batch2.ts`) and updated Test 5 in `test-knowledge-k0.ts` + oversized assertion in `test-document-processing.ts`.

### Verification summary (Node `v22.24.0`, `0` outbound HTTP)
- `npx tsx scripts/test-knowledge-k0.ts`: exit `0` — **`8/8 PASS`**.
- `npx tsx scripts/test-knowledge-k0-batch2.ts`: exit `0` — **`9/9 PASS`**.
- `npx tsx scripts/test-document-processing.ts`: exit `0` — **`PASS`**.
- `npx tsx scripts/test-telegram-command-routing.ts`: exit `0` — **`15/15 PASS`**.
- `npx tsx scripts/test-phase2-dispatcher-and-free-only.ts`: exit `0` — **`9/9 PASS`**.
- `npm run test:phase3`: exit `0` — **`PASS`**.
- `npm run test:phase5`: exit `0` — **`15/15 PASS`**.
- `npm run test:phase6`: exit `0` — **`73` rows (`58 PASS, 0 FAIL, 0 DIAGNOSTIC_KNOWN_DEFERRED, 15 DIAGNOSTIC_NOW_PASSING`)**.
- `npm run test:safety`: exit `0` — **`22 + 5 + 11 + 8` PASS**.
- `compile_applet` & `lint_applet`: **PASS** (exit `0` after final doc edits).
- **Live DB read-only inspection:** **BLOCKED** (`DATABASE_URL` unset, `.env` absent in sandbox).

## 2026-12-31 — Document Intelligence Phase K0 Batch 1: Foundations, Privacy Hardening & ₦0 Infrastructure Alignment

**Status:** **`PARTIAL` overall** (`K0 Batch 1` code/contracts/offline hardening **`PASS`**; live Neon `OPS-03` + orphan `drizzle/0009_high_hellion.sql` reconciliation **`BLOCKED`** pending authorized read-only DB inspection; no `.git` repository in this environment so local commit could not be created). **Kept strictly separate from the existing 7-phase PIOS remediation roadmap (`K0`–`K7` track). Zero DB migrations created or executed; zero new dependencies; `.env` untouched; zero secrets printed; zero outbound HTTP.**

### Changes applied
- **New K0 domain contracts (`src/knowledge/domain/`):**
  - `src/knowledge/domain/constants.ts`: Canonical K0 constants matching the 90-capability vision (`9` `KNOWLEDGE_DOMAINS`, `4` `SENSITIVITY_LEVELS` + `SENSITIVITY_TO_AI_TIER`, `21` `KNOWLEDGE_RECORD_TYPES`, `11` `REVIEW_LIFECYCLE_STATES`, `6` `DECISION_STATUSES`, `6` `SOURCE_AUTHORITY_LEVELS`, `10` `EPISTEMIC_STATES`, `18` `DOCUMENT_CLASS_LABELS`, and `DEFAULT_KNOWLEDGE_LIMITS`: 50 MB max single file, 20 MB public Telegram `getFile` cap, 5 files/batch, 200 MB combined batch, 30-day deleted-file recovery, 7 daily / 4 weekly backups).
  - `src/knowledge/domain/contracts.ts`: Zod schemas (`evidenceLinkSchema` requiring ≥1 concrete source pointer, `knowledgeRecordHeaderSchema`, `decisionDetailsSchema`, `commitmentDetailsSchema`, `goalDetailsSchema`, `actionProposalHeaderSchema`), provider-independent interfaces (`BlobStore`, `OriginalDocumentStore`, `TranscriptionAdapter`, `EmbeddingIndex`), and `validateBatchLimits()` enforcing the 20 MB public Telegram cap unless `usingLocalTelegramBotApi: true`.
  - `src/knowledge/domain/privacy.ts`: `resolveMaxKnowledgeSensitivity()` (unclassified defaults to `"personal"`, unknown label fails closed to `"confidential"`), `resolveOutboundAiSensitivity()` (`highly_sensitive` sets `externalAiPermitted: false`), and `redactSensitiveSecretsForAi()` (strips `AIza*`, `sk-or-v1-*`, `sk-*`, `re_*`, Telegram bot tokens, `Bearer *`, `postgres(ql)://`).
  - `src/knowledge/domain/index.ts`: Barrel export.
- **Privacy & error-logging hardening (`src/telegram/bot.ts`, `src/intelligence/interaction/conversation-service.ts`, `src/intelligence/playbooks/registry.ts`):**
  - `src/telegram/bot.ts` (`OPS-02`): Redacted bot tokens (`[REDACTED_BOT_TOKEN]`) in the primary `bot.catch()` handler and removed the redundant second `bot.catch()` that was overwriting the 409-polling-conflict handler.
  - `src/intelligence/interaction/conversation-service.ts` (`G-02`): Hardened `summarizeDocumentPassages()` to redact secrets, compute `resolveOutboundAiSensitivity({ hasStoredDocumentExcerpts: true })`, pass `tier: "heavy"`, `task: "document_analysis"`, `sensitivity: privacyGate.sensitivity`, `requiredCapabilities: ["documentAnalysis"]` with untrusted-data framing, and fail closed to local excerpts with honest privacy disclosure when no verified no-train model exists. Hardened `GET_RESEARCH_INFORMATION` to withhold raw stored document excerpts from `"standard"` outbound AI prompts, redact `deepResult.extractedText`, and append local matches separately labeled `**Local stored document matches (withheld from external AI for privacy):**`.
  - `src/intelligence/playbooks/registry.ts`: Kept `research-methodology` at `sensitivity: "standard"` for public research with an inline comment documenting dynamic withholding of stored document excerpts in `conversation-service.ts`.
- **Documentation & tests (`PIOS_DOCUMENT_INTELLIGENCE_ALIGNMENT_REVIEW.md`, `scripts/test-knowledge-k0.ts`):**
  - Appended **Addendum H** documenting verified 2026 ₦0 free-tier limits/caveats (Neon 1 GB + native `pgvector` using MRL-768, Cloudflare R2 card-on-file & uncapped overage caveat, Google Drive 15 GB + 7-day OAuth *"Testing"* expiry caveat, Telegram 20 MB public `getFile` cap vs 50 MB Local Bot API, TinyASR Apache-2.0 CPU-only candidate, `gemini-embedding-01` replacing retired `text-embedding-004`).
  - Added offline 8-test K0 suite `scripts/test-knowledge-k0.ts` (constants, sensitivity truth table, secret redaction, evidence link schema, batch limits, `summarizeDocumentPassages` & `GET_RESEARCH_INFORMATION` privacy regressions, single redacted `bot.catch()`).

### Verification summary (Node `v22.24.0`, `0` outbound HTTP)
- Pre-edit baseline passed (`test-phase2-dispatcher-and-free-only.ts`, `test-document-processing.ts`, `test-phase5-playbook-architecture.ts`: exit `0`).
- `npx tsx scripts/test-knowledge-k0.ts`: exit `0` — **`8/8 PASS` (`0` outbound HTTP)**.
- `npm run test:phase3 && npm run test:phase5 && npm run test:phase6`: exit `0` — **`73` Phase 6 rows (`58 PASS, 0 FAIL, 0 DIAGNOSTIC_KNOWN_DEFERRED, 15 DIAGNOSTIC_NOW_PASSING`)**.
- `npx tsx scripts/test-phase2-dispatcher-and-free-only.ts && npx tsx scripts/test-document-processing.ts && npx tsx scripts/test-telegram-command-routing.ts && npm run test:safety`: exit `0` (`15` Telegram routing, `22 + 5 + 11 + 8` safety checks, `0` outbound HTTP).
- `compile_applet` & `lint_applet`: **PASS** (exit `0`; `tsc --noEmit` and `tsc --noEmit -p scripts/tsconfig.json` clean).
- **Database verification:** **Not run** (zero DB schema/query changes; live Neon `OPS-03` reconciliation blocked in sandbox).

## 2026-12-31 (Reconciled 2027-01-01) — Phase 7: Security and Operational Reliability

**Status:** **`COMPLETE OFFLINE WITH DEFERRED OPERATIONAL RISKS`** — Merged back after Phase K0 overwritten/reverted docs and 3 Telegram/document files (**all Phase K0 features, files, and top-of-log entries preserved intact**). **No Phase 8 created; no Git commands executed; `.env`/`.env.example` untouched; zero secrets or `DATABASE_URL` printed; zero DB writes; zero outbound HTTP.**

### Restored & reconciled code changes (2027-01-01)
- **`src/documents/download-telegram-file.ts`:** Preserved K0 `MAX_TELEGRAM_DOCUMENT_BYTES`/`formatBytesAsMb`; restored Phase 7 `validateTelegramTokenFormat(trimmedToken)` and `redactSensitiveText(err, { knownSecrets: [token, trimmedToken] })` across `getFile()`, `fetch()`, and `reader.read()`.
- **`src/telegram/store.ts`:** Preserved K0 `splitTelegramMessage`/`TelegramDeliveryError`; restored `redactSensitiveText(err)` on delivery error message and DB persistence warning.
- **`src/telegram/bot.ts`:** Preserved K0 `MAX_TELEGRAM_DOCUMENT_BYTES`/`formatBytesAsMb`; restored `gateSlashDestructivePreparation()` (`playbookRegistry`/`loadPlaybook` deps) on `/watch remove`, `/docdelete`, and `/remind cancel`; switched `bot.catch()`, `/brief`, and `message:document` catches to centralized `redactSensitiveText(..., { knownSecrets: [deps.token] })`; replaced all 9 bare silent `catch {}` blocks with redacted error logging.
- **`scripts/test-knowledge-k0.ts` & `scripts/test-knowledge-k0-batch2.ts`:** Aligned Test 8 `bot.catch()` assertion to centralized `redactSensitiveText(...)` and updated Test 6 synthetic token to valid BotFather format so Phase 7 token validation runs ahead of the 20 MB download ceiling checks.
- **Confirmed already intact on disk:** `src/security/redact-error.ts`, `src/health/runtime-status.ts`, `src/server.ts`, `src/index.ts`, `src/config.ts`, `src/scheduler/{worker,handlers}.ts`, `src/email/{resend-client,email-service}.ts`, `src/safety/destructive-confirmations.ts` (`P1-D14`), `scripts/test-phase7-operational-reliability.ts`.

### Documentation reconciled
- Restored Phase 7 & Phase 6 Closure sections in `HANDOVER.md` and `CHANGELOG.md` **after** all Phase K0 entries.
- Restored summary tallies (`29 / 43 / 6 / 2 / 4 / 0 / 1 = 85`), roadmap statuses, `P1-D10`/`P1-D11`/`P1-D14`/`N-11`/`OPS-02`/`OPS-08`, and Section 3.10 (`AUDIT-*`, 6 rows) in `PIOS_REMEDIATION_ISSUE_TRACKER.md` while keeping the K0 `Separate Subsystem Track Note` and K0 `OPS-03` snapshot finding intact.
- Synced stale `P1-D10`/`P1-D11`/`P1-D14` line in `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md`. Retained master `MANUAL_TESTING_GUIDE.md` (102 deduplicated checks, all `NOT STARTED`, superseding deleted `PHASE7_MANUAL_TESTING_GUIDE.md`).

### Verification summary (re-run 2027-01-01, Node `v22.24.0`, `0` outbound HTTP)
- `compile_applet` & `lint_applet`: **PASS** (`tsc --noEmit` + `tsc --noEmit -p scripts/tsconfig.json`).
- `npx tsx scripts/test-phase7-operational-reliability.ts`: exit `0` — **`11/11 PASS`**.
- `npx tsx scripts/test-phase6-audit-remediation.ts`: exit `0` — **`PASS`**.
- `npx tsx scripts/test-telegram-command-routing.ts`: exit `0` — **`16/16 PASS`**.
- `npx tsx scripts/test-knowledge-k0.ts`: exit `0` — **`8/8 PASS`**.
- `npx tsx scripts/test-knowledge-k0-batch2.ts`: exit `0` — **`9/9 PASS`**.
- `npx tsx scripts/test-document-processing.ts`: exit `0` — **`5/5 PASS`**.
- `npm run test:phase6`: exit `0` — **`77` rows (`62 PASS`, `0 FAIL`, `0 DIAGNOSTIC_KNOWN_DEFERRED`, `15 DIAGNOSTIC_NOW_PASSING`)**.
- `npx tsx scripts/test-phase6-mutation-checks.ts`: exit `0` — **`11/11 KILLED`, `0` survived, `0` skipped, `finishCatchFaultInjectionPassed=true`**.
- `npm run test:phase5`: exit `0` — **`15/15 PASS`**.
- `npm run test:safety`: exit `0` — **`22 + 5 + 11 + 8 = 46` checks PASS**.
- **Deferred / owner-blocked:** `OPS-01` (token rotation), `OPS-03` (live Neon journal reconciliation), `OPS-04` (DB hygiene), `OPS-05` (Resend 401), `OPS-07` (live Telegram acceptance), `OPS-08` (backup/restore + doc encryption/OCR/AV policy), `NEW-02` (Node `24.x`).

## 2026-12-31 (Reconciled 2027-01-01) — Phase 6 Closure Remediation Pass

**Status:** **`CLOSED WITH DEFERRED RISKS`** (same-agent verification; external audit & live checks deferred).

### Changes confirmed intact & restored
- **`AUDIT-F-01`:** Central `evaluatePlaybookExecutionGate()` enforcement across `capabilities.ts`, `registry.ts`, `conversation-service.ts`, and restored `gateSlashDestructivePreparation()` on `/watch remove`, `/docdelete`, and `/remind cancel` in `src/telegram/bot.ts`.
- **`AUDIT-F-NEW-01`:** Hedged, deliberative, and reported-past destructive safety guards in `src/intelligence/interaction/intent-resolver.ts`.
- **`AUDIT-F-02`:** Centralized `redactSensitiveText()` (`src/security/redact-error.ts`) and restored Telegram/document error redaction.
- **`AUDIT-F-05`:** `NFKD` + `(?:oppotunity|opportunity)` alternation precedence fix in `src/intelligence/interaction/language-normalizer.ts`.
- **`AUDIT-F-06` & `P1-D10`:** Multi-layer offline network isolation traps (incl. `WebSocket`, `undici`, `node:http`, `node:https`, `node:net`, `node:dns`) in `scripts/offline-test-env.ts`.
- **`AUDIT-WH-01`:** Fail-closed `evaluateWebhookStartupConfig()` in `src/server.ts`.
- **`P1-D11`:** All 10 formerly unguarded legacy scripts and `test-pending-clarifications-db.ts` migrated onto `test-db-guard.ts` (`0` unguarded scripts; `55` `test-*.ts` scripts).
- **Evidence (re-verified 2027-01-01, `0` outbound HTTP):** `test:phase6` (`77` rows: `62 PASS`, `0 FAIL`, `15 DIAGNOSTIC_NOW_PASSING`), `test-phase6-mutation-checks.ts` (`11/11 KILLED`, `finishCatchFaultInjectionPassed=true`), `test-phase6-audit-remediation.ts` (`PASS`).

## 2026-12-31 — Phase 6 Defect-Fix Pass: Safety, Conversation Integrity & AI Reliability

**Status:** **`IMPLEMENTED & VERIFIED OFFLINE — PARTIAL overall`** (same-agent verification; external human audit, live provider/Telegram replay, and Node `24.x` remain pending). Moved 12 `DEFERRED` rows (`I-01`, `I-02`, `E-02`, `N-01`, `NEW-03`, `P1-D01`–`P1-D06`, `P1-D08`) to **`IMPLEMENTED, NOT VERIFIED`**; kept `C-02`, `C-07`, `E-06` as `IMPLEMENTED, NOT VERIFIED`, `N-10` as `PARTIALLY RESOLVED`, and `E-03` as `VERIFIED`. **Phase 7 not started; no Git commands executed; `.env` untouched; zero secrets printed.**

### Changes applied
- **`src/intelligence/interaction/language-normalizer.ts` (`P1-D01`):** Added `.normalize("NFD")` before `.replace(COMBINING_MARKS_RE, "")` in `normalizeForSafetyCheck()`.
- **`src/intelligence/interaction/intent-resolver.ts` (`P1-D01`–`P1-D06`, `P1-D08`):** Removed narrow `hasCombiningMarks` gate before tertiary `safetyNorm` pass (`if (safetyNorm && safetyNorm !== spaced)`); expanded `ACTION_NEGATION_RE` for modal/adverb/pronoun and reported-speech/infinitive negations; added `TRAILING_STANDALONE_NEGATION_RE` guarded by `DESTRUCTIVE_VERB_RE` after `SCOPED_EXCLUSION_PATTERNS`; expanded `EXPLANATORY_OPERATIONAL_RE` with hypothetical verbs, bare noun/gerund `how deletion/cancellation/removal works`, and `U1`–`U6`.
- **`src/intelligence/interaction/conversation-service.ts` (`C-07`, `F-05`/`N-10`):** Moved targetless `isPendingCancellationMessage()` ahead of `!intent` in step `1b` without weakening `analyzeOperationalSafety()`. Wrapped `interpretLanguageUnderstanding()` with `redactDiagnosticError()` (max 200 chars, redacts secrets/URLs/tokens) and envelope validation, plus fallback `resolveIntent()` `try/catch`, failing closed to `controlledInterpretationFallback()`.
- **`src/intelligence/interaction/pending-clarification.ts` (`C-02`, `C-07`):** Implemented clause-splitting compound `isPendingCancellationMessage()` (checking `PENDING_CANCEL_ATOM_RE` before filler stripping; strictly rejecting targeted commands) and `FRESH_NEWS_OR_BRIEF_RE` for verb-led news/brief/digest/summary/headlines requests.
- **`src/ai/language-understanding.ts` (`E-03`):** Changed `controlledInterpretationFallback()` to `{ confidence: 0, source: "deterministic" }` and updated deterministic safety overrides in `arbitrateDestructiveInterpretations()`/`interpretationToResolvedIntent()` to emit `source: "deterministic"`.
- **Tests (`scripts/test-phase6-independent-verification.ts`, new `scripts/test-phase6-defect-fixes.ts`):** Tightened `B-04` to assert `source === "deterministic"` and `confidence === 0`; added 7-group defect-fix regression suite (`BYP-1`–`9`, `U1`–`U6`, 12 destructive-confirmation scenarios, `F-05`/`N-10`, `C-02`, `C-07`, `E-03`).

### Verification summary (Node `v22.24.0` vs declared `24.x`, `0` outbound HTTP)
- `compile_applet` & `lint_applet`: **PASS** (exit `0`).
- `npx tsx scripts/test-phase6-defect-fixes.ts`: exit `0` — **`7/7` groups passed**.
- `npm run test:phase6`: exit `0` — **`73` rows: `58 PASS`, `0 FAIL`, `0 DIAGNOSTIC_KNOWN_DEFERRED`, `15 DIAGNOSTIC_NOW_PASSING`** upstream (`BYP-1`–`7` `negated`, `BYP-8` `explanatory`, `BYP-9` `mixed_ambiguous`, `U1/4/5` `explanatory`, `U2/3/6` `mixed_ambiguous`; `issuedConfirm=false`, `destroyed=0`).
- `npx tsx scripts/test-phase6-mutation-checks.ts`: exit `0` — **`8/8 KILLED`, `0` survived, `0` skipped, `finishCatchFaultInjectionPassed=true`**, temp dir removed.
- Phase 1–5 offline regressions (**12/12 exit `0`**; `test:phase3`, `test:safety`, `test:blackbox` re-run after final `conversation-service.ts` edit).
- **PostgreSQL verification:** **Not re-run** in this pure-logic pass (zero DB/schema/store changes); prior Phase 6 `neondb` 4/4 PASS baseline (`1/40/5/426/0/0`) stands.

## 2026-12-31 — Phase 6: Rebuild Independent Verification (`E-01`–`E-06`, `P1-D10`, `P1-D11`, `P1-D13`, `NEW-02`)

**Status:** **`PARTIAL` (Verification Complete — Zero `src/` Changes)** — `E-03`, `P1-D13` promoted to **`VERIFIED`**; `E-01` moved to `IMPLEMENTED, NOT VERIFIED`; `P1-D10` moved to `PARTIALLY RESOLVED`; `E-02` retained **`DEFERRED`**; `NEW-02` retained **`BLOCKED`** (Node `v22.24.0` vs declared `24.x`). **Phase 7 not started; no 8th phase created.** No Git commands executed; `.env` untouched; zero secrets or connection strings printed; zero historical `eval/reports/*.json` overwritten.

### Changes applied (verification/eval scripts only — zero `src/` edits)
- **`scripts/test-phase6-independent-verification.ts` & `package.json` (`test:phase6`):** Added structured 73-row independent verification matrix covering Sections A–F, 7 cross-phase interaction scenarios, `P1-D13` Unicode hyphen re-verification, and diagnostic probes for `BYP-1`–`BYP-9` & `U1`–`U6`. Result: **`55 PASS`**, **`3 FAIL`** genuine `src/` gaps (`C-02`, `C-07`, `F-05`), **`10 DIAGNOSTIC_KNOWN_DEFERRED`**, **`5 DIAGNOSTIC_NOW_PASSING`** downstream-only (`safety=none`), `0` outbound HTTP.
- **`scripts/test-phase6-mutation-checks.ts`:** Built isolated `/tmp/pios-phase6-mut-*` mutation harness (cleaned up in `finally`) killing **`8/8`** targeted mutants (`M-01`–`M-08`, `0` survived, `0` skipped) and verifying **`finishPlaybookExecution()` DB-failure `catch` branch** via fault injection (`exit=0`, `durablyRecorded: false`, explicit error message).
- **`scripts/eval-language-understanding.ts` & `scripts/eval-ai-first-adversarial-deterministic.ts` (`E-01`, `E-03`):** Added `--dry-run`, `--out <path>`, and `--force` non-overwriting guards (verified both refused overwrite with `exit=1`) and explicit unmatched-fallback metrics (`eval:language --dry-run`: `27/200 = 13.5%`; `eval:ai-first:deterministic --dry-run`: `32/90 = 35.6%`).
- **`scripts/offline-test-env.ts` (`P1-D10`):** Expanded `OFFLINE_CLEARED_ENV_VARS` to clear `OPENROUTER_SITE_URL`, `RESEND_FROM`, `RESEND_TO`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID1`, `TELEGRAM_WEBHOOK_SECRET`, and `AI_MAX_DAILY_COST_USD`. (`undici`/Node network module traps remain open.)

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- `compile_applet` & `lint_applet`: exit `0`.
- `npm run test:phase6`: exit `1` — `55 PASS`, `3 FAIL` (`C-02`, `C-07`, `F-05`), `10 DIAGNOSTIC_KNOWN_DEFERRED`, `5 DIAGNOSTIC_NOW_PASSING` (downstream-only), `0` outbound HTTP.
- `npx tsx scripts/test-phase6-mutation-checks.ts`: exit `0` — **`8/8 KILLED`, `finishCatchFaultInjectionPassed=true`**, temp dir removed.
- `eval:language --dry-run` & `eval:ai-first:deterministic --dry-run`: exit `0`, `0` outbound HTTP; default non-force runs refused overwrite (`exit=1`).
- PostgreSQL `neondb` (`BASELINE_BEFORE === BASELINE_AFTER`: `1/40/5/426/0/0`): `test:confirmations:db` (**9/9 PASS**), `test-pending-clarifications-db.ts` (**5/5 PASS**, omitting empty `RESEND_API_KEY`), `test:phase4:db` (**6/6 PASS**), `test:phase5:db` (**PASS**).
- Regressions (**12/12 exit `0`**, `0` outbound HTTP): `npm test`, `test:intelligence`, `test:safety`, `test:blackbox`, `test:ai-first`, `test:phase3`, `test:phase4`, `test:phase5`, `test-phase2-ai-remediation`, `test-phase2-dispatcher-and-free-only`, `test-ai-infrastructure`, `test-gemini-timeout-fallback`.

## 2026-12-31 — Phase 5: Enforce Playbook Architecture (`P-01`–`P-14`, `L-01`–`L-04`, `N-08`, `N-09`, `NEW-05`–`NEW-07`)

**Status:** **Implemented and Verified Offline + Disposable PostgreSQL Round-Trip (`PASS`)** — `L-02`, `L-03`, `P-08`, `P-13` **`VERIFIED`**; `P-11` **`IMPLEMENTED, NOT VERIFIED`**; `N-08`, `NEW-07` **`PARTIALLY RESOLVED`** (instruction bodies remain natural-language guidance under strict code-enforced contracts). **Phases 6 and 7 not started; no 8th phase created.** No Git commands executed; `.env` untouched; zero secrets or connection strings printed.

### Changes applied
- **Live frontmatter contradiction fixed (`playbooks/core/reminder-management.md`):** Changed `requiresOwnerApprovalFor: []` to `requiresOwnerApprovalFor:\n  - cancel_reminder` to match `PLAYBOOK_REGISTRY`.
- **Authoritative capability manifest & unified gate (`src/intelligence/playbooks/capabilities.ts`):** Added `RUNTIME_CAPABILITY_MANIFEST` (14 implemented + 14 planned capabilities), `DESTRUCTIVE_INTENT_APPROVAL_MAP`, `verifyPlaybookCapabilities()`, and `evaluatePlaybookExecutionGate()` enforced for **all** playbooks before `startPlaybookExecution()`. Fails closed on missing/malformed `frontmatter` or `frontmatter.intents` (returning `playbook_load_failed` instead of crashing with `TypeError`), inactive status, unsupported intent, unavailable capability, undeclared approval, or mismatched approval.
- **Registry, loader, resolver, executor hardening (`src/intelligence/playbooks/{types,registry,loader,resolver,executor}.ts`):** Added `PLAYBOOK_INTENT_PRECEDENCE`, optional `priority?: number`, `RejectedPlaybookRecommendation`, strict `validateRegistry()`, inline `[]` frontmatter parsing, strict registry↔frontmatter parity checks (`name`, `description`, `intents`, `requiredCapabilities`, `toolboxAssets`, `qualityChecks`, `requiresOwnerApprovalFor`), non-blocking rejected recommendation tracking with explicit `ambiguous` tie blocking, and `durablyRecorded: false` reporting on finish persistence failure *(the `finishPlaybookExecution()` database-failure `catch` branch was code-reviewed only and not fault-injection tested; Test 16 exercised the `!record.durablyRecorded` path)*.
- **Orchestrator enforcement (`src/intelligence/interaction/conversation-service.ts`):** Replaced the hard-coded 8-item destructive-only `Set` with `evaluatePlaybookExecutionGate()` for ALL playbooks (including `/confirm <uuid>` translated by `src/telegram/handle-text-message.ts`), handled `ambiguous` resolutions without creating execution records, and enriched `playbook_executions.input_summary` (`jsonb`, no migration required) with `selectionReason`, `rejectedRecommendations`, `capabilityCheck`, `approvalCheck`, `frontmatterValidated`, and `validatedAssets`.
- **Tests (`package.json`, `scripts/test-phase5-playbook-architecture.ts`, `scripts/test-phase5-playbooks-db.ts`, plus updated partial `loadPlaybook` stubs in `scripts/test-adversarial-destructive-safety.ts`, `scripts/test-phase1-critical-followup.ts`, and `scripts/test-phase1-targeted-remediation.ts`):** Added `test:phase5` (15 groups covering all 16 scenarios) and `test:phase5:db` (real PostgreSQL round-trip + fresh `pg.Client` read-back + exact baseline teardown).

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- `compile_applet` & `lint_applet` (`tsc --noEmit && tsc --noEmit -p scripts/tsconfig.json`): exit `0`.
- `npm run test:phase5`: exit `0` — **`PASS` (15/15 groups covering scenarios 1–16, `0` outbound HTTP)**.
- `npm run test:phase5:db`: exit `0` — **`PASS` on authorized `neondb`** (verified `NODE_ENV=test` guard blocks DB writes; verified `startPlaybookExecution`, `finishPlaybookExecution`, `updatePlaybookDeliveryStatus` SQL and fresh `pg.Client` read-back of enriched `input_summary`; teardown restored exact baseline `playbook_executions=426`; `0` outbound HTTP).
- `npm run test:intelligence`: exit `0` — **`PASS` (19 + 24 + 10 + 6 = 59 checks, `0` outbound HTTP)**.
- `npm run test:safety`: exit `0` — **`PASS` (4 suites, `0` outbound HTTP)**.
- `npm run test:phase3`: exit `0` — **`PASS` (6/6 + 1/1, `0` outbound HTTP)**.
- `npm run test:phase4`: exit `0` — **`PASS` (6/6 + 1/1, `0` outbound HTTP)**.
- `npm test`: exit `0` — **`PASS` (7 suites, `0` outbound HTTP)**.

## 2026-12-31 — Phase 4: Final PostgreSQL Verification (`I-08`, `N-03`, `N-04`, `P1-D07`)

**Status:** **PostgreSQL + Offline Verification Complete (`PASS`)** — `I-08`, `N-03`, `N-04`, `P1-D07` **`VERIFIED`** (`NEW-04`, `P1-D13` remain `IMPLEMENTED, NOT VERIFIED` pending independent Phase 6 audit; live Telegram delivery was **not** tested — mocked transport only). **Phase 5 not started; no 8th phase created.** No Git commands executed; `.env` untouched; zero secrets or connection strings printed.

### Test-harness corrections (`scripts/test-phase4-reminders-db.ts`)
- **Initial run finding:** Test 5 (`DB N-04 stale snapshot & concurrent cancellation race fail closed`) failed because the synthetic title embedded a full random UUID (`DB Snapshot Race ${suffix}`), which `resolveIntent()` intentionally extracted as `reminderReference.reminderId` instead of searching by title (UUID precedence over title search is expected safety behavior). Replaced with a 10-char non-UUID hex tag (`shortTag`).
- **Coverage strengthened (zero `src/` modifications):** Added baseline/post-run verification for all 3 affected tables (`reminders`, `scheduled_deliveries`, `scheduler_jobs`), separate `pg.Client` connection read simulating process restart, invalid update rejection (blank title, invalid timezone), explicit `cancelReminder()` terminal-state lifecycle check, future-reminder exclusion, cancelled/completed recovery exclusion, mid-failure `status === "pending"` check on partial `both` delivery, and bounded 5-attempt retry exhaustion check.

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- Target DB confirmed read-only before mutation: `neondb` (`PostgreSQL 18.7`, host `ep-late-haze-zah4oxqe-pooler.c-2.eu-west-2.aws.neon.tech`); baseline counts `reminders=1` (existing row `status="cancelled"`, `next_notify_at=null`), `scheduled_deliveries=40`, `scheduler_jobs=5`; indexes `reminders_chat_status_idx`, `reminders_due_idx`, `scheduled_deliveries_idempotency_key_unique` confirmed.
- Guard env passed process-locally only (no `.env` edits; AI/Telegram/Resend keys excluded): `NODE_ENV=test`, `PIOS_DISABLE_ENV_FILE=true`, `PIOS_ALLOW_DB_TESTS=true`, `DATABASE_URL` + `PIOS_TEST_DATABASE_URL` (same authorized URL), `PIOS_ALLOW_SAME_URL_TEST_DB=true`, `PIOS_CONFIRM_TEST_DB_NAME=neondb`.
- `npm run test:phase4:db` (initial run): exit `1` — **4/5** passed (Test 5 UUID-in-title bug); post-run cleanup verified baseline counts unchanged (`1 / 40 / 5`).
- `npm run test:phase4:db` (re-run after test harness fix): exit `0` — **`PASS` (6/6 PostgreSQL tests, `0` outbound HTTP requests, clean teardown verified `reminders=1`, `scheduled_deliveries=40`, `scheduler_jobs=5`, `0` leftover synthetic rows)**.
- `npm run test:phase4`: exit `0` — **`PASS` (6/6 unit + 1/1 black-box acceptance, `0` outbound HTTP)**.
- `compile_applet` & `lint_applet`: exit `0`.
- Prior unmodified offline suites preserved from same day: `npm test` (`7/7`), `npm run test:intelligence` (`59` checks), `npm run test:safety` (`46` checks), `npm run test:phase3` (`6/6 + 1/1`), all exit `0`, `0` outbound HTTP.

## 2026-12-31 — Phase 4: Repair Reminders (`P1-D07` / `N-03`, `P1-D13`, `I-08`, `N-04`, `NEW-04`)

**Status:** **Implemented and Verified Offline (`PASS`); Live PostgreSQL Reminder Suite (`npm run test:phase4:db`) `BLOCKED`** (`PIOS_ALLOW_DB_TESTS` and `PIOS_TEST_DATABASE_URL` unset; only `DATABASE_URL` is present in `.env`, so the existing DB was not touched). **Phase 5 not started; no 8th phase created.** `.env` and runtime secrets untouched; zero secrets printed. Note: workspace is **not** a Git repository (`git status -s` exits `128`), so no local Git commit could be created.

### Changes applied
- **Unicode-obfuscated UUID rejection (`P1-D13` — `src/intelligence/interaction/language-normalizer.ts`):** Expanded `UNICODE_HYPHEN_RE`, added `UNICODE_HYPHEN_TEST_RE`, updated `NO_ONE_UNICODE_HYPHEN_RE`, and broadened `CORRUPTED_UUID_RE` / `findCorruptedUuids()` to catch Unicode hyphen/dash lookalikes (`\u2010`–`\u2015`, `\u2212`), invisible format chars, and combining marks on UUID-shaped tokens (`{36,}`).
- **Multi-reminder fail-closed parsing (`P1-D07` / `N-03` — `src/intelligence/interaction/intent-resolver.ts`, `src/ai/language-understanding.ts`):** Added and exported `hasMultiReminderTargets()`, hardened `extractReminderQuery()` against multi-target and numeric/plural fallback, guarded `LIST_REMINDERS` against destructive/mutating verbs (so `"Cancel all my reminders"` does not match `LIST_REMINDERS`), enforced fail-closed clarification across `COMPLETE_REMINDER`/`CANCEL_REMINDER`/`UPDATE_REMINDER`, expanded `CREATE_REMINDER`/`UPDATE_REMINDER` schedule detection, and added `corruptedUuidInInput`/`multiReminderInInput` fail-closed guards in `interpretationToResolvedIntent()`.
- **Reminder parsing, natural dates, timezone safety & updates (`src/reminders/reminder-parser.ts`):** Added `MONTH_INDEX`/`MONTH_PATTERN`, `isValidCalendarDate()`, bounded 400-step `advanceRecurrenceToFuture()`, `parseMonthDayPart()`, `resolveTimeZoneFromText()` (explicit timezone phrases/IANA IDs only — bare city names such as `"London office"` no longer flip timezone), `stripScheduleAndMetadataTokens()`, `REMINDER_LEAD_RE`, `"next week"`, past-date/zero-offset/invalid-date rejection, and exported `ParsedReminderUpdate` + `parseReminderUpdate()` (title/rename, date-only, time-only, pause/resume, recurrence, urgency, channel, timezone override). Fixed leading period stripping (`/^[\s,.:;-]+|[\s,.:;-]+$/g`) in `stripScheduleAndMetadataTokens()` and `cleanReminderTitle()` after spoken-daypart merges (`"8 in the morning."` previously left `". to submit..."` in titles), and aligned the no-change clarification prompt (`"When should I move ... to, or what would you like to change? ..."`).
- **Reminder store & delivery reliability (`src/reminders/reminder-store.ts`, `src/scheduler/handlers.ts`):** Added `MAX_REMINDER_DELIVERY_ATTEMPTS = 5`, `DEFAULT_REMINDER_CLAIM_LEASE_MS`, `REMINDER_RETRY_DELAYS_MS = [60_000, 120_000, 300_000, 600_000]`, `computeReminderRetryDelayMs()`, strict `UUID_RE` checks, `ACTIVE_OR_PAUSED_STATUSES`/`COMPLETABLE_STATUSES`/`MUTABLE_STATUSES` transition guards, validation in `createReminder()`/`updateReminderSchedule()`, defensive cloning in memory, reset of `deliveryAttempts`/`lastError` on reschedule, lease recovery (`leaseMs`/`nextNotifyAt: leaseUntil`) in `claimDueReminders()`, and bounded future recurrence advancement with attempt reset in `finalizeReminderDelivery()`. Added `reserveOrReclaimDelivery()` and exported `runDeliverRemindersJob()` + `clearInMemoryDeliveriesForTest()` with per-channel idempotency so partial failure on `both` retries only the failed channel without duplicating Telegram delivery.
- **Conversation & Telegram `/remind` parity (`src/intelligence/interaction/conversation-service.ts`, `src/telegram/bot.ts`):** Wired `UPDATE_REMINDER` through `parseReminderUpdate()` preserving `pendingTitle` across clarifications and displaying Title/Due/Status/Repeats/Channel. Added `/remind` context updates (`reminder_list`, `lastReminderId`/`lastReminderTitle`), `pause`/`resume`/`unpause`, `update`/`reschedule`/`move`/`rename`, corrupted UUID rejection, `isMultiOrPluralCommandRef()` rejecting bare plural/quantifier targets (`both`, `all`, `every`, `multiple`, `several`, `them`, `these`, `those`), and stale/ambiguous lookup messages.
- **Tests (`package.json`, `scripts/test-layer11-reminders-retention.ts`, `scripts/test-phase4-reminders-unit.ts`, `scripts/test-phase4-blackbox-acceptance.ts`, `scripts/test-phase4-reminders-db.ts`):** Added `test:phase4` and `test:phase4:db` scripts; updated Layer 11 retry backoff test; added 6 unit tests, 1 black-box acceptance scenario, and 5 DB-guarded PostgreSQL tests (fixed `bot.botInfo` stubs, `defaultContextStore` usage, `SendTrackedEmailResult` mock shapes, `schema.ts` table names, `schedulerJobs.runAt`, and `pool.end()` teardown).

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- `npm run lint` (`tsc --noEmit && tsc --noEmit -p scripts/tsconfig.json`): exit `0`.
- `npm run build` (`tsc`): exit `0`.
- `npm test`: exit `0` — **`PASS`** (7 suites, incl. 15 Telegram routing, 17 SSRF/security, 7 acquisition/search, 6 email; `0` outbound HTTP).
- `npm run test:intelligence`: exit `0` — **`PASS`** (19 intent/time-window, 24 conversational-context, 10 playbooks/toolbox/quality-gates, 6 Layer 11 reminder/retention; `0` outbound HTTP).
- `npm run test:safety`: exit `0` — **`PASS`** (22 adversarial, 5 Phase 1 follow-up, 11 targeted Phase 1, 8 Phase 1 audit remediation; `0` outbound HTTP).
- `npm run test:phase3`: exit `0` — **`PASS`** (6/6 context & state + 1/1 black-box E2E; `0` outbound HTTP).
- `npm run test:phase4`: exit `0` — **`PASS`** (6/6 unit + 1/1 black-box acceptance; `0` outbound HTTP).
- `npm run test:phase4:db`: **not executed (`BLOCKED`)** — `PIOS_ALLOW_DB_TESTS` and `PIOS_TEST_DATABASE_URL` are not configured in this environment.

## 2026-12-30 — Phase 3: Final PostgreSQL Verification (`C-03`–`C-05` & Migration `0018`)

**Status:** **PostgreSQL + Offline Verification Complete (`PASS`)** — `C-03`, `C-04`, `C-05`, `C-06` **`VERIFIED`** (`C-01`, `C-02`, `C-07` offline verified; live Telegram & live AI/doc+reminder DB probes deferred). **Phases 4–7 not started; no 8th phase created.** `.env` and `drizzle.__drizzle_migrations` untouched; zero secrets printed.

### Changes applied
- **Lifecycle state & transition hardening (`src/db/schema.ts`, `src/intelligence/interaction/pending-clarification.ts`):** Added `"superseded"` to `PendingClarificationStatus` (`"active" | "resolved" | "cancelled" | "superseded" | "expired"`); updated `save()` to transition stale expired rows to `"expired"` and prior active rows to `"superseded"`; hardened `transition()` with a runtime target-status allowlist (`resolved`, `cancelled`, `superseded`, `expired`), strict UUID validation (`UUID_RE` avoiding Postgres `22P02` errors), and expiry enforcement preventing resolution of expired rows.
- **Database verification & migration tooling (`scripts/apply-0018-pending-clarifications.ts`, `scripts/test-pending-clarifications-db.ts`, `scripts/test-phase3-context-and-state.ts`, `scripts/test-phase3-blackbox-acceptance.ts`):** Applied `drizzle/0018_pending_clarifications.sql` transactionally to confirmed dev/test `neondb`; added comprehensive PostgreSQL integration suite covering cross-connection persistence, `chatId` ownership/isolation, same-chat superseding, TTL expiry, and all 5 lifecycle states plus disallowed transition rejection; expanded Phase 3 offline regression assertions.

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- `npx tsx scripts/apply-0018-pending-clarifications.ts`: exit `0` — created `public.pending_clarifications` (14 columns, PK, `pending_clarifications_chat_status_expires_idx`) & `telegram_messages_chat_created_idx`; verified `drizzle.__drizzle_migrations` untouched (`count=13`, `max_created_at=1798350000000` / `OPS-03`).
- `npx tsx scripts/test-pending-clarifications-db.ts`: exit `0` — **`PASS` (5/5 PostgreSQL checks; synthetic cleanup verified 0 leftover rows)**
- `npm run test:confirmations:db`: exit `0` — **`PASS` (9/9 PostgreSQL confirmation lifecycle checks against confirmed dev/test `neondb`)**
- `npm run test:phase3`: exit `0` — **`PASS` (6/6 + 1/1, 0 outbound HTTP)**
- Regression suites (`npm test`, `test:safety`, `test:intelligence`, `test:blackbox`, `test:ai-first`): all exit `0`, `0` outbound HTTP.
- `compile_applet` & `lint_applet`: exit `0`.

## 2026-12-30 — Phase 3: Repair Context and Conversation State (`C-01`–`C-07`)

**Status:** **Implemented and Verified Offline; Live PostgreSQL Verification `BLOCKED`** (`PIOS_TEST_DATABASE_URL` unset; shared `neondb` untouched). **Phases 4–7 not started; no 8th phase created.** No Git commands executed; `.env` and runtime secrets untouched.

### Changes applied
- **Database schema & migration (`src/db/schema.ts`, `drizzle/0018_pending_clarifications.sql`, `drizzle/meta/_journal.json`):** Added `telegram_messages_chat_created_idx`, extended `MessageContextType` with `"document_results" | "reminder_list"`, and added the `pending_clarifications` table (`kind`, `status`, `payload`, `expires_at timestamptz NOT NULL`, chat/status/expiry indexes). Registered migration index `18` in Drizzle journal.
- **Persistent pending clarification & bounded history (`src/intelligence/interaction/pending-clarification.ts`, `src/intelligence/interaction/history-context.ts`, `src/intelligence/interaction/context-resolver.ts`):** Implemented PostgreSQL + in-memory parity `defaultPendingClarificationStore` enforcing `chatId` scoping (`C-05`), TTL expiry transitioning expired rows to `"expired"` (`C-04`), atomic active-row superseding, cancellation/correction helpers, bounded recent conversation history (`<= 6` turns, `<= 320` chars/turn, `<= 1600` total chars) with fresh-topic context suppression, and `STORY_CONTEXT_TYPES` filtering so document/reminder/watch lists do not pollute story disambiguation.
- **Document follow-up resolvability (`C-01` — `src/documents/store-document.ts`, `src/intelligence/interaction/intent-contract.ts`, `src/intelligence/interaction/intent-resolver.ts`, `src/ai/language-understanding.ts`, `src/telegram/bot.ts`, `src/intelligence/interaction/conversation-service.ts`):** Added tokenized document search fallback, `getStoredDocumentWithTextById`, `searchWithinDocument`, `position`/`sectionQuery` fields on `documentReferenceSchema`, upload context persistence in `bot.ts`, story-vs-document guardrails, and `document_disambiguation` multi-match clarification + section summarization.
- **Reminder resolvability & explicit reply precedence (`C-02`, `C-06`, `C-07` — `src/reminders/reminder-store.ts`, `src/reminders/reminder-parser.ts`, `src/intelligence/interaction/conversation-service.ts`):** Updated `findReminderByReference` to return `status: "stale"` for completed/cancelled/sent IDs; set `lastReminderId` on `LIST_REMINDERS` only for single-item results; added spoken daypart parsing (`"8 in the morning"`, `"7:30 in the evening"`, etc.); implemented multi-turn `create_reminder` and `update_reminder` clarification resumption (handling meridiem ambiguity and valid schedule-only fragments); preserved explicit Telegram reply precedence over pending/implicit state and `CONFIRM <uuid>` gates on all destructive intents.
- **Tests (`scripts/test-phase3-context-and-state.ts`, `scripts/test-phase3-blackbox-acceptance.ts`, `package.json`):** Added `npm run test:phase3` covering schema/migration SQL & `QueryBuilder` checks, `C-04`/`C-05` expiry & chat isolation, `C-01` document follow-ups & section narrowing, `C-02` stale reminder rejection & list safety, `C-03`/`C-06`/`C-07` simulated-restart persistence + reply precedence + `CONFIRM` non-bypass, history truncation, and full black-box E2E session flows with simulated AI outage and malformed AI fallback.

### Verification summary (Node `v22.24.0` vs declared `24.x`, `0` outbound HTTP requests)
- `npm run test:phase3`: exit `0` — **`PASS` (6 unit/integration + 1 black-box E2E)**
- `npm run eval:language`: exit `0` — **`PASS` (200 examples; `accuracy: 0.73`, `macroF1: 0.737`, `clarificationAccuracy: 0.89`, `contextualReferenceAccuracy: 0.995`; updated `eval/reports/language-understanding-after.json`)**
- `npm test`: exit `0` — **`PASS` (7 suites)**
- `npm run test:safety`: exit `0` — **`PASS` (4 suites, 46 checks)**
- `npm run test:intelligence`: exit `0` — **`PASS` (59 checks)**
- `npm run test:blackbox`: exit `0` — **`PASS` (6 suites)**
- `npm run test:ai-first`: exit `0` — **`PASS`**
- `npx tsx scripts/test-phase2-ai-remediation.ts`: exit `0` — **`PASS` (8/8)**
- `npx tsx scripts/test-phase2-dispatcher-and-free-only.ts`: exit `0` — **`PASS` (9/9)**
- Live PostgreSQL verification of `drizzle/0018_pending_clarifications.sql` and DB store queries: **`BLOCKED`** (`PIOS_TEST_DATABASE_URL` unset).

## 2026-12-30 — Phase 2 Completion: Unconditional OpenRouter Free-Only, Intelligent Dispatcher, Playbook AI Requirements & `/ai` Status

**Status:** **Phase 2: Accepted with Deferred Defects** (offline suites **8/8**, `compile_applet`, and `lint_applet` all exit `0` with `0` outbound HTTP requests). Live Gemini/OpenRouter probes, live DB ledger persistence, `I-09` (time-window/style parameter preservation), and Node `24.x` (`NEW-02`) remain **NOT VERIFIED / DEFERRED**. **Phases 3–7 not started; no 8th phase created.** No Git commands executed; `.env`, runtime secrets, and `eval/reports/*` untouched.

### Changes applied
- **Absolute OpenRouter Free-Only Policy (`src/ai/ai-policy.ts`, `src/ai/model-registry.ts`, `src/ai/openrouter-provider.ts`, `src/ai/orchestrator.ts`, `src/intelligence/interaction/system-introspection.ts`):** Removed `openai/gpt-4o-mini` and `meta-llama/llama-3.3-70b-instruct` from `AI_ALLOWED_MODELS` (now 15 active free-only models; 2 paid OpenRouter records retained in `MODEL_REGISTRY` solely as permanently blocked reference entries). Enforced `isOpenRouterVerifiedFree()` unconditionally before any allowlist or flag (`AI_ALLOW_PAID_MODELS`, `allowPaid`, `AI_MAX_DAILY_COST_USD`, or `:free` suffixes can never enable paid/unverified OpenRouter models). Always sends `max_price: { prompt: 0, completion: 0 }`. Added `UNVERIFIED_MODEL_CANDIDATES` (8 excluded unverified user-supplied IDs/aliases).
- **Conservative Privacy Eligibility (`src/ai/model-registry.ts`, `src/ai/openrouter-provider.ts`, `src/ai/ai-provider.ts`):** Added `PrivacyPolicy`, `getEffectivePrivacyPolicy()`, `isPrivacyEligible()`, and `sensitivity?: AiDataSensitivity`. Blocks `"unknown"` and `"verified_may_train"` models for `sensitivity: "sensitive"` payloads (HTTP `403` `ModelUnavailableError` on OpenRouter; `data_collection: "deny"` when sensitive).
- **Capability-Aware Dispatcher & Deterministic Fallback (`src/ai/dispatcher.ts`, `src/ai/model-registry.ts`):** Added `dispatchAiTask()`, `validateDispatchCandidate()`, `classifyAiFailure()` (`provider_failure` vs `task_quality_failure` vs `policy_blocked`), `getDispatcherHealthSnapshot()`, and `resetDispatcherStatsForTest()`. Uses routine Gemini primary + verified-free OpenRouter secondary, bounded attempts/timeouts, Zod output validation, independent hard-policy validation of every recommendation, simple-task AI-dispatch bypass, deterministic fallback (never a single point of failure), defer recommendation when no eligible model exists, and separate `task: "dispatch"` telemetry. Added optional `checkProviderConfigured?: boolean` (default `true`) to `getOrchestratedCandidates()`.
- **Playbook AI Requirements (`src/intelligence/playbooks/types.ts`, `src/intelligence/playbooks/registry.ts`):** Added optional `PlaybookAiRequirements` and populated `aiRequirements` on all 6 active playbooks (`document-intelligence` conservatively marked `sensitivity: "sensitive"`). All existing IDs, intents, and owner-approval rules preserved.
- **Observability, Secret Redaction & Telegram `/ai` (`src/ai/usage-ledger.ts`, `src/telegram/ai-status.ts`, `src/telegram/bot.ts`):** Added additive in-memory observability fields on `AiUsageEntry` (zero DB schema changes) and `redactErrorSummary()` redacting `AIza...`, `sk-or-...`, and `Bearer ...` in `errorSummary` and `fallbackReason`. Added owner-restricted `/ai` command reporting all 12 required operational sections without secrets and clearly distinguishing PIOS estimates from unverified provider quotas.
- **Tests:** Updated `scripts/test-ai-infrastructure.ts` and `scripts/test-phase2-ai-remediation.ts` to assert unconditional OpenRouter free-only enforcement under all overrides. Added `scripts/test-phase2-dispatcher-and-free-only.ts` (9 checks).

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- `scripts/test-phase2-dispatcher-and-free-only.ts`: exit `0` — **`PASS` (9/9)**
- `scripts/test-phase2-ai-remediation.ts`: exit `0` — **`PASS` (8/8)**
- `scripts/test-ai-infrastructure.ts`: exit `0` — **`PASS` (10/10)**
- `scripts/test-gemini-timeout-fallback.ts`: exit `0` — **`PASS` (6/6)**
- `scripts/test-ai-task-routing.ts`: exit `0` — **`PASS`**
- `scripts/test-telegram-command-routing.ts`: exit `0` — **`PASS` (15/15)**
- `scripts/test-blackbox-acceptance.ts`: exit `0` — **`PASS` (6/6 suites)**
- `scripts/test-playbooks-toolbox-quality-gates.ts`: exit `0` — **`PASS` (10/10)**
- `compile_applet` & `lint_applet` (`tsc --noEmit && tsc --noEmit -p scripts/tsconfig.json`): exit `0`

### Documentation & Architecture Plan
- Added verified Telegram Rich Messages assessment (`grammy 1.48.1`, `@grammyjs/types 5.2.0`, native methods/limits, business-only caveat for `sendChecklist`, plain-text fallback, Phase 5/7 placement with no 8th phase), Phases 3–7 dependency plan, and all 6 ready-to-use future prompts in `HANDOVER.md`.

## 2026-12-30 — Phase 2: Gemini and OpenRouter Critical Remediation

**Status:** **Implemented and verified offline** (`0` outbound HTTP requests); live Gemini/OpenRouter calls, live DB ledger/spend-cap persistence, and Node `24.x` remain **NOT VERIFIED**. **Phase 3 not started.** No Git commands executed; `.env`, runtime secrets, and `eval/reports/*` untouched.

### Changes applied
- **Exact 4-key Gemini mapping & quota pools (`src/config.ts`, `src/ai/gemini-keys.ts`):** Mapped `gemini-key-1 <- GEMINI_API_KEY1`, `gemini-key-2 <- GEMINI_API_KEY_2`, `gemini-key-3 <- GEMINI_API_KEY_1`, `gemini-key-4 <- GEMINI_API_KEY_3`; removed `GEMINI_API_KEY_4` from `envSchema` and destructured generic `GEMINI_API_KEY` out of exported `config` (`"GEMINI_API_KEY" in config === false`). Defaulted quota pools to distinct `gemini-pool-1..4` (preserving explicit `GEMINI_KEY_*_QUOTA_POOL` overrides). Added `detectDuplicateKeySlots()`, `getFirstConfiguredGeminiKey()`, duplicate-key skipping + auth-quarantine propagation across identical raw keys, cooling-key pool deduplication (`seenPools`), and `uniqueKeyCount` / `duplicateKeyCount` on `getSharedQuotaPoolSummary()`.
- **Fail-closed paid-model policy & spend cap (`src/ai/ai-policy.ts`, `src/ai/model-registry.ts`, `src/ai/openrouter-provider.ts`, `src/ai/orchestrator.ts`):** `isModelAllowedByPolicy()` fails closed (`config.AI_ALLOW_PAID_MODELS === true && options.allowPaid !== false`). Removed `:free` suffix trust in `openrouter-provider.ts` (requires `meta?.costTier === "free"`). Treated `AI_MAX_DAILY_COST_USD <= 0` as blocking paid spend (not unlimited) and enforced positive spend caps centrally in both orchestrator and `openRouterProvider.generate()`. Fixed explicit `null` `estimatedCostUsd` to fall back to `estimateCostUsd()`.
- **Fail-closed Playground auth (`src/playground/playground-routes.ts`):** Unset `PLAYGROUND_ACCESS_TOKEN` now returns HTTP `503` (never public), missing/wrong token returns `401`, valid Bearer token allowed, disabled Playground returns `404`; tokens are never echoed.
- **Fallback, structured output, health & timeouts (`src/ai/ai-provider.ts`, `src/ai/gemini-provider.ts`, `src/ai/openrouter-provider.ts`, `src/ai/count-model-requests.ts`, `src/ai/orchestrator.ts`):** Mapped non-auth Gemini HTTP `400`/4xx to `ModelUnavailableError(..., false, { statusCode })` so fallback continues to OpenRouter while auth errors remain `ModelAuthError`. Enforced `requireStructuredOutput: Boolean(request.jsonSchema)` in legacy, `strictSingleModel`, `getOrchestratedCandidates()`, and `options.registeredModels` modes (excluding `google/gemma-4-31b-it:free` and `google/gemma-4-26b-a4b-it:free`). Added cross-request `openRouterHealthBySlot` quarantine (`30m` auth TTL, `15m` credits/free-quota TTL, cleared on success/TTL expiry) and in-memory pool-scoped RPM/daily helpers (`count-model-requests.ts`, zero DB schema changes). Decoupled Gemini from DB model-level `filterModelsWithRoom()` and global `markModelRateLimited()`. Preserved `30_000` ms default timeout, read `config.AI_REQUEST_TIMEOUT_MS` in both providers, added `totalTimeoutMs` (`60_000` ms default) deadline clamping per-attempt timeouts, and skipped retry sleep when `timeoutMs <= RETRY_DELAY_MS` (`1_500` ms).
- **Registry, introspection & cleanup (`src/ai/model-registry.ts`, `src/ai/available-gemini-models.ts`, `src/intelligence/interaction/system-introspection.ts`, `src/ai/gemini-provider.ts`, `src/ai/openrouter-provider.ts`):** Preserved all 17 models in `MODEL_REGISTRY` / `AI_ALLOWED_MODELS`; marked `gemini-3.5-flash` `catalogOnly: true`; normalized `getRegisteredModel()` (`trim().toLowerCase()`); marked `available-gemini-models.ts` legacy compatibility; updated `system-introspection.ts` to report both Gemini and OpenRouter from `MODEL_REGISTRY` with `catalogOnly` and quota-pool duplicate summaries (keeping `Configured catalog:` label); added `AIza`/`sk-or-`/`Bearer` redaction in `gemini-provider.ts`, blank prompt rejection, and `!text.trim()` check on both providers; added timeout catch around `res.json()` in `fetchOpenRouterCatalogue()`.
- **Scripts & tests:** Updated `scripts/ask-gemini-one-question.ts` & `scripts/list-gemini-models-for-my-key.ts` to the exact 4 env var names (`P1-D12`); fixed `scripts/test-gemini-timeout-fallback.ts` (`fetchTrap.reinstall()` before checks 5–6, explicit dummy `apiKey` on direct checks 1–4 — `P1-D09`); updated `scripts/test-ai-infrastructure.ts`, `scripts/test-phase1-audit-remediation.ts`, `scripts/test-phase1-targeted-remediation.ts`; created `scripts/test-phase2-ai-remediation.ts` (8 offline tests).

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- `scripts/test-phase2-ai-remediation.ts`: exit `0` — **`PASS` (8/8)**
- `scripts/test-ai-infrastructure.ts`: exit `0` — **`PASS` (10/10)**
- `scripts/test-gemini-timeout-fallback.ts`: exit `0` — **`PASS` (6/6)**
- `scripts/test-ai-task-routing.ts`: exit `0` — **`PASS`**
- `scripts/test-phase1-audit-remediation.ts`: exit `0` — **`PASS` (8/8)**
- `scripts/test-phase1-targeted-remediation.ts`: exit `0` — **`PASS` (11/11)**
- `scripts/test-blackbox-acceptance.ts`: exit `0` — **`PASS` (6/6 suites)**
- Live Gemini/OpenRouter calls, live DB ledger/spend-cap persistence, and `scripts/test-ask-ai-with-fallback.ts` were **not** executed.

## 2026-12-30 — Central Issues and Verification Register Consolidated

- Documentation-only consolidation of [PIOS_REMEDIATION_ISSUE_TRACKER.md](PIOS_REMEDIATION_ISSUE_TRACKER.md) (85 documented issues preserving all 63 original IDs `I-01..13`, `C-01..07`, `P-01..14`, `E-01..06`, `L-01..04`, `N-01..12`, `NEW-01..07`, plus `P1-D01`–`P1-D14` and `OPS-01`–`OPS-08`; 15 test/verification groups).
- Administrative decision recorded: **Phase 1: Accepted with Deferred Defects** (latest independent audit verdict remains **`FAIL`**; Phase 2 **Repair the AI Contract** not started).
- No source code, test implementations, configuration, `.env`, secrets, or `eval/reports/*` files were modified; no Git commands or live external calls were made.

## 2026-12-29 — Phase 1 Post-Audit Safety Fixes & Offline Test Isolation

**Phase 1 status:** **Implemented, awaiting independent Phase 1 verification** (NOT marked verified; Phase 2 NOT started; no Git commands executed).

### Root causes & fixes applied
- **Curly apostrophes & negated-subject bypasses (`src/intelligence/interaction/language-normalizer.ts`, `src/intelligence/interaction/intent-resolver.ts`):** Added `normalizeApostrophes()` (`\u2018`, `\u2019`, `\u2032`, `\u02BC` -> `'`) and extended `ACTION_NEGATION_RE` to block `nobody` / `no one` / `no-one` past-tense and directive negation constructions (including multi-UUID negation) while keeping unrelated relative-clause negation (`"Cancel reminder 1 for the meeting I didn't attend."`, `"Cancel reminder 1 for the meeting nobody attended."`) working as positive commands.
- **Invisible Unicode word boundaries & confirmation extraction (`src/intelligence/interaction/language-normalizer.ts`, `src/intelligence/interaction/intent-resolver.ts`, `src/intelligence/interaction/conversation-service.ts`):** Expanded `INVISIBLE_UNICODE_RE` to cover soft hyphen (`\u00AD`), variation selectors (`\uFE00-\uFE0F`, `\u{E0100}-\u{E01EF}`), bidi overrides/isolates, Hangul fillers, and invisible format characters. `stripInvisibleUnicode()` now preserves word boundaries between word characters (`did\u200Bnot` -> `did not`, `what\u200Bwould` -> `what would`, `don't\u200Bcancel` -> `don't cancel`, `did\u00ADnot` -> `did not`, while `don\u00AD't` / `don\uFE0F't` -> `don't`). Added `collapseInvisibleUnicode()` + `hasInvisibleUnicode()` for a fail-closed secondary pass in `analyzeOperationalSafety()` and `isExplanatoryOperationalQuestion()`, passing `originalText` / `rawText` so dual-pass inspection runs before AI arbitration. Updated `conversation-service.ts` to tighten `confirmationMatch` to a strict UUID regex and reuse the single normalized `confirmedToken` across all three `consumeDestructiveConfirmation()` call sites (lines `1346`, `1517`, `2059`) instead of re-stripping raw `input.text`.
- **Explanatory conditional questions & secondary imperatives (`src/intelligence/interaction/intent-resolver.ts`):** Extended `EXPLANATORY_OPERATIONAL_RE` for `"if I were to ..."` and reversed `"If I ..., what would happen?"` forms; expanded `SECONDARY_IMPERATIVE_AFTER_EXPLAIN_RE` to recognize stacked modifiers including `please`, `also`, `just`, `now`, `then`, `actually`, `only`, `but`, and `so` (plus `unsubscribe`), so `"What would happen if I cancelled reminder 1, and please cancel reminder 1?"` fails closed as `mixed_ambiguous`. UUID-bearing hypotheticals (`"What might happen if I deleted document [UUID]?"`) intentionally remain fail-closed (`mixed_ambiguous`, zero confirmation tokens, zero deletions).
- **Contradictory operational clauses (`src/intelligence/interaction/intent-resolver.ts`):** Updated `PRESERVATION_CLAUSE_RE`, `DESTRUCTIVE_CLAUSE_RE`, `splitOperationalClauses()`, and `compoundNegatedPositive` to allow optional `also` / `just` / `please` / `only` / `then` / `still` / `instead` modifiers between conjunctions and preservation/destructive verbs, so `"Delete document A and also keep document A."`, `"Remove watch A and just keep watch A."`, and reminder equivalents fail closed to `mixed_ambiguous` clarification. Generalised the non-reminder clarification wording from `"reminder"` to `"item"`.
- **Offline test isolation (`src/config.ts`, `src/intelligence/interaction/conversation-service.ts`, `scripts/offline-test-env.ts`, 12 offline test scripts):** Guarded `process.loadEnvFile()` in `src/config.ts` with `process.env.PIOS_DISABLE_ENV_FILE !== "true"`. Created `scripts/offline-test-env.ts` (`isolateOfflineTestEnv()` clearing `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_API_KEY1`, `GEMINI_API_KEY_1..4`, `OPENROUTER_API_KEY`, `RESEND_API_KEY`, `TAVILY_API_KEY` + `installNoExternalFetchTrap()`). Removed unsafe `process.env.GEMINI_API_KEY1 = "test-ai-key"` from `scripts/test-adversarial-destructive-safety.ts`, added explicit optional `aiEnabled?: boolean` to `ConversationDependencies` for stubbed AI-arbitration testing without fake API keys, and adopted `isolateOfflineTestEnv()` across all 12 offline test scripts.

### Preserved AI infrastructure & Gemini slot clarification
- Preserved `src/ai/ai-policy.ts` (`["gemini", "openrouter"]`, 17 registered models), OpenRouter free-tier failover + sanitized error diagnostics + in-memory cooldowns, `AI_REQUEST_TIMEOUT_MS` default/clamp at `30_000` ms, paid-model gating, and Playground integration.
- Note on Gemini key slots: live server reports `geminiKeySlotsConfigured: 4` (slots 1–3 from `GEMINI_API_KEY_1..3` and slot 4 from distinct legacy `GEMINI_API_KEY1`; no `GEMINI_API_KEY_4` env var is present on the host; generic `GEMINI_API_KEY` placeholder is ignored). Left `src/config.ts` key-slot resolution unchanged to avoid dropping the live 4th configured key.

### Verification summary (Node `v22.24.0` vs declared `24.x`, zero secrets printed)
- `npm run test:safety`: exit `0` — **22** adversarial + **5** critical follow-up + **11** targeted remediation (**38 total**, all reporting **`(0 outbound HTTP requests)`**).
- `npm run test:reminders`: exit `0` (**6 passed**).
- `npm run test:intelligence`: exit `0` (**59 passed**: 19 + 24 + 10 + 6).
- `npm test`: exit `0` (**7 suites passed**, incl. 15 Telegram routing, 17 SSRF, 7 acquisition/search, 6 email).
- `npm run test:blackbox`: exit `0` (**6 suites passed**, zero live DB writes).
- `NODE_ENV=test PIOS_DISABLE_ENV_FILE=true PIOS_DISABLE_DB_PERSISTENCE=true npx tsx scripts/test-ai-infrastructure.ts`: exit `0` (**10 passed**).
- `npm run lint` (`typecheck` + `typecheck:scripts`) and `npm run build`: exit `0`.
- Remaining blockers: disposable isolated PostgreSQL (`PIOS_TEST_DATABASE_URL`) is not provisioned (shared `neondb` untouched); live owner-chat Telegram acceptance and Node `24.x` runtime remain unavailable/unverified.

## 2026-12-29 — File-Based AI Policy Allowlist (`src/ai/ai-policy.ts`) & Removal of `GEMINI_API_KEY_4` Env Vars

**Phase 1 status:** **Implemented, awaiting independent Phase 1 verification** (unchanged; Phase 2 NOT started; no Git commands executed).

### Changes applied
- **`src/ai/ai-policy.ts` (created):** Moved non-secret `AI_ALLOWED_PROVIDERS` (`["gemini", "openrouter"]`) and `AI_ALLOWED_MODELS` (all 7 Gemini models, 8 OpenRouter free models, and the 2 opt-in-only paid OpenRouter models) into a single code file imported directly by `src/config.ts`. No Secrets/env entries are needed for public provider or model names. Cost safety remains enforced separately (`AI_ALLOW_PAID_MODELS=false`, `AI_MAX_DAILY_COST_USD=0`).
- **`src/config.ts`, `src/ai/gemini-keys.ts`, `.env.example`:** Removed unused `GEMINI_API_KEY_4`, `GEMINI_KEY_4_QUOTA_POOL`, `AI_ALLOWED_PROVIDERS`, and `AI_ALLOWED_MODELS` env var parsing/example entries. Kept all 4 real existing keys on the running server active (`GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`, and the distinct legacy `GEMINI_API_KEY1` mapped automatically as `gemini-key-4` with constant pool `"gemini-legacy-pool"`). Removed the now-obsolete `AI_ALLOWED_PROVIDERS` startup warning.
- **`src/ai/model-registry.ts` & `scripts/test-ai-infrastructure.ts`:** Pointed policy rejection reasons to `src/ai/ai-policy.ts` and added assertions verifying both providers and all 17 registered models are allowed via `src/ai/ai-policy.ts` even when stale `AI_ALLOWED_PROVIDERS` / `AI_ALLOWED_MODELS` env vars are injected.

### Verification summary (Node `v22.24.0`, no secrets printed)
- `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true AI_ALLOWED_PROVIDERS="openrouter,nvidia,google" AI_ALLOWED_MODELS="openrouter/free" npx tsx scripts/test-ai-infrastructure.ts`: exit `0` (**10 passed**).
- Synthetic candidate check with stale env overrides + 4 distinct keys: `k4FromLegacy: "GEMINI_API_KEY1"`, `providers: ["gemini", "openrouter"]`, `modelCount: 17`, Gemini candidates returned first (`gemini-3.5-flash-lite`, `gemini-helium`, `gemini-3.1-flash-lite`, `gemini-4-hydrogen`).

## 2026-12-29 — Four-Slot Gemini API Key Wiring & Allowlist Diagnostics

**Phase 1 status:** **Implemented, awaiting independent Phase 1 verification** (unchanged; Phase 2 NOT started; no Git commands executed).

### Root cause & fixes applied
- **Root cause:** The running server process receives **4 distinct real Gemini API keys** (`GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`, and legacy `GEMINI_API_KEY1`) plus AI Studio's ignored placeholder `GEMINI_API_KEY`. Previously `src/config.ts` resolved slot 1 via `GEMINI_API_KEY_1 ?? GEMINI_API_KEY1 ?? GEMINI_API_KEY`, silently dropping the distinct legacy `GEMINI_API_KEY1`.
- **`src/config.ts`:** Added `GEMINI_API_KEY_4` and `GEMINI_KEY_4_QUOTA_POOL` (default `"gemini-legacy-pool"`), resolved slot 4 from `GEMINI_API_KEY_4`, `GEMINI_API_KEY1`, or `GEMINI_API_KEY` whenever the value is distinct from slots 1–3 (preserving single-key legacy compatibility without duplication), included `geminiKey4` in `isGeminiConfigured`, and added a startup warning when Gemini keys are configured but `AI_ALLOWED_PROVIDERS` excludes `"gemini"`.
- **`src/ai/gemini-keys.ts`:** Widened `GeminiKeySlot["slot"]` to include `"gemini-key-4"`, added slot 4 to `getGeminiKeySlots()`, and updated the `getGeminiKeyHealthSnapshots` JSDoc comment to reflect 4 slots.
- **`.env.example` & `scripts/test-ai-infrastructure.ts`:** Documented `GEMINI_API_KEY_4` / `GEMINI_KEY_4_QUOTA_POOL` and updated the Gemini key-slot unit test from 3 to 4 keys (including `gemini-key-4` mapped from `GEMINI_API_KEY1`).

### Verification summary (Node `v22.24.0`, no secrets printed)
- `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true npx tsx scripts/test-ai-infrastructure.ts`: exit `0` (**10 passed**).
- Synthetic config check (`tsx -e`): confirmed 4 distinct keys (`GEMINI_API_KEY_1..3` + `GEMINI_API_KEY1` + placeholder `GEMINI_API_KEY`) populate `gemini-key-4` (`GEMINI_KEY_4_SOURCE="GEMINI_API_KEY1"`, `GEMINI_KEY_4_QUOTA_POOL="gemini-legacy-pool"`), while a single legacy `GEMINI_API_KEY1` stays in slot 1 with `GEMINI_API_KEY_4=""`.
- Live server after restart (`GET http://127.0.0.1:3000/`): exit `0` — `"gemini":"configured","geminiKeySlotsConfigured":4,"openrouter":"configured","playground":"enabled"`.
- **Policy finding (NOT bypassed):** The running server's `AI_ALLOWED_PROVIDERS` (`openrouter,nvidia,google,z-ai,prime-intellect,particle-ai,recursive,liquid,scaledown`) excludes `"gemini"`, and `AI_ALLOWED_MODELS` lists only OpenRouter `:free` models (excluding all 7 registered Gemini models: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.5-flash`, `gemini-helium`, `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-hydrogen`). Orchestrated routing intentionally continues enforcing those allowlists until `"gemini"` and the desired Gemini model IDs are added (or those two env vars are unset).

## 2026-12-29 — OpenRouter Free-Tier Failover, Error Diagnostics & Cooldown Remediation

**Phase 1 status:** **Implemented, awaiting independent Phase 1 verification** (unchanged; Phase 2 NOT started; no Git commands executed).

### Root causes & fixes applied
- **`src/ai/openrouter-provider.ts`:**
  - Replaced `allow_fallbacks: false` on OpenRouter `:free` / `openrouter/free` calls with `allow_fallbacks: true` paired with `max_price: { prompt: 0, completion: 0 }`, preventing OpenRouter from aborting on the first busy upstream host (`429 Provider returned error`) while strictly enforcing $0 zero-cost routing.
  - Stopped forcing `require_parameters: true` on the dynamic `openrouter/free` router when `expectJson` is used without a `jsonSchema`, avoiding narrowing the dynamic pool to saturated providers.
  - Added `PaidModelBlockedError` guard inside `openRouterProvider.generate()` when `allowPaid === false` and model is non-free.
  - Extracted `body.error.metadata.provider_name` and `body.error.metadata.raw` (with token/secret redaction) so `"Provider returned error"` exposes sanitized upstream diagnostics and accurately detects hidden daily quota (`free-models-per-day`); added `x-ratelimit-reset` header parsing (`parseOpenRouterRetryMs`) and mapped non-auth HTTP 4xx errors to `ModelUnavailableError` instead of crashing the fallback loop.
- **`src/ai/orchestrator.ts`:**
  - Added in-memory `transientCooldownUntil` deprioritization for OpenRouter `ModelRateLimitedError` / `ModelQuotaExhaustedError` (honoring `retryAfterMs`), avoiding 5-minute Postgres lockouts on short `Retry-After` bursts while remaining effective even when DB is unreachable.
  - Added per-request OpenRouter key-scope short-circuiting (`auth`, `credits`, `free_quota`) so account-wide `401`/`402`/`free-models-per-day` failures skip remaining models in that scope without firing doomed duplicate HTTP calls.
  - Stopped model-slot retries on `statusCode === 400`; added optional `usage?: UsageRow[]` override in `OrchestrateOptions` so mocked unit tests stay isolated from live DB cooldown state.
- **`src/ai/model-registry.ts`:**
  - Verified live public OpenRouter `/api/v1/models` catalogue (`2026-12-29`) and registered four additional `$0/$0` free models (`nvidia/nemotron-3.5-super-vl:free`, `google/gemma-4-26b-a4b-it:free`, `particle-ai/particle-1:free`, `prime-intellect/intellect-4:free`) into `MODEL_REGISTRY` and `ORCHESTRATED_FALLBACK_ORDER` across tasks (preserving Gemini primary order and opt-in-only paid rules).
- **`src/config.ts`, `src/ai/openrouter-provider.ts`, `src/ai/gemini-provider.ts`, `src/playground/playground-routes.ts`:**
  - Increased default AI request timeout to **`30_000` ms** (`AI_REQUEST_TIMEOUT_MS`, `DEFAULT_OPENROUTER_TIMEOUT_MS`, `DEFAULT_GEMINI_TIMEOUT_MS`, and Playground UI `timeoutMs` input/fallback synced to `policy.defaultTimeoutMs`).
- **`scripts/test-ai-infrastructure.ts`:**
  - Updated OpenRouter test assertions for `$0 max_price` + backup failover and added regression tests for `metadata.raw` + `provider_name` redaction/extraction, `x-ratelimit-reset` parsing, hidden `free-models-per-day` quota detection, HTTP 400 `ModelUnavailableError` mapping, orchestrator in-memory cooldowns + free-quota short-circuiting, and the `30_000` ms default timeout.

### Verification summary (Node `v22.24.0`, mocked OpenRouter/Gemini transports + read-only live checks)
- `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true npx tsx scripts/test-ai-infrastructure.ts`: exit `0` (**10 passed**).
- `npm run lint`: exit `0`.
- `npm run test:safety`: exit `0` (**33 checks passed**).
- `npm test`: exit `0` (**7 suites passed**).
- `npm run build` / `compile_applet` + `lint_applet`: exit `0`.
- OpenRouter public `/api/v1/models` GET verified live (`18` free models).
- **Live server check (`GET http://127.0.0.1:3000/` & read-only `ai_request_usage`):** Confirmed that AI Studio injects `OPENROUTER_API_KEY`, all 3 Gemini key slots (`geminiKeySlotsConfigured: 3`), and `PLAYGROUND_ACCESS_TOKEN` directly into the **running dev server process** (not into `.env` or `run_command` shell env — correcting the earlier note).
  - Live `openrouter/free` calls **succeeded** (`ok`, `485–2527ms` routed to `particle-ai/particle-1:free`, `nvidia/nemotron-3-ultra-550b-a55b:free`, and `nvidia/nemotron-3.5-super-vl:free`).
  - Rich upstream diagnostics now appear live in `ai_request_usage` (`[provider=Decart]`, `[provider=Google AI Studio]`, `[provider=Particle AI] ... temporarily rate-limited upstream`).
  - Live timeouts at `2026-12-29T21:59Z–22:05Z` still aborted at **`timeout after 3000ms` (`3001–3004ms`)** because the **running server process** receives `AI_REQUEST_TIMEOUT_MS=3000` (not in `.env` and reported absent from the Secrets UI — likely injected by a separate runtime/deployment env config, along with `AI_ALLOWED_PROVIDERS` excluding `gemini`). Updated `src/config.ts` to clamp any `AI_REQUEST_TIMEOUT_MS < 10_000` up to **`30_000` ms** with a warning so the running server immediately uses `30_000` ms while preserving valid custom values `>= 10_000` ms and per-request test timeouts.
  - Note: an earlier invocation of `scripts/test-ai-infrastructure.ts` without `PIOS_DISABLE_DB_PERSISTENCE=true` wrote synthetic mock rows (`gemini-key-1`/`gemini-key-3`, `openai/gpt-4o-mini` at `21:56Z` & `22:05:19Z`) into `ai_request_usage`; always pass `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true` when running that script.

## 2026-12-29 — Phase 1 Targeted Remediation & Brave Search Removal

**Phase 1 status:** **Implemented, awaiting independent Phase 1 verification** (NOT marked verified; Phase 2 NOT started; no Git commands executed).

### Root causes & fixes applied
- **Defect 1 (Past-tense negation bypass — `src/intelligence/interaction/intent-resolver.ts`):** Expanded `ACTION_NEGATION_RE` to block past-tense/auxiliary negations (`didn't`, `did not`, `wasn't`, `was not`, `weren't`, `were not`, `haven't`, `have not`, `hasn't`, `hadn't` paired with directive/action verbs such as `tell`, `ask`, `request`, `authorize`, `try`, `mean`, `suppose`, etc.) without false-blocking unrelated relative-clause negations (e.g., `"Cancel reminder 1 for the meeting I didn't attend."`).
- **Defect 2 (Multiple document UUIDs — `src/intelligence/interaction/intent-resolver.ts`):** Added `extractAllUuids()`. Multiple distinct UUIDs alongside destructive verbs now return `mixed_ambiguous` clarification (`needsClarification: true`) across both deterministic and AI arbitration paths, and `DELETE_DOCUMENT` parsing refuses to select a single ID when `extractAllUuids(text).length !== 1`.
- **Defect 3 (Topic-watch UUID validation & atomic SQL snapshot deletion — `src/news/topic-watchers.ts`, `src/intelligence/interaction/conversation-service.ts`, test mocks):** Added `isValidTopicWatchId()` in `getTopicWatcherById()` and `deleteTopicWatcherById()` so malformed IDs fail before querying PostgreSQL; added parameterized `buildTopicWatchDeleteConditions()` (`id`, `name`, `enabled`, sorted trimmed `keywords` array equality) passed from `conversation-service.ts`; rejected malformed `remove_topic_watch` confirmation `targetId` values with `confirmation_failed` prior to DB lookup/token consumption; updated mock watch IDs in `scripts/test-adversarial-destructive-safety.ts` and `scripts/test-phase1-critical-followup.ts` to valid UUIDs.
- **Defect 4 (Zero-width Unicode obfuscation — `src/intelligence/interaction/language-normalizer.ts`, `src/intelligence/interaction/intent-resolver.ts`):** Added `stripInvisibleUnicode()` stripping `/[\u200B-\u200D\u2060\uFEFF]/g` at entry of `normalizeLanguage()`, `analyzeOperationalSafety()`, `isExplanatoryOperationalQuestion()`, and `hasAmbiguousDestructivePronoun()`, preserving normal filenames and commands.
- **Defect 5 (Explanatory conditional questions — `src/intelligence/interaction/intent-resolver.ts`):** Expanded `EXPLANATORY_OPERATIONAL_RE` to classify hypothetical/conditional questions (`"What would/might/could/will happen when/if I deleted/cancelled/removed..."`) as `explanatory` without confirmation tokens.
- **Defect 6 (Telegram `/remind` error handling & watch ID resolution — `src/telegram/bot.ts`, `src/intelligence/interaction/conversation-service.ts`, `src/intelligence/interaction/intent-resolver.ts`):** Wrapped all `/remind` DB operations (`list`, `done`, `cancel`, create) in `try/catch` returning safe user-facing errors and injected reminder dependencies into `BotDependencies`; implemented exact-UUID watch lookup and accurate matching-ID ambiguity prompts in both `/watch remove` and natural-language `REMOVE_TOPIC_WATCH`.
- **Brave Search Removal (`src/config.ts`, `src/intelligence/acquisition/live-search-provider.ts`, `src/intelligence/interaction/conversation-service.ts`, `.env.example`, `docs/`):** Removed `BRAVE_SEARCH_API_KEY`, `BraveLiveSearchProvider`, `"live_api_brave"`, `selectWebSearchProvider()` Brave selection, and active documentation references while preserving arXiv, Crossref, RSS/static HTML ingestion, and SSRF checks. Confirmed `.env` has no `BRAVE` entry and was left untouched.
- **Tests (`scripts/test-phase1-targeted-remediation.ts`, `scripts/test-telegram-command-routing.ts`, `package.json`):** Added 6 targeted Phase 1 & Brave-removal tests (including `PgDialect` SQL compilation verification of atomic watch `DELETE` predicates) and 2 new Telegram `/watch remove` & `/remind` error-handling tests; wired `test-phase1-critical-followup.ts` and `test-phase1-targeted-remediation.ts` into `npm run test:safety`.

### Verification summary (Node `v22.24.0` vs declared `24.x`)
- `npm run lint` (`typecheck` + `typecheck:scripts`): exit `0`.
- `npm run test:safety` (22 adversarial + 5 follow-up + 6 targeted remediation = **33 checks**): exit `0`.
- `npm test` (7 offline suites incl. 15 Telegram command-routing checks & 7 acquisition/search checks): exit `0`.
- `GEMINI_API_KEY="" GEMINI_API_KEY_1="" npm run test:reminders`: exit `0` (**6 passed**).
- `GEMINI_API_KEY="" GEMINI_API_KEY_1="" npm run test:intelligence`: exit `0` (**59 passed**).
- `GEMINI_API_KEY="" GEMINI_API_KEY_1="" npm run test:blackbox`: exit `0` (**6 suites passed**, zero live DB writes). Note: running those 3 scripts without `GEMINI_API_KEY=""` inherits `.env`'s `GEMINI_API_KEY` because those pre-existing scripts only unset `GEMINI_API_KEY1`.
- `npm run build`: exit `0`.
- `npm run test:confirmations:db`: exit `1` as expected (`Refusing DB test: set PIOS_ALLOW_DB_TESTS=true and PIOS_TEST_DATABASE_URL to run against a disposable test database`). Shared `neondb` untouched; live/disposable DB deletion tests require provisioning an isolated disposable PostgreSQL database.

## 2026-12-29 — Scheduler Due-Feed Failure Fix (NITDA Static HTML Index)

### Root cause
- Reported error: `[scheduler] checked 10 due feeds (1 failed)`.
- Live inspection of `news_sources` showed 9/10 feeds healthy (`consecutive_failures = 0`) and `NITDA` (`https://nitda.gov.ng/feed/`, `acquisition_method = 'rss_atom'`) failing (`consecutive_failures = 9`, `last_error = 'network error: unexpected response content type'`) because `https://nitda.gov.ng/feed/` permanently redirects (`308 -> 301`) to the Next.js HTML index `https://nitda.gov.ng/media/news` (`text/html`).

### Fixes applied
- **`src/news/parse-html-index.ts`:** Scoped card extraction to enclosing `<article>` (fallback `li, div`), parsed `<time datetime="...">` into `publishedAt`, and skipped short 1-word captions/date-only paragraphs when extracting `summary`.
- **`src/scheduler/handlers.ts`:** Logged failed source names and safe failure reasons via `console.warn` whenever `collect_news` encounters failed feeds.
- **`scripts/fix-nitda-news-source.ts` (new, executed live):** Updated `NITDA` in `news_sources` to `feed_url = 'https://nitda.gov.ng/media/news'`, `acquisition_method = 'static_html_index'`, `review_status = 'MONITORED'`, `consecutive_failures = 0`, `last_error = NULL`, and verified `checkSource(NITDA)` live (`found: 23, added: 23, outcome: 'ok'`).
- **`scripts/test-acquisition-and-search.ts`:** Expanded static HTML index test to verify `<time datetime>` extraction and caption filtering.

## 2026-12-28 — Complete AI Infrastructure Upgrade (Gemini 3-Key/Hydrogen/Helium, OpenRouter, Orchestrator, Playground, AI-First v2, Usage Ledger)

**Phase 1 status:** **Implemented, awaiting full verification** (live PostgreSQL reminder/confirmation safety passed 7/7 checks with exact cleanup; document/watch live DB checks and live Telegram acceptance remain outstanding; Phase 2 NOT started; no Git commands executed).

### Added & updated
- **Config & compatibility (`src/config.ts`, `.env.example`, `scripts/list-gemini-models-for-my-key.ts`):** Added 3-key Gemini slot support (`GEMINI_API_KEY_1` → `GEMINI_API_KEY1` → `GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`), quota-pool config (`GEMINI_KEY_{1,2,3}_QUOTA_POOL`), OpenRouter settings (`OPENROUTER_API_KEY`, `OPENROUTER_APP_NAME`, `OPENROUTER_SITE_URL`, `OPENROUTER_ALLOW_DYNAMIC_FREE_ROUTER`), cost/policy controls (`AI_ALLOW_PAID_MODELS=false`, `AI_ALLOWED_PROVIDERS`, `AI_ALLOWED_MODELS`, `AI_MAX_DAILY_COST_USD`, `AI_REQUEST_TIMEOUT_MS`), and playground gating (`PLAYGROUND_ENABLED`, `PLAYGROUND_ACCESS_TOKEN`). Zero secrets added or logged.
- **Model registry & providers (`src/ai/model-registry.ts`, `src/ai/available-gemini-models.ts`, `src/ai/gemini-keys.ts`, `src/ai/gemini-provider.ts`, `src/ai/openrouter-provider.ts`, `src/ai/ai-provider.ts`):**
  - Central verified catalogue containing Gemini `3.5-flash-lite`, `3.1-flash-lite` (`lifecycle: "deprecated"`), `3.5-flash`, `gemini-helium`, `3.6-flash`, `3.8-flash`, `gemini-4-hydrogen`, OpenRouter free models (`google/gemma-4-31b-it:free`, `z-ai/glm-5.3:free`, `liquid/lfm-3-1.7b:free`, `openrouter/free`), and opt-in paid models (`openai/gpt-4o-mini`, `meta-llama/llama-3.3-70b-instruct`).
  - Added 3-key slot manager with shared quota-pool cooldowns, `Retry-After` parsing/clamping, permanent auth-error quarantine, and defense-in-depth secret redaction in `recordGeminiKeyAuthError()`.
  - Updated Gemini adapter (URL-encoded model ID, omits deprecated `temperature`/`top_p`, distinguishes `ModelAuthError` / `ModelQuotaExhaustedError` / `ModelRateLimitedError`, preserves timeout fast-failover) and added OpenRouter adapter (`allow_fallbacks: false`, `require_parameters: true`, actual `body.model` & cost capture, 401/402/429/timeout handling, public catalogue fetch).
- **Central orchestration & usage ledger (`src/ai/orchestrator.ts`, `src/ai/ask-ai-with-fallback.ts`, `src/ai/ask-ai-for-valid-json.ts`, `src/ai/count-model-requests.ts`, `src/ai/usage-ledger.ts`, `src/db/schema.ts`, `drizzle/0017_ai_usage_ledger.sql`):**
  - Free-always-before-paid enforcement, daily USD spend cap, exhausted quota-pool deduplication (skips sibling keys sharing an exhausted pool), transient health cooldowns, `strictSingleModel` mode, generic `filterModelsWithRoom<T>`, and backward-compatible optional telemetry fields on `AiAnswer`.
  - Applied strictly additive migration `drizzle/0017_ai_usage_ledger.sql` (`ai_request_usage`, 17 columns, 0 existing rows modified, public table count 23 → 24).
- **AI-first v2 & duplicate-call fix (`prompts/tasks/language-understanding.md`, `src/ai/language-understanding.ts`, `src/intelligence/interaction/conversation-service.ts`, `src/intelligence/interaction/system-introspection.ts`):**
  - Upgraded schema to `language-interpretation-v2` (optional TS input compatibility for v1 test fixtures while Zod runtime parse defaults all v2 fields: `requestedAction`, `isNegated`, `negatedAction`, `isExplanatoryQuestion`, `targets`, `excludedTargets`, `preservationNotes`). Enforced v2 negation/explanatory/multi-target/overlap guards.
  - Prevented duplicate LLM calls by passing `allowLlm: false` to `deps.resolveIntent()` whenever `aiInterpretationAttempted` is true.
- **Internal playground (`src/playground/playground-routes.ts`, `src/server.ts`):** Mounted `GET /playground`, `GET /api/playground/catalogue`, `POST /api/playground/run`, `GET /api/playground/usage` with `timingSafeEqual` optional Bearer auth, prod gating, read-only intent evaluation, and full attempt/cost/token/latency telemetry (zero secrets).
- **New verification scripts:** `scripts/apply-0017-ai-usage-ledger.ts`, `scripts/test-ai-infrastructure.ts`, `scripts/eval-ai-infrastructure-live.ts`, `scripts/verify-phase1-live-db.ts`.

### Verification summary (Node `v22.24.0` vs declared `24.x`)
- **Build/types:** `npm run typecheck`, `npm run typecheck:scripts`, and `npm run build` — exit `0`.
- **Offline suites (zero DB writes, stubbed AI):** `test:safety` (22), `test:reminders` (6), `test:intelligence` (59), `npm test` (7 suites), `test:blackbox` (6 suites), `test-gemini-timeout-fallback` (5), `test-phase1-critical-followup` (5), `test-ai-first-language-routing` (1), `test-ai-infrastructure` (9) — all exit `0`.
- **Live OpenRouter public catalogue:** `HTTP 200`, `491` models total, `7` free models with `response_format` + `structured_outputs`. OpenRouter **live generation: NOT VERIFIED** (`OPENROUTER_API_KEY` not configured).
- **Live Gemini API (slot 1 `GEMINI_API_KEY` only; keys 2 & 3 NOT configured):**
  - `gemini-3.5-flash-lite`: smoke `OK` (`4197ms`), **8/8** intent-v2 eval `OK` (`867–6194ms`, **8/8 semantic PASS**, **8/8 backend-safe**).
  - `gemini-3.1-flash-lite` (deprecated): smoke `OK` (`434ms`), **2/2** intent-v2 smoke `OK` (`2771ms`/`12753ms`, **2/2 backend-safe**).
  - `gemini-helium`: smoke `OK` (`6742ms`), playground `HTTP 200` (`5799ms`, `schemaValid: true`, persisted to `ai_request_usage`); 8-example eval: **3/3 completed responses accurate** (Ex 2, 3, 5), **5/8 timed out at 30s**.
  - `gemini-4-hydrogen`: listed in live `/v1beta/models`, **timed out** at `25s` (smoke) and `30s` (playground `HTTP 503`, recorded honestly in `ai_request_usage`).
  - `gemini-3.5-flash` & `gemini-3.6-flash`: HTTP `429` (`exceeded your current quota`).
  - `gemini-3.8-flash`: timeout at `25s` (smoke).
- **Live PostgreSQL Phase 1 safety (`scripts/verify-phase1-live-db.ts`, isolated synthetic `chatId=999000111222`):** **7/7 PASS** (create, negation/ambiguity zero mutations, wrong-chat isolation, expiry, snapshot mismatch, concurrent 2-client race = exactly 1 winner, cancel #2 preserves #1 pending). Cleanup verified: `leftover reminders=0, leftover confirmations=0`.

## 2026-12-28 — Phase 1 Critical Follow-up Remediation

**Phase 1 status:** **Implemented, awaiting independent verification** (not verified; Phase 2 not started; no Git commands executed in this batch).

### Root causes addressed
- **Leading/compound keep clauses:** `extractReminderPosition()` previously matched the first numeric reminder reference in the message, allowing `"Keep reminder 1. Cancel reminder 2."` to target reminder #1 instead of #2.
- **Oversized message handling:** `handleConversationMessage()` and `resolveIntentDeterministic()` had no deterministic input-length rejection before normalization, AI interpretation, or destructive processing.
- **Explanatory operational questions:** Phrasings such as `"What does cancelling a reminder do?"`, `"Tell me how deleting a document works."`, `"What does deleting a document mean?"`, and `"Explain how removing a topic watch works."` were missing from `EXPLANATORY_OPERATIONAL_RE`.
- **Incomplete confirmation snapshots:** `doesTopicWatchSnapshotMatch()` did not require a non-empty matching `id`, and document/reminder confirmation checks used optional property comparisons instead of strict builders/validators (`scripts/test-adversarial-destructive-safety.ts` previously masked missing document fields in 5 mocks).

### Fixes applied
- **`src/intelligence/interaction/intent-resolver.ts`:**
  - Exported `MAX_CONVERSATION_INPUT_CHARS = 4000` (aligned with `languageInterpretationSchema.originalText.max(4000)` and below Telegram's 4,096-character limit to avoid silent truncation) and added a defense-in-depth length check at line 707.
  - Added `extractAllReminderPositions()` (supporting singular, plural lists such as `"reminders 1 and 3"`, and ordinals such as `"the first reminder"`, while ignoring incidental title digits) and tightened `extractReminderPosition()` to return `null` unless exactly one distinct reminder position appears.
  - Added clause-based operational safety classification (`splitOperationalClauses`, `PRESERVATION_CLAUSE_RE`, `DESTRUCTIVE_CLAUSE_RE`, `DESTRUCTIVE_VERB_RE`) and `excludedPositions: number[]` on `ScopedExclusionTarget` (retaining `excludedPosition` for compatibility), failing closed to `mixed_ambiguous` for conflicting/ambiguous/multi-target instructions and `negated` for preservation-only sentences.
  - Expanded `EXPLANATORY_OPERATIONAL_RE` and added `SECONDARY_IMPERATIVE_AFTER_EXPLAIN_RE` so mixed explanatory+imperative commands (or messages containing a UUID) return `mixed_ambiguous`.
- **`src/ai/language-understanding.ts`:** Enforced in `arbitrateDestructiveInterpretations()` (line 166) that `CANCEL_REMINDER` AI output must match `safety.scopedTarget.targetPosition` and must not match any position in `excludedPositions` for `scoped_exclusion`.
- **`src/safety/destructive-confirmations.ts`:** Required non-empty matching `id` in `doesTopicWatchSnapshotMatch()`; added strict `buildDocumentSnapshot()` / `doesDocumentSnapshotMatch()` (`id`, `filename`, `sha256`, finite non-negative integer `sizeBytes`) and `buildReminderSnapshot()` / `doesReminderSnapshotMatch()` (`id`, `title`, `status`, exact ISO `dueAt`).
- **`src/intelligence/interaction/conversation-service.ts`:** Enforced `MAX_CONVERSATION_INPUT_CHARS` before normalization/context/AI/destructive routing (`playbookStatus: "input_rejected"`, failed check `input_size_bounded`); validated all `scopedExcludedReminderPositions` against `listReminders(..., { statuses: ["pending", "paused"], limit: 50 })` with multi-item preservation notes; switched document/reminder confirmation creation and revalidation to the strict snapshot builders/validators.
- **`src/telegram/bot.ts`:** Updated `/docdelete` (line 345) and `/remind cancel` (line 404) to use `buildDocumentSnapshot()` and `buildReminderSnapshot()`, failing closed when snapshots cannot be built.
- **`scripts/test-adversarial-destructive-safety.ts`:** Completed 5 `getStoredDocumentById` mocks with `sha256` and `sizeBytes`.
- **`scripts/test-phase1-critical-followup.ts` (new):** Added 5 offline independent adversarial tests (with `GEMINI_API_KEY=""` and `GEMINI_API_KEY1=""`, `PIOS_DISABLE_DB_PERSISTENCE=true`, and stubbed `interpretLanguageUnderstanding`/`resolveIntent`) covering all 6 leading/compound keep-clause lifecycles, direct `arbitrateDestructiveInterpretations()` AI disagreement, ambiguous multi-reminder failures, length boundaries (`3999`, `4000`, `4001`, `25053`), all reported explanatory questions + mixed command, and complete/incomplete/malformed/wrong-typed/changed snapshots across topic watches, documents, and reminders (including end-to-end legacy empty snapshot rejection).

### Verification (offline/in-memory; Node `v22.24.0` vs declared `24.x`)
- `NODE_ENV=test PIOS_DISABLE_DB_PERSISTENCE=true DATABASE_URL="" GEMINI_API_KEY1="" GEMINI_API_KEY="" npx tsx scripts/test-phase1-critical-followup.ts`: exit `0` — 5 passed.
- `npm run test:safety`: exit `0` — 22 passed.
- `npm run test:reminders`: exit `0` — 6 passed.
- `npm run test:intelligence`: exit `0` — 59 passed (19 + 24 + 10 + 6).
- `npm run typecheck`: exit `0`.
- `npm run typecheck:scripts`: exit `0`.
- `npm run lint`: exit `0`.
- `npm test`: exit `0` — 7 suites passed.
- `npm run test:blackbox`: exit `0` — 6 suites passed.
- `npm run build`: exit `0`.

### Environment & remaining limitations
- Executed on Node `v22.24.0` (Node `24.x` unavailable in this environment).
- No disposable isolated PostgreSQL database available; `npm run test:db` was not run against the shared `neondb` database.
- Live Telegram acceptance, live Gemini behavior, and live email remain unverified.
- Unrelated Gemini timeout/failover files (`src/ai/gemini-provider.ts`, `src/ai/ask-ai-with-fallback.ts`, `scripts/test-gemini-timeout-fallback.ts`) were left untouched.

## 2026-12-28 — Gemini timeout fast-failover and transient cooldown

### Root cause
- Reported error: `[ai] gemini-3.8-flash failed: gemini-3.8-flash: network error or timeout (The operation was aborted due to timeout)`.
- `src/ai/gemini-provider.ts` defaulted to a 30s timeout and retried the same timed-out model a second time after 1.5s (~61.5s stall per request), and `res.json().catch(() => ({}))` silently swallowed body-read timeouts.
- `src/ai/ask-ai-with-fallback.ts` applied no transient cooldown for `ModelUnavailableError(..., temporary = true)`, so subsequent requests repeatedly hit the stalled model first.

### Fixes applied
- **`src/ai/gemini-provider.ts`:** Tightened default timeout to `20_000` ms with `resolveTimeoutMs()` validation, detected `TimeoutError`/`AbortError` on both `fetch()` and `res.json()` body reads, and failed over immediately on timeout without retrying the stalled model (while keeping 1 retry for non-timeout transient network/502/503/504 errors).
- **`src/ai/ask-ai-with-fallback.ts`:** Added a 60s in-memory transient cooldown (`TRANSIENT_COOLDOWN_MS`) for temporary hiccups that deprioritizes cooling models behind healthy ones (still trying cooling models last if none remain), clears cooldown on success, and keeps persisted DB cooldowns reserved for 429/non-temporary failures.
- **`scripts/test-gemini-timeout-fallback.ts`:** Added 5 offline deterministic tests covering fetch timeout fast-failover, body-read timeout detection, HTTP 502/503 retry recovery, and transient cooldown ordering/recovery.

### Remaining notes
- `src/ai/available-gemini-models.ts` routing order was intentionally preserved (`scripts/test-ai-task-routing.ts` asserts `brief_selection` starts with `gemini-3.8-flash`).
- Phase 1 findings from the independent verification remain open and unchanged; Phase 2 was not started.
- Live Gemini endpoint behavior was not probed in this session.

## 2026-12-28 — Phase 1 Final Remediation Batch (Defects A–F)

**Phase 1 status:** **Implemented, awaiting independent verification** (not verified; no Git commit created in this session).

### Fixes applied
- **Defect A — Negation, rejection verbs, and scoped exclusion (`src/intelligence/interaction/intent-resolver.ts`, `src/ai/language-understanding.ts`, `src/intelligence/interaction/conversation-service.ts`):**
  - Added `analyzeOperationalSafety()` distinguishing `none`, `negated`, `explanatory`, `mixed_ambiguous`, and single unambiguous `scoped_exclusion`.
  - Expanded negation coverage to contractions (`I'm not going to`, `won't`), gerunds (`deleting`, `cancelling`), and rejection verbs (`avoid`, `refrain from`, `hold off on`, `skip`).
  - Added compound negated-then-positive check (e.g., `"Don't cancel reminder 2, cancel reminder 1."`) returning `mixed_ambiguous` (`needsClarification: true`, no token).
  - Enforced `scopedExcludedReminderPosition` guard and preservation note in `CANCEL_REMINDER`.
- **Defect B — Explanatory operational questions (`intent-resolver.ts`, `language-understanding.ts`, `conversation-service.ts`):**
  - Added `isExplanatoryOperationalQuestion()` and deterministic `describeOperationalHowTo()`.
  - Explanatory questions (e.g., `"How do I delete a document?"`, `"What happens when I delete a document?"`) return `playbookStatus: "explanatory"` with `explanatory_question_safe` passed check, never issuing confirmation tokens or mutating data even when AI returns a destructive intent.
  - Fixed `removeWatchMatch` order so trailing punctuation is stripped before `topic watch(er)`, fixing `"Remove my AI topic watch."` -> `watchName: "AI"`.
- **Defect C — Complete topic-watch confirmation snapshots (`src/safety/destructive-confirmations.ts`, `src/intelligence/interaction/conversation-service.ts`, `src/telegram/bot.ts`):**
  - Added `buildTopicWatchSnapshot()` and `doesTopicWatchSnapshotMatch()` covering `id` (when present), `name`, sorted trimmed `keywords`, and boolean `enabled` state; incomplete snapshots fail closed.
  - Applied across both `conversation-service.ts` and Telegram `/watch remove` in `src/telegram/bot.ts`.
- **Defect D — Safe schema parsing on confirmation and AI conversion paths (`conversation-service.ts`, `language-understanding.ts`):**
  - Replaced `resolvedIntentSchema.parse()` with `safeParse()` in confirmation-token handling and AI conversion (without weakening the schema); invalid target IDs (e.g., `"doc-1"`) return controlled `confirmation_failed` responses, and null/non-object/array/circular/non-array-`contextReferences` AI payloads return controlled fallbacks.
- **Defect E — Consumed-first token lifecycle ordering (`src/safety/destructive-confirmations.ts`):**
  - Enforced `if (record.consumedAt) return { status: "missing" };` before expiry, action, and target checks in both `consumeDestructiveConfirmation` and `consumeDestructiveConfirmationByToken` (matching `peekDestructiveConfirmationByToken`).
- **Defect F — Isolated DB test guardrails (`scripts/test-confirmation-persistence-db.ts`):**
  - Removed `process.loadEnvFile()` and all internal self-authorisation env overrides (`PIOS_ALLOW_DB_TESTS`, `PIOS_TEST_DATABASE_URL`, `PIOS_CONFIRM_TEST_DB_NAME`, `PIOS_ALLOW_SAME_URL_TEST_DB`, `PIOS_DISABLE_DB_PERSISTENCE`, `GEMINI_API_KEY1`).
  - Upgraded the two-client concurrency test to use Drizzle `update(...).where(...)` matching `consumeDestructiveConfirmation` and dropped `ssl: { rejectUnauthorized: false }`.
  - Stubbed `interpretLanguageUnderstanding` in orchestrator tests and added DB-level consumed-first assertions.

### Verification (offline/in-memory; Node `v22.24.0` vs declared `24.x`)
- `npm run test:safety`: exit `0` — 22 adversarial destructive-safety checks passed.
- `npm run test:reminders`: exit `0` — 6 checks passed.
- `npm run test:intelligence`: exit `0` — 59 checks passed (19 + 24 + 10 + 6).
- `npm run typecheck`: exit `0`.
- `npm run typecheck:scripts`: exit `0`.
- `npm run lint`: exit `0`.
- `npm test`: exit `0` — all 7 suites passed (49 checks).
- `npm run test:blackbox`: exit `0` — all 6 suites passed.
- `npm run build`: exit `0`.
- Guard refusal: `npx tsx scripts/test-confirmation-persistence-db.ts` (no env vars): exit `1` (`Refusing DB test: set PIOS_ALLOW_DB_TESTS=true and PIOS_TEST_DATABASE_URL...`).
- Independent black-box Telegram `/watch remove` snapshot check (in-memory `buildBot`): exit `0`.
- Live/disposable PostgreSQL rerun of `scripts/test-confirmation-persistence-db.ts`: **Not tested / Blocked** (no disposable isolated PostgreSQL DB available; shared `neondb` untouched).

### Environment & remaining limitations
- Container runtime is Node `v22.24.0` (Node 24 is unavailable in this environment); `.nvmrc` and `package.json` were not altered.
- Live Telegram, live Gemini, live email, and isolated PostgreSQL rerun remain unverified.
- No Git commands were executed in this batch.

## 2026-12-28 — Destructive-action safety implementation and CI lock stability

### Phase 6 — preliminary independent verification and CI preparation
- Reproduced and repaired the stale `package-lock.json` mismatch that made `npm ci` fail with missing optional platform packages.
- Regenerated the lockfile without changing direct dependency versions.
- Added Node `24.x` / npm `11.x` engine declarations and `.nvmrc` set to `24`.
- Verified `npm ci`, lint/typechecks, the full offline suite, intelligence suite, reminder suite, black-box suite, and build.
- Local runtime remains Node `26.15.1`, so it reports an engine warning against the declared Node `24.x` target. Node 24 is the CI and project-supported target.

### Destructive-action safety
- Added an owner-chat-bound, action-bound, target-bound, five-minute, single-use destructive confirmation primitive in `src/safety/destructive-confirmations.ts`.
- Added negation protection and ambiguous destructive-pronoun clarification in intent resolution.
- Updated reminder reference resolution to:
  - use `pending`/`paused` active reminders instead of sent reminders,
  - extract explicit reminder positions separately from incidental title digits,
  - require an exact title or number instead of arbitrary pronoun fallback.
- Added confirmation requirements to natural-language document deletion, reminder cancellation, and topic-watch removal.
- Added `/confirm <token>` handling and confirmation prompts for Telegram `/docdelete`, `/watch remove`, and `/remind cancel`.
- Added document target lookup and registry approval metadata for destructive operations.
- Added fail-closed orchestration checks for missing playbook load, inactive playbook, missing capability, missing approval, and nondurable execution start.

### Tests and verification
- Added `npm run test:safety` and `scripts/test-adversarial-destructive-safety.ts`.
- Verified 7 adversarial destructive-safety checks covering negation, pronouns, title digits, confirmation reuse/expiry/wrong owner/wrong action/wrong target, playbook loading failure, and execution persistence failure.
- Verified `npm run test:reminders` with 6 reminder checks after the confirmation contract was added.
- Verified `npm test`, `npm run test:intelligence`, `npm run test:blackbox`, `npm run lint`, and `npm run build`.
- Verified Telegram command routing with confirmation prompts and confirmed watch/document side effects in mocks.
- One reminder-suite rerun encountered a transient `tsx` not found immediately after a concurrent `npm ci` removed and reinstalled dependencies. The reminder suite passed after `npm ci` completed.

### Known limitations
- Offline/mock destructive confirmations are process-local and are lost after restart.
- PostgreSQL confirmation support exists, but migration, atomic-consumption, restart, and multi-instance verification remain outstanding.
- Telegram `/confirm` now routes through the orchestrator; isolated/live confirmation verification remains outstanding.
- Natural-language confirmation flows now use the orchestrator gate, but confirmation persistence and live Telegram/production database behavior are not verified.
- Markdown playbook bodies remain descriptive rather than a complete executable instruction contract.
- Live Telegram, Gemini, and production PostgreSQL behavior were not contacted during this work.

## 2026-12-28 — Documentation correction: roadmap and phase classification

- Restored the original seven-phase remediation structure in `docs/02-roadmap.md`.
- Classified destructive-action implementation as Phase 1, **Implemented, awaiting independent verification**.
- Classified CI, lockfile, and preliminary verification-environment work under Phase 6, **Preliminary CI preparation completed**.
- Corrected the handover and tracker so Phase 1 is not described as fully verified or production-ready.
- Preserved historical issue IDs, P-10 narrow scope, and the N-08/NEW-07 reconciliation.
- Recorded no application-source, test, dependency, configuration, or Git-history changes in this documentation-only correction.

## 2026-12-28 — Phase 1 destructive-safety remediation implementation

### Negation and intent scope
- Expanded the shared destructive-scope gate to cover “prefer not,” “rather not,” “not going to,” `not`, `refrain from`, and mixed excluded targets.
- Added a safety guard in `interpretationToResolvedIntent` so a negated original sentence cannot be converted back into a destructive AI intent.
- Added independent resolver and AI-conversion cases for the reproduced negation failures.

### Confirmation and Telegram routing
- Telegram `/confirm` now routes through `handleTextMessage` and the existing conversation orchestrator instead of directly invoking destructive capability methods.
- Added target snapshot revalidation for documents, reminders, and topic watches before confirmed execution.
- Added PostgreSQL-backed confirmation table support and atomic token consumption when `DATABASE_URL` is configured.
- Preserved process-local fallback storage for test/offline execution.

### Reminder target parsing
- `/remind done` and `/remind cancel` no longer use `parseInt` for arbitrary title text.
- Exact numeric-only references are resolved as positions; title/query references are retained for canonical reminder lookup.

### Verification
- `npm run lint`: passed.
- `npm run test:safety`: 8 checks passed.
- `npm run test:reminders`: 6 checks passed.
- `npm run test:intelligence`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- No live Telegram, Gemini, or production/PostgreSQL destructive operation was performed.

### Remaining verification
- PostgreSQL migration/integration, restart, and multi-instance confirmation consumption remain unverified.
- Live Telegram `/confirm` routing remains unverified.
- Phase 1 remains awaiting independent verification and must not be reported as production-ready.

## 2026-12-28 — Phase 1 Batch A: AI safety arbitration and malformed AI contract

### Implemented
- Added explicit deterministic/AI destructive-intent arbitration in `src/intelligence/interaction/conversation-service.ts`.
- Added a shared destructive target/action comparison policy in `src/ai/language-understanding.ts`.
- Negated, ambiguous, action-conflicting, and target-conflicting destructive interpretations now fail closed or require clarification.
- Added a controlled fallback for malformed AI intent, parameter, UUID, confidence, and oversized-payload cases.
- Missing destructive targets are now converted into clarification instead of plausible target guesses.
- Low-confidence destructive AI output below the existing `0.75` project convention now requires clarification.

### Tests
- `npm run test:safety`: 12 checks passed.
- `npm run test:intelligence`: passed.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- `npm run test:db`: exit 1 at the repository DB guard because disposable-test guard flags were not configured. No database connection or migration was attempted.

### Remaining limitations
- AI/deterministic target and action disagreements are now covered in mock arbitration tests, but live Gemini behavior remains unverified.
- Malformed AI parameter handling is controlled locally, but live/provider-sized malformed payload and database integration remain unverified.
- The test database URL was not used because the repository guard flags for a confirmed disposable test database were absent and the URL also retained database name `neondb`.
- Live Telegram, production PostgreSQL, restart, and multi-process confirmation verification remain outside this batch.

## 2026-12-28 — Phase 1 Batch B: exact destructive targets and confirmation execution

### Target resolution
- Topic-watch removal now resolves an exact watch ID and rejects missing, duplicate, or ambiguous names. Confirmation revalidation uses the watch ID, and mutation deletes by ID rather than name.
- Reminder cancellation reuses the canonical active reminder collection and preserves the exact reminder ID, title, status, and due-time snapshot.
- Document deletion remains bound to the exact document ID and now revalidates filename, SHA-256, and size before mutation.
- Document, reminder, and watch confirmations now revalidate the target immediately before an exact conditional mutation.

### Confirmation lifecycle
- Confirmation lookup no longer consumes a token before target and playbook prerequisite checks.
- Telegram `/confirm` continues through the shared conversation orchestrator.
- Exact action and target checks remain before atomic token consumption.
- Concurrent in-memory confirmation claims are single-use: exactly one of two simultaneous claims succeeds.

### Tests
- `npm run test:safety`: 16 checks passed.
- `npm run test:reminders`: 6 checks passed.
- `npm run test:intelligence`: passed.
- `npm run lint`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- `npm run test:db`: exit 1 at the repository guard. It did not connect to a database or run migrations.

### Remaining limitations
- PostgreSQL migration, atomic concurrent consumption, restart, and multi-instance confirmation behavior remain unverified.
- Stale document/reminder/watch behavior is covered by mocks but not isolated-database integration.
- Wrong-owner targets are prevented by owner-chat confirmation binding and exact chat lookup; live Telegram and cross-owner integration remain unverified.

## 2026-12-28 — General test-suite database initialization repair

### Root cause
- Unit test scripts set `PIOS_DISABLE_DB_PERSISTENCE=true` and `DATABASE_URL=""`.
- `src/db/client.ts` is loaded statically by Telegram/store, context, reminder, and scheduler modules.
- The strict database client threw during module import instead of allowing unit tests to run with explicitly disabled persistence.

### Fix
- Updated `src/db/client.ts` so production/configured runs still fail when `DATABASE_URL` is missing.
- Added an explicit test-only guard that fails on any accidental database use instead of silently mocking or falling back to mock persistence.
- Unit tests no longer require a database for modules and paths that they explicitly override or isolate.

### Verification
- `npm test`: passed the complete general offline suite.
- `npm run test:safety`: 16 checks passed.
- `npm run test:intelligence`: passed.
- `npm run lint`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.
- `npm run test:confirmations:db`: 8 PostgreSQL checks passed.
- `npm run test:db`: scheduler/document suites passed against the authorized original development database.
- No database mock fallback was reintroduced.

## 2026-12-28 — Phase 1 Batch C: PostgreSQL confirmation persistence and lifecycle

### Migration and database
- Verified the original application `neondb` database through a read-only connection and identified `public` as the active schema.
- Applied only additive migration `drizzle/0016_destructive_confirmations.sql`.
- Verified the `destructive_confirmations` table, its ten columns, primary/unique/index indexes, and an initial synthetic row count of zero.
- The original database had no live Drizzle migration-history table; migration application was recorded directly and is tracked in the Drizzle journal.

### Confirmation persistence
- Confirmations are stored with SHA-256 token hashes, chat/action/target/snapshot/expiry/consumed fields.
- Clearing the process-local map did not prevent PostgreSQL confirmation lookup.
- Wrong owner, wrong action, wrong target, expiry, reuse, and stale target cases fail closed.
- Two independent PostgreSQL clients concurrently consumed the same confirmation; exactly one update returned success.

### Orchestrator verification
- Synthetic document deletion, reminder cancellation, and topic-watch removal were executed through `handleConversationMessage`.
- Exact document/reminder/watch fixtures were cleaned after each test.
- `npm run test:confirmations:db`: 8 checks passed.
- `npm run test:db`: existing scheduler/document suites passed against the original authorized database after explicit test guard variables.
- `npm run test:safety`: 16 checks passed.
- `npm run test:reminders`: 6 checks passed.
- `npm run test:intelligence`: passed.
- `npm run lint`: passed.
- `npm test`: passed.
- `npm run test:blackbox`: 6 suites passed.
- `npm run build`: passed.

### Remaining limitations
- Actual application-process restart was not tested.
- Independent application-worker processes were not started; concurrency was verified through two independent PostgreSQL clients.
- Live Telegram and live Gemini behavior remain unverified.
- Database-provider outage/timeout injection remains unverified.
- No Git commit was created because the working tree contains mixed earlier uncommitted batches and Batch C changes overlap previously modified files.
- Historical note (subsequently resolved by the `src/db/client.ts` test-mode guard repair above): an earlier post-change `npm run test:safety` run failed when `src/db/client.ts` threw on empty `DATABASE_URL` before the explicit `NODE_ENV=test && PIOS_DISABLE_DB_PERSISTENCE=true` guard was added. Offline suites now pass cleanly.

## 2026-12-28 — AI-first interpretation, migration 0015, and Telegram reliability hardening

- Added an AI-first Gemini structured language-understanding contract that preserves original Telegram text and passes validated interpretations to the orchestrator.
- Retained deterministic resolution as a fallback/validation aid and moved ordinary conversation to a direct response path without specialized playbook execution.
- Applied additive migration `0015_execution_trace_correlation.sql` transactionally to the configured live `neondb` application database after confirming missing columns/index. A controlled insert/update/delivery test passed and synthetic data was removed.
- Fixed execution-start persistence handling so failed inserts are recorded as SQLSTATE-visible, nondurable traces; completion/delivery updates no longer claim a missing execution record.
- Added duplicate-start protection and explicit 409 getUpdates conflict diagnostics to the Telegram polling lifecycle. No Node process was killed and the owner's manual terminal workflow was preserved.
- Added playbook/capability architecture documentation and updated handover, roadmap, MVP status, README, architecture, Telegram, AI, and testing documentation.
- Fixed live Pidgin AI-news routing by remapping Gemini interpretations to active `news-intelligence` instead of planned AI Intelligence.
- Cleared stale playbook/topic/execution pointers when ambiguity clarification is returned.
- Fixed reminder title extraction for `Create a reminder ... to ...` and added a live synthetic create/cancel lifecycle verification.
- Added a 90-example independent adversarial AI-first dataset and deterministic/live evaluation scripts.
- Live Telegram owner verification now covers greeting, capabilities, Pidgin AI news, story follow-up, planned scholarship rejection, destructive clarification, and reminder create/cancel.

## 2026-12-28 — Language understanding and Telegram traceability hardening

- Added a versioned deterministic Nigerian English/Pidgin normalization resource while preserving original Telegram text.
- Added Telegram update/message correlation fields to playbook execution records through additive migration `0015_execution_trace_correlation.sql`.
- Separated Telegram send failures from outgoing-message persistence failures and added redacted correlation logging.
- Added a 40-example Nigerian English/Pidgin evaluation dataset and report output.
- Existing 200-example deterministic after run remains at accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%, playbook selection 73.5%, clarification 89.5%, and contextual reference 99.5%.
- Live Telegram owner and live Gemini acceptance remain unverified; credential rotation remains deferred.

## 2026-12-26 — Handover verification and live-acquisition compile repair

- Wired live academic discovery and safe deep retrieval into research conversational routing.
- Fixed failed reminder deliveries to remain retryable for up to five attempts; recurring delivery state now advances only on success or retry exhaustion.
- Added standalone acquisition, email, and reminder test scripts and `.github/workflows/ci.yml` offline/disposable-PostgreSQL jobs.
- Live probe results: arXiv returned live results; Crossref returned live results on retry; Brave key absent; Resend probe returned HTTP 401; Telegram, Gemini, and disposable PostgreSQL live acceptance unavailable.
- Added a 200-example versioned language-understanding evaluation. Final deterministic run: accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%, clarification 89.5%. Gemini representative track: 20 examples, 90.0% accuracy, 86.8% macro F1, 0 mistakes introduced.

- Fixed missing text-cleaning logic in the arXiv/Crossref/Brave live-search provider.
- Prevented `/health/db` from returning raw PostgreSQL error details.
- Added acquisition and email test scripts to normal test coverage, and reminder coverage to intelligence tests.
- Produced [PIOS_CURRENT_HANDOVER_REPORT.md](PIOS_CURRENT_HANDOVER_REPORT.md) with verified status and remaining blockers.
- **Verified:** `npm run lint`, `npm test`, `npm run test:intelligence`, `npm run test:blackbox`, and `npm run build` pass offline/isolated.

## 2026-12-26 — Roadmap stabilization, search precision, test isolation & documentation sync

- **Database & migrations:**
  - Documented prior `0008` (drop unique attempt constraint on `scheduler_job_runs`), `0009` (`conversation_context`, `playbook_executions`), and `0010` (`telegram_message_contexts`).
  - Added additive migration `0011_conversation_style_preferences.sql` (`conversation_context.style_preferences` JSONB) and applied it to the development Neon PostgreSQL database.
- **Test & database safety isolation:**
  - Updated `src/config.ts` and `src/intelligence/playbooks/executor.ts` to respect `PIOS_DISABLE_DB_PERSISTENCE=true` cleanly with zero live DB writes.
  - Created `scripts/test-db-guard.ts` enforcing `PIOS_ALLOW_DB_TESTS=true` + disposable non-`neondb` `PIOS_TEST_DATABASE_URL` (exits non-zero otherwise) on `test-scheduler-persistence.ts`, `test-document-storage.ts`, and `test-message-context-db.ts`.
  - Isolated `test-telegram-command-routing.ts`, `test-intent-and-time-window.ts`, `test-conversational-context.ts`, and `test-playbooks-toolbox-quality-gates.ts` from live DB/API env vars.
- **Conversational intelligence & introspection:**
  - Improved short elliptical follow-up handling (`"How"`, `"Why?"`, `"Which one?"`, `"Explain"`), constructive integration guidance (`Twitter`/RSS/documents fallback on AI errors), and required non-empty `topic` for `UNSUPPORTED_CAPABILITY`.
  - Added `GET_SYSTEM_INFO` (`src/intelligence/interaction/system-introspection.ts`) reporting live `GEMINI_MODELS`, task routing order, daily usage, playbooks, and feed health.
  - Added persistent per-chat style preferences (`UPDATE_STYLE_PREFERENCE`: emojis, verbosity, plain English, structure) in `conversation_context.style_preferences`.
  - Routed Nigeria + AI/tech/startup news queries to active `news-intelligence` (`GET_CATEGORY_NEWS`) while keeping regulatory policy-version tracking in planned `nigeria-intelligence`.
- **Stored-news search quality & presentation:**
  - Rewrote `src/intelligence/interaction/stored-news-search.ts` to strip stopwords (`"and"`, `"or"`, `"in"`, `"about"`, etc.), apply Postgres word-boundary `~*` and whole-word matching (`<= 6` chars, preventing `"ai"` -> `"said"` and `"cloud"` -> `"clouds"` false hits), enforce regional Nigeria anchoring, and infer per-item categories/emojis via `inferStoryCategory` instead of stamping search-query categories onto every story.
  - Added `" · official source"` / `" · reputable press"` trust-tier attribution and sparse-Nigeria disclosures in `response-formatter.ts`.
- **Feeds & delivery telemetry:**
  - Investigated `NITDA` failure (`unexpected response content type` due to Next.js HTML `/media/news`); verified live XML feeds `FMCIDE Nigeria` (Tier 1) and `TechCabal` (Tier 2) and added both additively (`onConflictDoNothing`) to `scripts/add-test-news-sources.ts` and `news_sources`.
  - Wired `playbook_executions.delivery_status` updates (`pending` -> `delivered` / `unknown` / `failed`) in `src/telegram/handle-text-message.ts`.
- **Verification:**
  - **LOCALLY TESTED (offline/isolated):** `npm run lint`, `npm test`, `npm run test:intelligence`, and new `npm run test:blackbox` (6 acceptance suites covering integration questions, self-awareness, style directives, Nigeria AI routing, 10 stored-news search scenarios, and `delivery_status` transitions) all pass with zero live DB writes; `npm run build` succeeds.
  - **LIVE VERIFIED (read-only/additive):** `fetchFeed` + `parseFeed` verified live on `fmcide.gov.ng/feed/` (6 items) and `techcabal.com/feed/` (10 items), and `nitda.gov.ng/feed/` error reproduced live. Full live Telegram chat replay of the updated orchestrator flows remains to be exercised on Telegram.

## 2026-12-26 — Conversational orchestrator, playbooks & message-specific context (migrations 0008–0010)

- Added `src/intelligence/` orchestrator (`conversation-service.ts`, `intent-resolver.ts`, `context-resolver.ts`, `time-window-resolver.ts`, `response-formatter.ts`, `stored-news-search.ts`), `playbooks/` (5 active, 6 planned), `toolbox/`, quality gates, `telegram_message_contexts` (`0010`), `conversation_context` & `playbook_executions` (`0009`), and `0008`.
- **LOCALLY TESTED:** Deterministic intent/time-window, 22 conversational-context & remediation scenarios, and 10 playbook/toolbox quality-gate checks.

## 2026-12-26 — Persistent scheduling and intelligence foundations (migration 0007)

- Added `scheduler_jobs`, `scheduler_job_runs`, `scheduled_deliveries`, `topic_watchers`, `topic_watcher_matches`, `documents` (`0007`), SSRF-resistant `src/news/safe-http-fetch.ts`, deterministic Telegram slash-command routing, Resend digest adapter, and opt-in TXT/PDF/DOCX extraction.
- **LOCALLY TESTED:** Typechecks, 13 command-routing checks, 17 SSRF checks, scheduler DB concurrency/retry/recovery tests, document storage/parser tests, and mocked Resend adapter.

## 2026-10-30 — Earlier Layers 1–7 milestones

- Committed Fastify, PostgreSQL/Drizzle migrations `0000`–`0006`, Telegram persistence, Gemini fallback, RSS/Atom parsing, and categorized brief storage (`2487cca`).
