# Personal Memory and Productivity

## Existing state

**PARTIALLY IMPLEMENTED:** PIOS stores Telegram message text and reply metadata, links a brief message to a brief entity ID, and can recover stored reply text. This is limited interaction context, not long-term profile memory. No semantic/vector search, memory extraction, timetable, tasks, reminders, document retrieval, progress tracking or retention system exists.

## Planned profile and memory

- Store a minimal owner-controlled profile: stable preferences/goals, skills and context only when useful.
- Each memory item has source, date, confidence, sensitivity, owner-confirmed state and expiry/review policy.
- Separate asserted fact, user preference, model inference and temporary context.
- Allow owner inspect/edit/forget/export; propagate deletion to indexes, derived summaries and backups per documented retention.
- Retrieval returns provenance and relevant excerpts; model-generated memory is never silently authoritative.

## Planned schedule and task support

- Model timezone (`Africa/Lagos` currently used for display), recurrence and local-time semantics explicitly.
- Persist reminders/tasks with due time, source, status, recurrence, idempotency and edit/cancel history.
- Use the durable scheduler, not in-memory timers, for delivery; retry safely and prevent duplicate notifications.
- Distinguish calendar facts from inferred availability; never claim schedule access without connected data.

## Acceptance criteria

Test owner isolation, memory provenance, correction/deletion, stale memory, timezone boundaries, restart recovery, duplicate reminders, delivery failure and export. Personal content must not be sent to an AI provider unless the provider/data policy is explicitly approved.

See [database](08-database-and-data-model.md), [scheduler](13-scheduler-and-automation.md), [security](20-security-and-privacy.md) and [roadmap](02-roadmap.md).
