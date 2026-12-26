# Product Requirements and Boundaries

This document defines intended product behavior, not current implementation. Statuses are reconciled in [development status](23-development-status.md).

## Actors and interface

- One owner uses Telegram as the initial interface.
- Future interfaces may call the same application services rather than duplicating business logic.
- Every operation that accesses private records must be authorized as the owner and trace its data ownership.
- The current Telegram gate checks one configured chat ID; it is not a reusable identity/access-control system.

## Functional requirements

### Intelligence pipeline

1. Collect from explicitly configured, attributable sources.
2. Keep source identity, URL, timestamps, retrieval metadata and evidence separate from AI summaries.
3. Normalize, deduplicate and classify with reproducible rules and measured model output.
4. Rank relevance against owner-approved interests/profile.
5. Deliver on-demand and scheduled briefs with source links.
6. Support correction, suppression, source-quality feedback and reprocessing.

### Career and opportunity workflows

- Maintain owner-approved structured skills, experience, education, projects and credentials with provenance.
- Discover and normalize jobs/programmes; preserve original descriptions and source URLs.
- Match against evidence and eligibility rules; expose uncertainty and missing information.
- Track deadlines and applications only after owner confirmation.
- See [career](14-career-and-job-intelligence.md), [CV](15-cv-and-document-intelligence.md), and [scholarships](16-scholarship-and-opportunity-intelligence.md).

### CV non-fabrication requirement

Any future generated CV statement must map to evidence in the owner-approved profile or a source document. Unsupported claims must not be generated as facts. The workflow must identify gaps, preserve the original, record version/diff, explain changes, and require review before export or use. A prompt instruction alone is insufficient: validate output against provenance data and reject unsupported claims.

### Personal memory and productivity

Store only useful owner-approved memory with source/context and retention rules. Reminders, deadlines, documents and progress must be queryable and editable by the owner, with timezone-aware scheduling and deletion controls.

## Non-functional requirements

- Privacy, least privilege, secret hygiene, clear provider data flows and deletion/export.
- Resilient, idempotent jobs with bounded retries and observable failures.
- Timezone-correct dates; owner locale currently uses `Africa/Lagos` for formatting.
- AI output validation for structured tasks; evidence links for factual summaries.
- Testable modules and isolated integration environments.
- Explicit cost ceilings; no silent paid-model fallback.

## Out of scope for current code

Do not infer working reminders, calendar, general news search, job search, CV tailoring, scholarship eligibility, proactive autonomy, or multi-user support from current intent labels, prompt text, comments, or roadmap entries. Document retrieval currently means local phrase search over explicitly enabled extracted text; scheduled email is only an optional plain-text daily brief adapter.
