# Technology Stack

Versions below are from the lockfile inspected 2026-12-26. The local toolchain observed in this workspace was Node `v24.14.0` and npm `11.9.0`; the repository does not pin either version with `engines`, `.nvmrc`, or Volta metadata.

## Current implemented stack

| Technology (locked version) | PIOS use | Evidence/status |
|---|---|---|
| Node.js 24.14.0 local; minimum inferred 20.6+ | ESM, top-level await, `process.loadEnvFile`, built-in fetch and timeout | Runtime version observed locally; project minimum is not declared. |
| TypeScript 7.0.2 | Strict application and scripts type-checks | `tsconfig.json`, `scripts/tsconfig.json`; both checks passed. |
| Fastify 5.12.10 | HTTP server and health/webhook endpoints | `src/server.ts`. |
| PostgreSQL driver `pg` 8.23.1 | Connection pool and database access | `src/db/client.ts`; live DB not verified. |
| Drizzle ORM 0.45.4 / Drizzle Kit 0.31.11 | PostgreSQL schema, queries and migration CLI | `src/db/schema.ts`, `drizzle.config.ts`, migrations. |
| Zod 4.6.7 | Environment validation and AI JSON validation | `src/config.ts`, classifier and brief selection. |
| Grammy 1.46.0 / `@grammyjs/runner` 2.0.3 | Telegram bot, webhook callback and polling runner | `src/telegram/`, `src/server.ts`, `src/index.ts`. |
| `fast-xml-parser` 5.12.2 | RSS/Atom parsing | `src/news/parse-feed.ts`. |
| Cheerio 1.2.0 | Extract text from fetched article HTML | `src/news/read-story-page.ts`. |
| Mammoth 1.13.1 | Extract raw text from DOCX uploads (no HTML rendering) | `src/documents/extract-document.ts`; upload is disabled unless explicitly enabled. |
| PDF.js `pdfjs-dist` 4.10.38 | Extract text/page count from text-based PDFs | `src/documents/extract-document.ts`; requires Node 20+, compatible with the existing Node 20.6+ local-development note. |
| JSZip 3.10.2 (dev only) | Generate in-memory DOCX parser test fixtures | `scripts/test-document-processing.ts`; not required at runtime. |
| Built-in `fetch`, `AbortSignal.timeout` | Gemini, RSS and article HTTP | No separate HTTP client dependency. |
| Pino (via Fastify), `pino-pretty` 13.2.0 | Fastify structured logs / development formatting | Fastify logger setup; direct `console.*` also exists. |
| `tsx` 4.23.15 | Development watcher and manually run TypeScript scripts | package scripts. |
| `@types/node` 26.6.4, `@types/pg` 8.23.1 | Type definitions | Dev dependencies. |

All declared direct dependencies appear in first-party imports or build/config/test roles. No separate AI SDK is installed; Gemini calls use raw REST via `fetch`.

`npm audit fix` applied compatible lockfile patches during this iteration (including Fastify, Zod and `fast-xml-parser`). `npm audit --omit=dev` still reports nine production advisory findings in the Cheerio/htmlparser2/parse5 dependency path. The suggested forced fix downgrades Cheerio to 0.22.0, so that breaking change was not applied; see the implementation report.

## Planned or evaluated technologies (not installed)

| Area | Current state | Evaluation notes |
|---|---|---|
| OpenRouter | **PLANNED/EVALUATED**, not configured | Optional provider adapter; do not add until data handling, capability and cost policies are agreed. |
| Resend | **PARTIALLY IMPLEMENTED** | Native `fetch` adapter and scheduled plain-text digest; live sender/recipient not verified. |
| Scheduler/queue | **PARTIALLY IMPLEMENTED** | PostgreSQL-backed jobs, leases, retries and same-process worker; no third-party scheduler package. |
| DOCX/PDF/TXT extraction | **PARTIALLY IMPLEMENTED** | Mammoth/PDF.js with bounded Telegram upload; OCR, encrypted binary storage and malware scanning absent. |
| Vector search | **PLANNED/UNDER EVALUATION** | No pgvector, embeddings or vector index found. First define retrieval and deletion needs. |
| Test framework/CI | **UNDER EVALUATION** | Ad hoc `tsx` scripts only; no standard runner, CI or test DB. |
| Deployment/monitoring | **UNVERIFIED/NOT CONFIGURED IN REPO** | No Docker, workflow, deployment manifest, metrics or backup configuration found. |
| GitHub, LinkedIn, job/scholarship APIs | **PLANNED** | No integration clients/configuration. |

## Selection rationale

The repo proves which technologies are used, not why they were selected. Commit messages document the framework/database/Telegram/AI development sequence; they do not record ADR-quality alternatives or tradeoffs. See [technical decisions](24-technical-decisions.md).
