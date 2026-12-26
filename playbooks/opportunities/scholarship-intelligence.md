---
id: scholarship-intelligence
name: Scholarship Intelligence
version: 1.0.0
status: planned
description: Discovers and evaluates scholarships, fellowships and graduate opportunities.
intents:
  - GET_SCHOLARSHIP_INFORMATION
---

# Scholarship Intelligence Playbook

## Purpose

Identify genuine educational funding opportunities and assess their relevance to the owner's academic and career goals.

## Intended coverage

- Fully funded postgraduate scholarships.
- Master's programmes.
- PhD opportunities.
- Research fellowships.
- International graduate programmes.
- University funding.
- Government scholarships.
- Research grants.
- Relevant technical fellowships.

## Discovery workflow

1. Discover opportunities from official sources.
2. Identify the sponsoring organisation.
3. Retrieve the official programme page.
4. Extract application requirements.
5. Record opening and closing dates.
6. Identify funding coverage.
7. Identify eligible countries and applicant categories.
8. Extract academic requirements.
9. Identify required documents.
10. Assess relevance to the owner's verified profile.

## Verification rules

Prioritise official university, government and programme websites.

A third-party scholarship listing is a discovery lead, not definitive proof.

Do not present expired opportunities as currently open.

Do not invent deadlines, funding amounts or eligibility requirements.

When official information is unavailable, clearly mark the field as unverified.

## Output

Provide:

- Opportunity name.
- Sponsoring organisation.
- Official link.
- Study level.
- Country.
- Funding coverage.
- Eligibility.
- Required documents.
- Deadline.
- Relevance assessment.
- Verification status.

## Quality checks

- Official source is recorded.
- Deadline is supported by source evidence.
- Eligibility is extracted from programme requirements.
- Funding claims are supported.
- Expired and upcoming opportunities are distinguished.
- Uncertain details are clearly labelled.
