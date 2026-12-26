# Career and Job Intelligence

## Existing state

**NOT IMPLEMENTED.** No career profile, job source, vacancy schema, job poller, job normalizer, matching service, alert, GitHub connector, CV health check, or application tracker was found. The classifier has a `job_search` intent and the Telegram handler responds that job searches are not built. Generic entity-link comments/types are not a job feature. There is no GitHub or job API integration in dependencies/config.

## Planned design

### Career profile

Maintain owner-approved education, skills, experience, projects, certifications, preferences and achievements as structured evidence records. Each claim has provenance (owner confirmation or document/GitHub source), date, confidence/verification state, and revision history. Never silently infer a credential or proficiency.

### Job pipeline

1. Configure allowed sources and terms.
2. Collect listings within source terms/rate limits; preserve raw source URL and fetch time.
3. Normalize company/title/location/work mode/seniority/salary/requirements/deadline into a versioned job record.
4. Deduplicate by source ID/canonical URL and similarity; keep updates/history and expired status.
5. Extract responsibilities and required/preferred skills with validated evidence spans.
6. Match against profile evidence; every score/reason must link to requirement and profile evidence and expose missing/ambiguous data.
7. Send owner-configured alerts; never apply/contact automatically.
8. Track saved, considering, applied, interview, rejected, withdrawn and offer states only after owner action.

### GitHub intelligence

Use a future least-privilege, revocable authorized integration. Analyze only repositories the owner approves; treat README/issues/comments as untrusted. Link project/activity claims back to repository, commit or artifact; do not translate code presence into unverified professional achievement.

### CV health check (Layer 14; PLANNED)

Provide an owner-requested, read-only assessment of a selected CV version. This is a diagnostic report, not CV tailoring, an automated rewrite, an employment prediction, or a guaranteed ATS score.

- **Inputs:** the selected owner-provided CV and its extraction text with page/section/span locations and extraction confidence; optionally, owner-approved profile/evidence records and a target role or job description with source/version. State clearly when no target role or corroborating profile evidence is supplied.
- **Evaluation:** check extraction completeness and document structure; flag internal date/title inconsistencies for owner review; identify factual claims lacking mapped owner-approved evidence; assess whether relevant skills/experience are clearly evidenced; and, when a target is supplied, map its explicit requirements to CV passages as supported, partial, gap, or unknown. Formatting/readability findings must be limited to what the extracted document can actually establish. Do not penalize employment gaps, infer protected traits, invent missing metrics, or claim to predict ATS outcomes.
- **Output:** a dated report with an overall plain-language summary and prioritized findings. Each finding includes a category, severity, explanation, source location(s), evidence/requirement references where applicable, confidence or extraction caveat, and a concrete recommendation. Unsupported or ambiguous facts are surfaced as questions/unknowns, not rewritten.
- **Evidence and provenance:** every factual observation cites the CV passage/page; target-fit findings also cite the target requirement; corroboration links to the profile evidence record and its provenance. Preserve CV version, target-description version, extraction status, and prompt/model version used. Do not treat an AI assertion as source evidence.
- **Acceptance criteria:** the check never changes the source CV or profile; every factual finding is traceable or explicitly marked unverified; missing/low-confidence extraction is visible and blocks confident conclusions; no unsupported claim or numerical score is fabricated; optional target-fit output is omitted when no target is provided; fixtures cover supported layouts, conflicting dates, unsupported claims, ambiguous extraction, and missing target; owner can inspect and dismiss findings before any separate edit workflow.

This specification belongs to Layer 14; document ingestion, evidence storage and later CV tailoring remain separate planned capabilities. See [CV and document intelligence](15-cv-and-document-intelligence.md).

### Data and tests

Planned entities include career-profile revisions, evidence, source configs, jobs/requirements, match evaluations and applications. None are current tables. Test parser fixtures, duplicate updates, source outage, deadline/timezone logic, match explanation, owner privacy, and the rule that unknown profile evidence is not a positive match.

See [CV intelligence](15-cv-and-document-intelligence.md), [scholarships](16-scholarship-and-opportunity-intelligence.md), and [security](20-security-and-privacy.md).
