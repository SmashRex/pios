# Implementation and Change-Control Workflow

1. Confirm the task scope and acceptance criteria.
2. Identify affected files, callers, routes, contracts, database objects, and completed features.
3. Choose the smallest coherent implementation consistent with existing architecture.
4. State any necessary scope expansion before making unrelated or broad changes.
5. Preserve names, signatures, response shapes, environment variable names, and side effects unless the change explicitly requires otherwise.
6. Add or update meaningful comments and JSDoc for non-obvious behaviour.
7. Keep modules cohesive and follow file-size guidance; do not split mechanically.
8. Add tests that express requirements independently of the implementation.
9. Inspect the diff continuously for accidental edits, generated noise, secrets, and unrelated refactors.
10. Update documentation and changelog only after actual implementation and verification.

If implementation reveals a conflict, missing dependency, destructive risk, or unclear requirement, stop at the decision boundary and ask or report the blocker rather than guessing.
