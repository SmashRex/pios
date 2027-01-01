# PIOS Phase K0 Manual Verification Tracker

**Central Guide:** `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md`  
**Allowed Statuses Only:** `NOT TESTED` | `READY FOR MANUAL TEST` | `PASS` | `FAIL` | `BLOCKED` | `NOT APPLICABLE`  
**Rule:** Do **not** mark any row `PASS` until the manual test has actually been executed and concrete evidence (sanitized query output, screenshot, or timestamped log without credentials) is recorded below.

---

## Owner Verification Status Table

| Test ID | Test Name | Status | Date Tested | Evidence | Notes |
|---|---|---|---|---|---|
| `MAN-DB-01` | Read-only live Neon `drizzle.__drizzle_migrations` & 24 `public` tables parity check | `READY FOR MANUAL TEST` | — | — | Run read-only SQL in Neon SQL Editor (`OPS-03` baseline). Do not run `drizzle-kit migrate`. |
| `MAN-DB-02` | Two-step read-only existence & count check for legacy `public.conversation_contexts` | `READY FOR MANUAL TEST` | — | — | Query `to_regclass(...)` first; run `count(*)` only if non-null (`0009_high_hellion.sql` / `OPS-04`). |
| `MAN-DB-03` | Read-only column & index parity check for out-of-band migrations `0010`–`0018` | `READY FOR MANUAL TEST` | — | — | Verify 12 `ALTER TABLE` columns and 8 indexes exist cleanly on active Neon branch. |
| `MAN-OAUTH-01` | Google Cloud Console Drive API activation (`Standard Tier`, `$0`), Audience (`Personal` vs `External Production`), & `drive.file` scope setup | `READY FOR MANUAL TEST` | — | — | Requires owner Google Cloud Console session & `DEC-K0-02`. Keep secrets out of chat/files. |
| `MAN-OAUTH-02` | End-to-end OAuth consent, token exchange & persistent `refresh_token` verification | `BLOCKED` | — | — | Blocked until `MAN-OAUTH-01` + K1 Google Drive OAuth client implementation. |
| `MAN-OAUTH-03` | Silent access-token refresh & >7-day survival proof (no weekly `invalid_grant`) | `BLOCKED` | — | — | Blocked until `MAN-OAUTH-02` passes; test at Day 0 expiry and Day 8+. |
| `MAN-OAUTH-04` | Google Account access revocation recovery & clean re-authorization | `BLOCKED` | — | — | Blocked until K1 OAuth client + `MAN-OAUTH-02`. |
| `MAN-DRV-01` | Google Drive upload original, download & SHA-256 bit-for-bit integrity check | `BLOCKED` | — | — | `createUnconfiguredGoogleDriveStore()` only today; blocked until K1 Drive adapter is built. |
| `MAN-DRV-02` | Create revised document version while preserving immutable original (`Principle #1`) | `BLOCKED` | — | — | Blocked until K1/K6 Google Drive versioning support is implemented. |
| `MAN-DRV-03` | Duplicate filename isolation (`driveFileId`) & interrupted upload cleanup | `BLOCKED` | — | — | Blocked until K1 Google Drive adapter implementation. |
| `MAN-DRV-04` | Expired/revoked OAuth token, `403 storageQuotaExceeded` handling & Drive Trash restore | `BLOCKED` | — | — | Blocked until K1 Google Drive adapter implementation. |
| `MAN-TMP-01` | Per-job `/tmp/pios-doc-<uuid>` isolation, success/failure cleanup & startup orphan sweeper | `BLOCKED` | — | — | Zero `/tmp` scratch code exists in `src/` yet; blocked until K1+/K6 temp workspace is built. |
| `MAN-TMP-02` | Target host `/tmp` exhaustion (`ENOSPC`), `20/50 MB` ceiling & restart re-fetch from Drive | `BLOCKED` | — | — | Blocked until K1+/K6 temp handler + target host selection (`docs/22-deployment-and-operations.md`). |
| `MAN-AI-01` | Live free-tier Gemini & OpenRouter orchestration (`AI_ALLOW_PAID_MODELS=false`, `OPS-06`) | `READY FOR MANUAL TEST` | — | — | Run only with owner API keys (`$0` billing verified) on synthetic non-sensitive text. |
| `MAN-AI-02` | Sensitive/confidential local boundary & live DB retrieval (`G-02` / `searchStoredDocuments`, later PG FTS/`pg_trgm`) | `READY FOR MANUAL TEST` | — | — | Tests existing K0 code against owner Neon DB & Telegram; note `tsvector`/`pg_trgm` arrives in K1/K4. |
| `MAN-AI-03` | K4 `pgvector` extension, `768-dim` indexing, embedder outage graceful fallback | `BLOCKED` | — | — | Blocked until `DEC-K0-04` + K4 `pgvector` rollout. |
| `MAN-TG-01` | Live Telegram document intake (`<= 20 MB` TXT/PDF/DOCX, `> 20 MB` rejection), `/docsearch`, & Q&A | `READY FOR MANUAL TEST` | — | — | Tests existing K0 bot code (`DOCUMENTS_ENABLED=true`, valid `.env` & owner chat). |
| `MAN-TG-02` | Live Telegram long-response multi-part delivery (`> 4,096` chars, `splitTelegramMessage` + `replyAndStore`) | `READY FOR MANUAL TEST` | — | — | Verifies real `api.telegram.org` delivery preserves `(i/N)` formatting & `localDocSection`. |
| `MAN-TG-03` | Live non-Telegram source `50 MB` ceiling & batch limits (`5 files / 200 MB`) | `BLOCKED` | — | — | Offline limit contract verified; live Drive/source batch intake belongs to K1. |
| `MAN-TG-04` | Live document editing, original preservation & Telegram `sendDocument` export return (`K6`) | `BLOCKED` | — | — | Zero `sendDocument` or doc-editing runtime exists yet; belongs to K6. |

---

## How to Update This Tracker

1. Pick an item marked **`READY FOR MANUAL TEST`** (start with **`MAN-DB-01`..`03`**, **`MAN-OAUTH-01`**, and optionally **`MAN-AI-01`/`02`**, **`MAN-TG-01`/`02`**).
2. Follow the exact steps in `PIOS_K0_MANUAL_VERIFICATION_GUIDE.md` for that Test ID.
3. Update its row above: set `Status` to **`PASS`** or **`FAIL`**, fill **`Date Tested`** (`YYYY-MM-DD`), summarize the sanitized **`Evidence`** (never paste secrets, bot tokens, client secrets, or database URLs), and paste the full test result block into the **`Final result`** field of the guide or attach it for review.
