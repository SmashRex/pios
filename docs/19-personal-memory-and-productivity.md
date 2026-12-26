# Personal Memory and Productivity

## Existing state

- **Conversational context & preferences (`IMPLEMENTED` in Layer 4):** PIOS persists per-chat conversational memory (`conversation_context` — `lastBriefId`, active story metadata, recent user/assistant turns, and persistent `style_preferences`: emojis, verbosity, plain English, structure) plus message-specific item snapshots (`telegram_message_contexts`) and entity links (`telegram_message_entity_links`).
- **Schedules, reminders & retention (`NOT IMPLEMENTED` — Layer 11):** No persistent reminder table, reminder scheduler handler, calendar OAuth, or automated message/brief/document retention cleanup job exists yet. Reminder and schedule requests cleanly classify as `UNSUPPORTED_CAPABILITY` (`topic: "schedule and reminders"`).

## Planned Layer 11 & memory scope

- Persist timezone-aware (`OWNER_TIME_ZONE`, default `Africa/Lagos`) reminders in PostgreSQL with idempotent delivery keys, edit/cancel history, and durable scheduler delivery (`deliver_reminders`).
- Add configurable data-retention and cleanup jobs (`run_retention_cleanup`) across messages, expired contexts, briefs, and stored documents.
- Add owner-controlled long-term profile memory with explicit provenance, confidence, sensitivity, and deletion propagation before V1 career workflows.
