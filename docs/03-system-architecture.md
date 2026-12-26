# System Architecture

## Current architecture (VERIFIED IN CODE)

```text
Telegram ──long polling (default) OR webhook POST──> Grammy bot
                                                     ├─ configured owner chat gate
                                                     ├─ unique-key message persistence
                                                     ├─ /start
                                                     ├─ /brief ──> PostgreSQL news query
                                                     │              └─ Gemini selection
                                                     │                   └─ brief + items
                                                     ├─ /watch ──> PostgreSQL keyword watches
                                                     ├─ document upload ──> bounded download/extraction/search
                                                     └─ text/reply ──> Gemini classifier/answer
                                                                     └─ linked brief reply
                                                                         └─ article fetch

Fastify ──> /health, /health/db, conditional /webhooks/telegram
PostgreSQL <── Drizzle schema/queries <── persistent scheduler (leases, retries, run history)
                                          ├─ periodic due-feed collection
                                          └─ daily Africa/Lagos brief → Telegram / optional Resend
Gemini Developer API <── direct fetch in Gemini provider
RSS/Atom feeds ──> safe fetch/parse/dedup/update PostgreSQL <── manual CLI check remains available
```

`src/index.ts` seeds idempotent recurring jobs, listens on `0.0.0.0`, then starts the scheduler and, only when `TELEGRAM_MODE=polling`, the Grammy runner. The scheduler runs in the same Node process and uses PostgreSQL claims/leases so a later multi-instance worker can avoid duplicate claims. In webhook mode the server registers a secret-token-aware handler, but the code does not configure Telegram's webhook URL.

## Modules and boundaries

- `src/server.ts`: Fastify health and conditional webhook routes.
- `src/telegram/`: authorization middleware, queue/overlap tracking, duplicate storage, command and text/reply handlers.
- `src/brief/`: candidate selection, AI pick validation, formatting, persistence/reuse and item explanations.
- `src/news/`: RSS/Atom parsing/cleanup, feed retrieval and article HTML extraction.
- `src/ai/`: Gemini HTTP adapter, task-specific model ordering, Gemini-ID list/fallback/quota persistence and prompt loading.
- `src/scheduler/`: persistent PostgreSQL job claims, leases, bounded retry/backoff, recurring schedules and safe error summaries.
- `src/documents/`, `src/email/`: bounded Telegram file download, local TXT/PDF/DOCX extraction/search and optional Resend adapter.
- `src/db/`: shared PostgreSQL pool and fourteen-table Drizzle schema.
- `prompts/`: versioned runtime Markdown prompts plus a JSON classifier fixture.

Feature code directly imports the DB and shared Gemini fallback; this is not yet a clean domain/application/adapter split. The provider interface is a start, but runtime selection is Gemini-specific (see [AI architecture](10-ai-provider-and-model-architecture.md)).

## Planned architecture (PLANNED)

Introduce application services independent of Telegram, DB and provider adapters; explicit owner context; persistent job runner; source/evidence pipeline; and domain modules for profile, documents, jobs and opportunities. Interfaces should call services, never own domain rules. A provider adapter should satisfy task capabilities and return normalized usage/errors. A secure storage boundary should mediate all personal documents.

## Operational caveats

Scheduler claim/retry/recovery and document storage have isolated assertion-based DB checks. This is not a separate worker process, and no CI, retry/cancel operator API, encrypted document storage, production deployment, request correlation or production tracing exists. Delivery records use an at-most-once reservation to avoid duplicate Telegram messages; a process crash after reservation can lose a delivery. `/health/db` exposes underlying error detail on failure. Deployment state remains **NOT RUNTIME VERIFIED** and owner confirms local development only.
