# Scholarship and Opportunity Intelligence

## Existing state

**NOT IMPLEMENTED.** There is no scholarship/opportunity entity, official-source discovery, deadline engine, or eligibility evaluator. The general reminder system can remind the owner about a scholarship task, but it does not discover or assess scholarships. “Opportunities” is a brief category; scholarships/programmes are hardcoded in owner interests and prompt guidance only.

## Planned behavior

- Discover scholarships, graduate programmes, fellowships, grants, research opportunities, internships, competitions and developer programmes from attributable sources.
- Preserve source, canonical URL, retrieval date, application period, timezone, original eligibility text and change history.
- Extract eligibility criteria into explicit fields with source spans: nationality, residency, degree, discipline, level, grades, age, experience, funding and required materials.
- Compare criteria only with owner-confirmed profile facts. Return **eligible**, **likely eligible**, **ineligible**, or **unknown**, with criterion-by-criterion evidence and unresolved questions. Never claim eligibility from missing data.
- Track deadlines/status and notify through the scheduler; allow owner corrections, mute/archive and application tracking.
- Prepare checklists/material outlines, but never submit an application without explicit approval.

## Future storage and verification

Planned (not existing) records: opportunity, source snapshot, criteria, deadline, owner profile evidence link, eligibility assessment/version, application checklist and notification job. Preserve timezone and source wording. Test date parsing, changed/cancelled deadlines, ambiguous criteria, conflicting sources and unknown profile facts.

Nigeria and international opportunity sources need distinct provenance/trust rules. A source trust tier must not be presented as verification. See [career](14-career-and-job-intelligence.md), [personal productivity](19-personal-memory-and-productivity.md) and [scheduler](13-scheduler-and-automation.md).
