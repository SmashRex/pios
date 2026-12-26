---
id: career-intelligence
name: Career Intelligence
version: 1.0.0
status: planned
description: Discovers career opportunities and evaluates them against the owner's verified professional profile.
intents:
  - GET_CAREER_INFORMATION
---

# Career Intelligence Playbook

## Purpose

Help the owner identify relevant career opportunities, understand employer requirements, assess professional fit and prepare truthful applications.

This module is planned until its underlying capabilities are implemented.

## Intended coverage

- Junior backend developer opportunities.
- Backend engineering.
- API development.
- Software engineering.
- Node.js and TypeScript roles.
- Databases and infrastructure.
- Remote opportunities.
- Internships.
- Graduate programmes.
- Relevant AI and research engineering opportunities.

## Required personal information

Use an owner-approved career profile containing:

- Verified technical skills.
- Work experience.
- Projects.
- Education.
- Certifications.
- GitHub and portfolio links.
- Career interests.
- Preferred role types.
- Location and remote-work preferences.

Do not invent missing profile details.

## Opportunity discovery workflow

1. Discover job opportunities from approved sources.
2. Extract the original job description.
3. Record employer, position, location, employment type and deadline.
4. Preserve the original application URL.
5. Identify required and preferred qualifications.
6. Compare requirements against verified profile evidence.
7. Calculate a transparent fit assessment.
8. Identify skill gaps.
9. Explain the reasons for the assessment.
10. Present the opportunity to the owner.

## CV intelligence workflow

When implemented:

1. Retrieve the original CV.
2. Preserve an unchanged copy.
3. Extract and analyse its contents.
4. Compare the CV against the selected job description.
5. Identify relevant verified experience and skills.
6. Reorganise content for relevance and clarity.
7. Tailor wording without changing factual meaning.
8. Identify genuine gaps.
9. Generate a professionally formatted DOCX and PDF.
10. Validate the generated documents.
11. Present the changes for owner review.

## Strict factuality rules

Never fabricate:

- Skills.
- Work experience.
- Job titles.
- Certifications.
- Education.
- Achievements.
- Project responsibilities.
- Employment history.

A missing qualification must remain missing.

A suggested improvement must be distinguished from an established fact.

## Application tracking

Future functionality should track:

- Employer.
- Role.
- Source.
- Application URL.
- CV version.
- Application status.
- Submission date.
- Follow-up date.
- Interview progress.
- Outcome.

Never submit an application without explicit owner approval.

## Quality checks

- Opportunity source and original URL exist.
- Job requirements come from the actual job description.
- Fit assessments identify supporting profile evidence.
- Skill gaps are not concealed.
- CV content remains factually supported.
- Original CV is preserved.
- Generated files are readable and valid.
- Application actions require owner approval.
