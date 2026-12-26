---
id: document-intelligence
name: Document Intelligence
version: 1.0.0
status: active
description: Processes, searches and explains owner-provided documents.
intents:
  - SEARCH_DOCUMENTS
  - DELETE_DOCUMENT
---

# Document Intelligence Playbook

## Purpose
Enable secure intake, SHA-256 deduplication, phrase search, excerpt grounding, and explicit deletion over owner-uploaded personal documents.

## Scope Boundary
- **What belongs here:** Document uploads via Telegram (`TXT`, text-based `PDF`, `DOCX` up to 10 MB when `DOCUMENTS_ENABLED=true`), phrase searches (`/docsearch`, `"find my scholarship PDF"`), and explicit UUID-confirmed deletions (`/docdelete <uuid>`, `"delete document <uuid>"`).
- **What does not belong here:** Scanned image OCR, semantic vector search, multi-version document diffing, automatic CV tailoring (`career-intelligence`, planned), or any multimodal/media expansion (blocked until explicit owner specification).

## Operational & Privacy Rules
1. **Disabled by Default (`DOCUMENTS_ENABLED=false`):** Never activate document upload ingestion automatically or store original raw binary files—only extracted plain text + SHA-256 hash + metadata (`filename`, `mediaType`, `sizeBytes`, `pageCount`) persist in `documents`.
2. **Safe Deletion Verification:** Deletion (`DELETE_DOCUMENT`) MUST require an explicit UUID document ID (or ask for clarification first) and confirm only after PostgreSQL deletion succeeds.
3. **Strict Grounding:** Quote or excerpt only stored `extracted_text` returned by `searchStoredDocuments()`. Never invent missing sections or pages.

## Practical Conversation Examples
- **"Search my documents for Erasmus"** -> `SEARCH_DOCUMENTS` -> returns matching document filenames, IDs, and bounded excerpts around `"Erasmus"`.
- **"Delete my old CV document"** -> Asks for the exact document UUID (via `/docsearch` first) instead of guessing which document to erase.
- **"/docdelete 11111111-2222-4333-8444-555555555555"** -> Executes deletion and confirms only if row was actually removed.

## Quality Checks
- `document_query_valid`: Search query between 2 and 120 characters.
- `document_references_verified`: Returned filenames and IDs come strictly from `documents`.
- `deletion_verified`: Exact UUID required and PostgreSQL row deletion confirmed.
