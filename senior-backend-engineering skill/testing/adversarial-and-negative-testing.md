# Adversarial and Negative Testing

Derive test cases from requirements, threat models, and system boundaries. Do not test only examples that are expected to succeed.

## Input classes
- Missing, null, empty, whitespace-only, malformed, oversized, wrong-type, out-of-range, and unexpected values.
- Unicode, encoding, normalization, precision, date/time zone, and locale edge cases where relevant.
- Boundary values, off-by-one conditions, and maximum/minimum limits.

## Logical cases
- Positive and negative conditions.
- `unless`, `except`, `only`, `neither`, `either`, `all`, `any`, and precedence interactions.
- Every meaningful combination of boolean conditions, including unknown or unavailable state.
- Conflicting permissions, role plus ownership, tenant boundaries, and revoked access.

## Operational cases
- Duplicate, replayed, concurrent, reordered, delayed, and retried requests.
- Partial writes, transaction rollback, process restart, timeout, network loss, dependency outage, rate limit, and malformed provider response.
- Stale data, concurrent updates, duplicate events, and idempotency-key reuse.

## Security cases
- Authentication versus authorization.
- Cross-user and cross-tenant resource access.
- Expired, revoked, malformed, and tampered credentials.
- Injection, mass assignment, unsafe deserialization, and information leakage.

## Evidence
For each important test, record the requirement covered, test name, input, expected result, actual result, and command/output. Use black-box acceptance tests in addition to unit tests. State where mocks or test doubles reduce confidence in real integration behaviour.
