# Stop Conditions and Escalation

Stop before proceeding when:
- A destructive database, filesystem, deployment, or credential operation has an unverified target or lacks required authorization.
- A critical regression appears in previously working functionality.
- Required secrets or external access are unavailable and the task cannot be safely verified.
- The request conflicts with an existing security or data-integrity requirement.
- An unresolved ambiguity materially changes permissions, money movement, data loss, public API behaviour, or scope.
- The only apparent fix is to disable a safeguard, weaken a test, swallow an error, or falsify a result.
- The implementation depends on an unverified external contract or unavailable service.

When stopping, report what was attempted, the exact blocker, evidence, risk of continuing, and the smallest decision or input needed to proceed. Do not claim completion. Do not repeatedly retry potentially destructive operations without diagnosing the failure.
