# Phase and Batch Management

## Hierarchy
A project may contain phases; each phase contains batches; each batch contains tasks. A task is not a batch, and a completed batch is not automatically a completed phase.

## Planning record
For every phase and batch, record:
- Objective and scope.
- Included tasks and explicit exclusions.
- Dependencies and prerequisite batches.
- Acceptance criteria and required evidence.
- Affected completed functionality.
- Risks, blockers, and required approvals.
- Status: not started, in progress, blocked, verification pending, passed, or failed.

## Gate rules
- Do not start a dependent batch while required predecessor gates are unresolved.
- Do not mark a task complete merely because code was written.
- Do not mark a batch passed until its acceptance criteria and required tests have passed or any approved exception is documented.
- A phase is complete only when all required batches and phase-level criteria are satisfied.
- If a regression is introduced, stop advancement, record it, and resolve or explicitly escalate it.
- Keep completed batches stable. Reopen one only when evidence shows a defect, a dependency requires a change, or the user authorizes scope expansion.

## Avoiding unnecessary rework
Use the changelog, task ledger, test history, and current source as context. Reuse verified work rather than reimplementing it. Do not rerun every expensive check after every tiny edit; choose risk-based targeted checks, then run batch-level gates at the appropriate milestone.
