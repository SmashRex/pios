# PIOS Engineering Instructions

Every meaningful PIOS engineering session must update the changelog, engineering handover, and relevant project status or issue-tracking documents. Documentation must reflect actual work completed, including incomplete work, failed attempts, test results, unresolved issues, and the precise continuation point. Never wait until a remediation phase is complete.

## Permanent repository rules

- Inspect the actual source, branch, commit, and working tree before changing code.
- Never discard existing user changes.
- Preserve owner-chat restrictions, Telegram deduplication, per-chat serialization, path protections, timezone behavior, and verified story/reminder behavior.
- Never contact live Telegram, Gemini, or production PostgreSQL unless explicitly authorized.
- Never claim an implementation is verified without an actual command and side-effect result.
- Keep all original issue identifiers and the seven-phase remediation roadmap.
- Treat changelog, handover, and issue-tracker entries as authoritative evidence records, not marketing summaries.

## Senior Backend Engineering skill

The repository-level `senior-backend-engineering skill/` directory is a required engineering reference for every PIOS development task. It applies to implementation, investigation, architecture, database work, migrations, security, validation, testing, review, documentation, remediation phases, and feature work.

### Before starting a task

- Read `AGENTS.md`, the complete Senior Backend Engineering skill entry point, and the supporting documents and references relevant to the task.
- Follow links to supporting workflow, standard, testing, reporting, template, and reference files inside `senior-backend-engineering skill/`; do not assume that reading only `SKILL.md` is sufficient.
- Inspect the current repository state, relevant PIOS source, changelog, handover, issue tracker, package manifests, lockfiles, configuration, routes, handlers, services, database access, tests, and existing user changes.
- Build a requirement ledger that separates mandatory requirements, prohibitions, exclusions, exceptions, targets, preconditions, expected outcomes, and compatibility constraints.
- Identify the exact execution path and impact map before proposing or making a change.

### While working

- Revisit the skill when making architectural, database, migration, security, authorization, validation, API, testing, reliability, or implementation decisions.
- Use the existing PIOS architecture and patterns. Do not introduce unnecessary abstraction, framework migration, dependency, microservice, or broad refactor without evidence and explicit need.
- Follow the skill's evidence, negation, compatibility, root-cause, adversarial-testing, and fail-safe standards.
- Preserve existing contracts, working behavior, owner restrictions, Telegram protections, timezone behavior, and verified completed work.
- Validate boundary inputs, use parameterized database operations, enforce object-level authorization, protect secrets, handle failures explicitly, and never report success when a required side effect or verification failed.
- If a skill instruction is unclear or conflicts with PIOS's existing architecture or task scope, explain the conflict and stop at the decision boundary instead of silently ignoring it.

### Before finishing

- Re-read the relevant skill workflows and standards and compare the implementation, tests, error handling, security, database effects, compatibility, and maintainability against them.
- Run the smallest relevant verification set, then broader regression checks when risk warrants it.
- Inspect the complete diff, untracked files, generated files, secrets, and unintended changes.
- Produce evidence-based reports with exact commands, exit codes, observed output, source locations, test assertions, limitations, and remaining risks.
- Update the changelog, handover, issue tracker, and relevant project status documents as required by PIOS's permanent documentation rules.
- Report any skill requirement that could not be satisfied and why, rather than treating it as satisfied.

This is a recurring requirement. It applies to every future PIOS task, remediation batch, phase, review, investigation, feature, migration, test, and handoff.

## Mandatory Git commit and progress-preservation workflow

After an approved task or batch is completed and verified:

- Run the required tests and verification commands.
- Review the actual Git diff.
- Check for unrelated changes, accidental modifications, secrets, credentials, generated files, and mixed previous work.
- Confirm that the implementation is ready to preserve.
- Stage only the files belonging to the completed task or batch.
- Create a meaningful Git commit identifying the actual work.
- Record the commit hash and commit message in `HANDOVER.md`.
- Update the changelog with the completed work and verification evidence.

Never commit code simply because implementation stopped. Never commit known failing or unreviewed changes as completed work. Never include `.env`, API keys, tokens, passwords, or other secrets. Never include unrelated files or silently include changes from previous unfinished batches.

Preserve all existing uncommitted work. If changes from multiple tasks are mixed and cannot be safely separated, stop and report the situation before committing. Use no destructive Git commands, including `git reset --hard`, and do not amend or rewrite an existing commit without explicit authorisation.

Creating a local Git commit is expected after each completed and verified task. Pushing to GitHub is separate and requires explicit user approval; do not automatically push.

If a task is incomplete or blocked:

- Preserve the current state for continuation.
- Record failures and outstanding work.
- Do not label the task complete.
- Do not create a misleading completion commit.

Before the first commit under this policy, inspect the complete working tree and establish which changes belong to which previous batch. Do not assume all current modifications belong to the latest task. If previous batches are mixed together, prepare a safe commit plan and obtain approval before creating a combined commit.
