# Root-Cause Analysis Workflow

1. Capture exact reproduction steps, input, environment, command, request, response, logs, and observed state.
2. Reproduce the failure safely. If it cannot be reproduced, state that clearly.
3. Classify the failure: configuration, runtime, routing, middleware, validation, business logic, persistence, integration, concurrency, deployment, or test defect.
4. Trace the real execution path and the origin and transformation of relevant values.
5. Inspect the function definition, call sites, route registration, dependencies, and downstream consumers.
6. Form a falsifiable hypothesis. Consider at least one plausible alternative explanation.
7. Design an experiment or test that can distinguish the hypotheses.
8. Identify the earliest point where actual state diverges from expected state.
9. Make the smallest safe correction only after the cause is sufficiently established.
10. Add a regression test that fails before the fix and passes after it.
11. Re-run adjacent tests and inspect the diff for side effects.

Do not label a suspected cause as confirmed. If evidence is insufficient, report the leading hypothesis, confidence, missing evidence, and next diagnostic step.
