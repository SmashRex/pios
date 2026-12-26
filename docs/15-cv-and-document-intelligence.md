# CV and Document Intelligence

## Current state

**DOCUMENT HANDLING PARTIALLY IMPLEMENTED; CV INTELLIGENCE NOT IMPLEMENTED.** When `DOCUMENTS_ENABLED=true`, the owner can upload TXT, text-based PDF or DOCX in Telegram. PIOS caps downloads at 10 MB, extracts up to 100 PDF pages/250,000 characters, hashes content for deduplication, stores extracted text in PostgreSQL, supports local phrase search with `/docsearch`, and deletes a stored record with `/docdelete`. The original file bytes are not retained. TXT, PDF and DOCX extraction, size/type rejection, hash deduplication, search and deletion have deterministic tests.

Document handling is disabled by default. When enabled, the extracted text is stored as ordinary unencrypted DB text. There is no OCR, malware scanning, extracted passage/page-span provenance, backup-deletion guarantee, secure export, document provider/AI analysis or automatic retention. DOCX is ZIP-based; the compressed upload cap is not a complete defense against every decompression resource attack. PDF extraction is limited but has not been fuzzed or penetration-tested. Do not upload sensitive CVs until the owner accepts the database/provider/backup privacy boundary.

CV profile, CV health analysis, job-description processing, CV tailoring, DOCX/PDF generation, version history and approval remain **NOT IMPLEMENTED**. Reading prompt files and fetching article HTML are unrelated capabilities.

## Non-fabrication rule

Never invent or embellish skills, employment, education, certifications, dates, metrics, achievements or responsibilities. Every generated assertion must link to owner-approved evidence. A model prompt alone is insufficient: validate claims against structured evidence and reject unsupported output. If a requested claim is not supported, label it missing/unknown and ask the owner rather than manufacture it.

## Planned workflow

1. **Upload and consent:** keep explicit owner-only upload opt-in; expand supported files only with type/size/malware protections; record consent and original hash.
2. **Private storage:** isolate originals, encrypt where appropriate, enforce access, retention and deletion; never make documents public.
3. **Extraction:** parse text/structure with parser/OCR limits; preserve page/section/span locations and extraction confidence. Keep original immutable if secure binary storage is approved.
4. **Evidence review:** owner confirms profile facts; store provenance and verification state. Reconcile conflicts rather than overwrite.
5. **Job analysis:** extract requirements with evidence spans from the job description; preserve source/version/date.
6. **Evidence match:** map each requirement to supporting profile evidence, partial match, gap or unknown; no unsupported score inflation.
7. **Tailoring:** select/reorder approved content, tailor wording without changing facts, generate explicit before/after diff and explanation.
8. **Validation:** compare every factual claim with evidence IDs; verify dates, titles, numbers and qualification terms; reject unsupported or contradictory content.
9. **Review/approval:** show original and tailored draft; no external submission without explicit owner approval.
10. **Rendering/versioning:** produce DOCX/PDF from a deterministic template, preserve original, record version/job/prompt/model/evidence references and output hashes.
11. **Deletion/export:** allow owner to export/delete originals, extracted text, derived versions and backups according to documented retention.

## Planned data and controls

The planned Layer 14 [CV health check](14-career-and-job-intelligence.md#cv-health-check-layer-14-planned) is a separate, read-only assessment of an owner-selected CV version. Its findings must cite CV passages and, for optional target-role fit, the target requirements; it does not rewrite or score a CV as an ATS guarantee.

Potential entities (not current tables): document, document version, extracted passage, evidence claim, owner verification, job requirement, claim-evidence link, tailored CV version, approval event. Avoid putting sensitive content into ordinary logs or provider telemetry.

Before provider use, decide whether files may leave local storage. Google model documentation currently indicates free-tier content may be used to improve products for certain models, while paid-tier terms differ; verify current provider terms, model tier and settings before sending CV data. OpenRouter adds the router and upstream endpoint to the data path. See [AI provider/privacy analysis](10-ai-provider-and-model-architecture.md) and [security](20-security-and-privacy.md).

## Acceptance requirements

- Golden extraction fixtures across supported layouts and malformed/oversize files.
- Evidence link for every generated claim; negative tests for invented metrics/skills.
- Preserve original and reproducible version diff.
- Explicit owner approval before export/use; no auto-application.
- Verify DOCX/PDF opening, formatting, metadata sanitization and secure download.
- Access/deletion/backup restore and provider-data tests.
