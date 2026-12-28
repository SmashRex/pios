# Test Strategy and Independent Verification

## Test layers
- Unit tests for focused logic and boundary conditions.
- Integration tests for real component interactions, persistence, middleware, and provider adapters where feasible.
- API/contract tests for externally observable request and response behaviour.
- End-to-end tests for critical user journeys when the environment supports them.
- Regression tests for previously completed features affected by the change.
- Security, performance, and resilience tests according to risk.

## Independence
Do not let implementation details define the only expected outcomes. Derive acceptance tests from the requirement ledger and user-visible contracts. Where practical, have a separate reviewer or independently designed test set challenge the implementation.

## Advanced techniques, applied selectively
- Property-based testing: generate many valid/invalid inputs to test invariants.
- Metamorphic testing: test relationships between transformed inputs and outputs when exact expected outputs are difficult to enumerate.
- Mutation testing: introduce controlled mutations to assess whether tests detect incorrect behaviour.
- Failure injection: simulate dependency failures, timeouts, process interruptions, and partial failures.
- Contract testing: verify agreement between API producers and consumers.

These techniques are risk-based options, not mandatory for every small change. Do not claim they were performed unless they actually ran.

## Test isolation and determinism
Control time, randomness, external services, and shared state where practical. Avoid order-dependent tests. Use unique fixtures and clean up safely. Do not rely on production data. Ensure test failures are not hidden by broad catches or skipped assertions.

## Coverage
Coverage percentages are signals, not proof. Review whether critical branches, business rules, negative cases, and failure paths are meaningfully asserted.
