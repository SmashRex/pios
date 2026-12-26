# Nigeria and Technology Intelligence

## Existing state

**SCAFFOLDED only.** The generic RSS pipeline can store any configured feed; brief categories include `Nigeria`, `Tech`, and related subjects; an NITDA feed appears in `scripts/add-test-news-sources.ts`. That script is named as a test-source helper, not a verified production source configuration. There is no Nigeria-specific data model, government change detector, regulatory timeline, policy monitor or source verification.

## Planned monitoring

- Nigerian technology ecosystem, NITDA, digital transformation, policy/regulation, infrastructure, funding and programmes.
- Explicit source registry separating government primary sources, regulators, reputable local press and community sources.
- Preserve original circular/policy text, publication/effective dates, issuing body, jurisdiction and retrieval/version history.
- Distinguish proposed consultation, announcement, draft, enacted rule, commencement and amendment. Do not collapse “reported” and “in force.”
- Compare document versions and identify changed clauses with source passages; require review for consequential legal/policy interpretation.
- Explain impact as a possibility, cite primary source and flag ambiguity; not legal advice.

## Dependencies and tests

Depends on source/evidence pipeline, canonical and semantic change detection, scheduler, language/date normalization and provenance. Test stale/updated official docs, conflicting reports, version diffs, false positive changes and announced versus effective date. Do not call a generic Nigeria category proof of this layer.
