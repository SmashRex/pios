# Backward Compatibility and Regression Protection

A new feature is not successful if it breaks previously working functionality.

## Protected contracts
Treat these as compatibility-sensitive unless the task explicitly authorizes a breaking change:
- Function names, signatures, parameters, return values, exports, and side effects.
- API paths, methods, request/response fields, status codes, headers, and error formats.
- Authentication and authorization rules.
- Database schema, data meaning, constraints, relationships, and migration history.
- Events, queue messages, webhook payloads, scheduled-job contracts, and external integration behaviour.
- Environment variable names, configuration semantics, and deployment expectations.

## Regression protocol
1. Read the changelog and relevant task history, then verify claims against current code and tests.
2. Identify completed features related to the files or contracts being changed.
3. Capture a baseline: Git status, relevant test results, build/typecheck/lint results, and known failures.
4. Map callers and consumers of every shared function, route, schema, and response being changed.
5. Define observable regression checks for affected completed features.
6. Implement the smallest compatible change.
7. Re-run baseline checks and targeted tests. Run broader suites when feasible.
8. Compare results. Distinguish pre-existing failures from newly introduced failures.
9. Inspect the final diff, including untracked files and generated artefacts.

Never weaken or delete an existing assertion merely to make a new implementation pass. Never bypass validation, authorization, or error handling to hide a regression. If a breaking change is required, state the reason, affected consumers, migration plan, and approval needed.
