# Personal Intelligence OS (PIOS)

PIOS is a private, single-owner, Telegram-first personal intelligence system built in TypeScript, Fastify, Grammy, and PostgreSQL (Drizzle ORM). Its purpose is to collect attributable feeds and owner documents, preserve reliable conversational context, and synthesize grounded intelligence briefs without inventing unsupported claims or actions.

## Current state

- **MVP Layers 1–12:** Core implementation now extends through additive migrations `0000`–`0015`. Reminders, retention policies, email templates/preferences, acquisition fields, live-search providers, execution trace correlation, and source lifecycle are implemented in code and covered by offline suites. Migration `0015` was verified live against the configured application database; the repository migration-history table remains absent and is not being falsified.
- **AI-first interpretation:** Natural-language Telegram messages are interpreted by Gemini into a validated Zod structured contract before orchestrator routing. The original text is preserved. Gemini fallback, ordinary-conversation direct response, deterministic fallback, and backend playbook policy checks are in place.
- **Live acceptance:** Owner-authenticated Telegram Web testing verified greeting, runtime introspection, Pidgin AI news, story follow-up, planned scholarship rejection, destructive clarification, and reminder create/cancel. Gemini 503/invalid-output/quota issues remain provider limitations.
- **Runtime and acceptance status:** The owner's current terminal run has a listener and logged Telegram long polling (`TELEGRAM_MODE=polling`), but the latest local health request failed. Actual owner-facing tests are in progress: after a transient DNS/network interruption, later greeting, watcher-creation, and unsupported-capability turns received replies; an earlier inbound DB insert failed, so sustained reliability is not established. A token-help question received an unrelated runtime overview. The pasted terminal output exposed the bot credential; rotation is **DEFERRED: OWNER ACTION REQUIRED** and the credential remains unsafe. The raw polling-error logging path also needs redaction, pending an owner-approved restart. See the [Telegram owner acceptance report](PIOS_TELEGRAM_OWNER_ACCEPTANCE_REPORT.md). Existing RSS/Atom feeds include `OpenAI news`, `Google DeepMind blog`, `NASA`, `WHO news`, `Node.js blog`, `TypeScript blog`, `BBC News Africa`, and the Nigerian replacement feeds `FMCIDE Nigeria` and `TechCabal`; `NITDA` RSS is broken upstream after migrating to Next.js HTML.
- **Remaining MVP work before V1:** Preserve the current testing credentials and polling process; implement and regression-test sanitized Telegram error logging at an owner-approved restart; verify sustained database-backed Telegram ingestion; dedicated disposable-PostgreSQL verification; complete owner-facing Telegram/Resend/web-search acceptance; backup/restore rehearsal; document encryption/OCR decisions; and claim-level evidence verification (**Layer 12** / L6 hardening). Credential rotation remains deferred owner action and is not claimed resolved.
- **Planned domains (V1–V3, Layers 13–25):** Career/CV/jobs, scholarships, policy-version diffing for Nigeria Intelligence, research library, LinkedIn, action queue, and proactive autonomy remain unimplemented (`planned` playbooks fail closed honestly).

## Local start

1. Use Node.js 20.6 or newer (`process.loadEnvFile()` is used).
2. Install lockfile dependencies with `npm ci`.
3. Copy `.env.example` to `.env` and set credentials for PostgreSQL (`DATABASE_URL`), Telegram (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID1`, `TELEGRAM_WEBHOOK_SECRET`), and Gemini (`GEMINI_API_KEY1`). Keep `TELEGRAM_MODE=polling` unless operating behind a verified TLS webhook endpoint.
4. Apply migrations to the target database: `npm run db:migrate`.
5. Run `npm run dev`.

## Verification commands

- **Typecheck & scripts lint:** `npm run lint`
- **Offline unit & security suites (zero live DB/API):** `npm test`
- **Offline intelligence, context & playbook gates (zero live DB/API):** `npm run test:intelligence`
- **Offline black-box acceptance suite (zero live DB/API):** `npm run test:blackbox`
- **Isolated DB persistence tests:** require BOTH `PIOS_ALLOW_DB_TESTS=true` and an explicit disposable `PIOS_TEST_DATABASE_URL` (refuses live `neondb`): `npm run test:db`
- **Production TypeScript build:** `npm run build`

See [testing & QA](docs/21-testing-and-quality-assurance.md) and [configuration](docs/07-configuration-and-environment.md) for isolation rules.

## Documentation

- [Project vision](docs/00-project-vision.md) · [Product requirements](docs/01-product-requirements.md) · [25-layer roadmap](docs/02-roadmap.md)
- [Architecture](docs/03-system-architecture.md) · [Technology stack](docs/04-technology-stack.md) · [Repository map](docs/05-repository-structure.md)
- [Local development](docs/06-local-development.md) · [Environment](docs/07-configuration-and-environment.md) · [Database](docs/08-database-and-data-model.md)
- [Telegram](docs/09-telegram-integration.md) · [AI providers and models](docs/10-ai-provider-and-model-architecture.md) · [Prompt engineering](docs/11-prompt-engineering-and-ai-behaviour.md) · [Prompt catalog](docs/25-prompt-catalog.md)
- [RSS and research](docs/12-rss-and-research-engine.md) · [Scheduler](docs/13-scheduler-and-automation.md) · [Career/jobs](docs/14-career-and-job-intelligence.md) · [CV/documents](docs/15-cv-and-document-intelligence.md)
- [Scholarships/opportunities](docs/16-scholarship-and-opportunity-intelligence.md) · [Nigeria intelligence](docs/17-nigeria-and-technology-intelligence.md) · [Research library](docs/18-research-and-knowledge-management.md) · [Memory/productivity](docs/19-personal-memory-and-productivity.md)
- [Security/privacy](docs/20-security-and-privacy.md) · [Testing](docs/21-testing-and-quality-assurance.md) · [Deployment/operations](docs/22-deployment-and-operations.md) · [Development status](docs/23-development-status.md) · [Technical decisions](docs/24-technical-decisions.md)
- [Playbooks and capabilities](docs/architecture/PLAYBOOKS_AND_CAPABILITIES.md) · [Handover](HANDOVER.md) · [Changelog](CHANGELOG.md)
- [Full-system acceptance report](PIOS_FULL_SYSTEM_ACCEPTANCE_REPORT.md)

The root-level `PIOS_*.md` reports are historical point-in-time snapshots and have been preserved unmodified.

## Source of truth

Application source code (`src/`), Drizzle schema/migrations (`src/db/schema.ts`, `drizzle/`), reproducible test scripts (`scripts/`), and active playbooks (`playbooks/`) are authoritative for implemented behavior.
