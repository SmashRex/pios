# Engineering Report Standard

Every meaningful implementation or investigation ends with a clear, evidence-based report.

## Required sections
1. **Request and interpretation:** requested outcome, constraints, exclusions, and acceptance criteria.
2. **Investigation:** repository state, changelog/history reviewed, files and execution paths inspected.
3. **Baseline:** commands and observed results before changes, including known pre-existing failures.
4. **Impact analysis:** affected functions, routes, consumers, schemas, integrations, and compatibility risks.
5. **Findings/root cause:** confirmed facts separated from hypotheses; evidence and confidence stated.
6. **Changes:** exact files created/modified/deleted and why.
7. **Tests:** exact commands, expected versus actual results, and actual captured output.
8. **Regression checks:** previously completed features checked and outcomes.
9. **Adversarial coverage:** important negative/boundary/failure cases tested and not tested.
10. **Limitations/risks:** blocked checks, unverified integrations, remaining debt, and next actions.
11. **Final status:** complete, partially complete, blocked, failed, or not verified.

## Error evidence
For every material defect, include the exact repository-relative path and line range, symbol name, definition location, call/registration location, and a meaningful source excerpt of at least seven consecutive relevant lines where available. If fewer lines exist, show the complete relevant snippet. Never fabricate, paraphrase as source, or silently alter names in code excerpts.

When a test is relevant, include test file, test name, relevant test code (at least seven lines where available), exact command, expected result, actual result, and captured relevant response/output including assertion or stack trace. Connect the test to the route/function it exercises. Include post-fix evidence when a fix is claimed.

If output is truncated or unavailable, say so. Redact secrets, credentials, cookies, tokens, and sensitive data while retaining diagnostic context. Do not include unrelated code dumps.

## Evidence hierarchy
Prefer reproducible runtime behaviour and test output, then current source inspection and configuration, then documentation/comments, then assumptions. A passing test does not prove untested behaviour. A command being invoked does not prove it passed; inspect its exit code and output.
