# Engineering Discipline: Requirements, Compatibility, Testing, and Reporting

This reference expands the mandatory rules in `SKILL.md`. Apply it to feature work, bug fixes, refactors, integrations, and database changes.

## 1. Convert requests into verifiable requirements

Build a requirement ledger before implementation:

| Field | Questions |
|---|---|
| Actor | Who or what performs the action? |
| Action | What must happen? |
| Target | Which resource, route, function, or state is affected? |
| Preconditions | What must already be true? |
| Prohibitions | What must not happen? |
| Exceptions | What is allowed or denied under special conditions? |
| Output | What observable result is expected? |
| Compatibility | What existing behaviour must remain unchanged? |

Preserve the distinction between requirements and preferences. Explicitly capture negative requirements and exclusions. If a sentence has multiple clauses, split it into independently testable statements without losing their relationship.

## 2. Negation and Boolean logic

For a condition such as "verified users may access the resource, except suspended accounts", do not infer the rule from the word `verified` alone. Express the full predicate, for example `isVerified && !isSuspended`, and test the truth table:

| Verified | Suspended | Expected access |
|---|---|---|
| false | false | deny |
| false | true | deny |
| true | false | allow |
| true | true | deny |

This is an illustrative example. Derive the actual predicate from the user's request and existing business rules. Do not reuse this rule blindly.

For compound expressions, write down grouping and precedence. Test all relevant combinations, especially where a negative clause overrides a positive clause. Check `null`, missing, empty, and invalid values separately when they can reach the condition. Avoid truthiness shortcuts if values have more than two meaningful states.

## 3. Trace code and contracts before changing them

Create a small impact map for every shared or externally visible change:

- Definition and exports.
- Imports and direct callers.
- Indirect callers and event subscribers.
- Routes and middleware registration.
- Input and output contracts.
- Database tables, columns, indexes, and constraints.
- Environment variables and configuration.
- Tests, fixtures, scripts, and deployment references.

Search by symbol and route, then inspect the actual code around each result. Text search is a discovery aid, not proof that every dynamic reference has been found. Review dynamic imports, dependency injection, reflection, generated clients, and external consumers where applicable.

## 4. Regression safety

Use the changelog and prior completion evidence to identify protected behaviour. Run relevant tests before and after changes when feasible. If baseline tests already fail, record the failure before editing and compare against it afterwards.

For each affected completed feature, identify at least one observable regression check. Do not make a new test pass by weakening an older assertion, bypassing validation, changing a shared response shape without updating consumers, or deleting coverage.

## 5. Adversarial test design

Consider at least the relevant categories below:

- Negation and exception precedence.
- Empty, missing, null, malformed, oversized, and wrong-type input.
- Boundary values and off-by-one conditions.
- Repeated, duplicated, replayed, and concurrent requests.
- Unexpected order and partial failure.
- Authentication versus authorization, including cross-user/object access.
- Database constraint, rollback, and stale/concurrent update behaviour.
- External-service timeout, outage, rate limiting, and malformed response.
- Restart, retry, and recovery behaviour for stateful processes.

Prioritize tests that can falsify the implementation. Use black-box tests based on user-visible behaviour in addition to unit tests. State the limits of the test environment and mocks.

## 6. Report template

Use this structure in the final task report:

```markdown
## Engineering report

### Request and acceptance criteria
- ...

### Investigation
- Files/routes/functions inspected: ...
- Changelog and prior behaviour checked: ...
- Execution path traced: ...

### Findings and root cause
- Confirmed evidence: ...
- Root cause (or why it remains unconfirmed): ...

### Changes made
- `path/to/file`: ...

### Compatibility and regression checks
- Existing behaviour protected: ...
- Checks performed: ...

### Tests and results
- `command`: PASS / FAIL / NOT RUN, with observed detail.

### Adversarial cases
- ...

### Limitations and remaining risks
- ...

### Final status
- Complete / Partially complete / Blocked / Not verified
- Remaining work: ...
```

Never fill a section with invented evidence. Mark a section not applicable only when it genuinely does not apply.
## 7. Evidence-based error reports and test output

When reporting a defect, failed test, or unexpected result, provide reproducible evidence rather than a one-line diagnosis. The reader should be able to locate the code and understand how execution reaches it.

### Required source evidence

For each material finding, include:

1. Exact repository-relative file path and line range.
2. Function/method/route/middleware/test name.
3. At least seven consecutive lines of actual relevant code where available. Include the surrounding context needed to understand the condition and operation. If fewer than seven relevant lines exist, include the complete snippet and explain why.
4. The function's definition and the relevant call/registration site. Explain the call chain and the values passed between the important steps.
5. Expected behaviour versus observed behaviour.
6. Whether the root cause is confirmed or still a hypothesis.

Copy code from the current repository state. Do not invent missing lines, rename variables in excerpts, or silently simplify the code. Label current source, proposed code, and pseudocode distinctly.

### Required test evidence

When a test fails or reveals a defect, include the exact test file, test name, relevant test code (at least seven lines where available), exact command, expected result, actual result, and relevant raw output. Include assertion messages and stack-trace context where available. Connect the test to the implementation function or route it exercises. If the test passes after a fix, include the observed post-fix result and relevant regression-test output.

Do not claim a test ran unless it actually ran. If the output is truncated, unavailable, or too large, say so and provide the captured relevant portion without pretending it is complete.

### Safe and readable evidence

Redact secrets, access tokens, cookies, credentials, personal information, and sensitive production data from code, logs, requests, and responses. Never expose `.env` values. Preserve enough structure for diagnosis. Use concise explanations and fenced code blocks with language labels. Do not overwhelm the report with unrelated code or logs.

A useful finding format is:

```markdown
#### Finding: <short description>
- Severity/status: <confirmed / suspected / unresolved>
- Location: `src/path/file.js:20-38`
- Symbol: `functionName`
- Defined at: `src/path/file.js:20`
- Called/registered at: `src/path/router.js:12`
- Execution path: route → middleware → handler → service → repository

**Relevant current source:**
```js
// Paste at least seven relevant actual lines where available.
```

**Test evidence:**
- Test: `test/path/file.test.js` → `descriptive test name`
- Command: `npm test -- ...`
- Expected: ...
- Actual: ...

**Observed test output:**
```text
<actual captured output, with secrets redacted>
```

**Why this fails:** ...
**Root-cause confidence:** confirmed / suspected / unresolved
```

Use the format as a guide, not as permission to fabricate fields or evidence. Mark unavailable evidence as unavailable and explain the next verification step.

