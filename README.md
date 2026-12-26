# Personal Intelligence OS (PIOS)

PIOS is intended to become private, single-owner, Telegram-first personal intelligence infrastructure. Its long-term purpose is to gather and assess information, connect it to the owner’s goals, preserve useful knowledge, identify opportunities, and support decisions. The checked-in implementation is an early local prototype—not the complete product and not a production deployment.

## Current state

**PARTIALLY IMPLEMENTED through Layers 1–10; NOT RUNTIME VERIFIED as a complete application.** PIOS contains a Fastify/TypeScript service, PostgreSQL/Drizzle, owner-gated Telegram, Gemini chat/briefs, SSRF-resistant RSS/Atom fetching, a persistent same-process scheduler for periodic feed checks and daily briefs, literal-keyword watches, optional Resend digest delivery, and opt-in local TXT/PDF/DOCX extraction/search. Reminders, retention, evidence verification, OCR, encrypted document storage, career/CV, jobs, scholarships and most roadmap features remain unimplemented.

The owner has confirmed creating/configuring the bot and testing it locally. That confirmation does not establish that every bot command, webhook, database integration, or deployed environment works.

## Local start

1. Use Node.js 20.6 or newer (`process.loadEnvFile` is used); no repository `engines` field pins a version.
2. Install the lockfile dependencies with `npm ci`.
3. Copy `.env.example` to `.env`; replace credential/sample-DSN placeholders with values for a **development/test** PostgreSQL database, Telegram bot, owner chat, and Gemini project. The other non-secret settings are example defaults. Documents are disabled by default; Resend email is optional.
4. Apply migrations only to the intended database: `npm run db:migrate`.
5. Run `npm run dev`. The default Telegram mode is long polling. The app requires its configured database and provider values at startup.

See [local development](docs/06-local-development.md), [configuration](docs/07-configuration-and-environment.md), [Telegram](docs/09-telegram-integration.md), [scheduler](docs/13-scheduler-and-automation.md), and [document privacy](docs/15-cv-and-document-intelligence.md) before running integration scripts. Do not run database scripts against a production or unknown database.

## Documentation

- [Project vision](docs/00-project-vision.md) · [Product requirements](docs/01-product-requirements.md) · [25-layer roadmap](docs/02-roadmap.md)
- [Architecture](docs/03-system-architecture.md) · [Technology stack](docs/04-technology-stack.md) · [Repository map](docs/05-repository-structure.md)
- [Local development](docs/06-local-development.md) · [Environment](docs/07-configuration-and-environment.md) · [Database](docs/08-database-and-data-model.md)
- [Telegram](docs/09-telegram-integration.md) · [AI providers and models](docs/10-ai-provider-and-model-architecture.md) · [Prompt engineering](docs/11-prompt-engineering-and-ai-behaviour.md) · [Prompt catalog](docs/25-prompt-catalog.md)
- [RSS and research](docs/12-rss-and-research-engine.md) · [Scheduler](docs/13-scheduler-and-automation.md) · [Career/jobs](docs/14-career-and-job-intelligence.md) · [CV/documents](docs/15-cv-and-document-intelligence.md)
- [Scholarships/opportunities](docs/16-scholarship-and-opportunity-intelligence.md) · [Nigeria intelligence](docs/17-nigeria-and-technology-intelligence.md) · [Research library](docs/18-research-and-knowledge-management.md) · [Memory/productivity](docs/19-personal-memory-and-productivity.md)
- [Security/privacy](docs/20-security-and-privacy.md) · [Testing](docs/21-testing-and-quality-assurance.md) · [Deployment/operations](docs/22-deployment-and-operations.md) · [Development status](docs/23-development-status.md) · [Technical decisions](docs/24-technical-decisions.md)
- [Handover](HANDOVER.md) · [Changelog](CHANGELOG.md)

The root-level [comprehensive audit](PIOS_COMPREHENSIVE_PROJECT_AUDIT.md) is a historical point-in-time report and has intentionally not been rewritten. For the current infrastructure implementation and verification boundary, see [implementation report](PIOS_INFRASTRUCTURE_IMPLEMENTATION_REPORT.md) and the maintained topic documents above.

As of 2026-12-26, the documentation baseline files in this workspace are untracked and have not been staged; see [repository structure](docs/05-repository-structure.md). They will not be shared through Git until intentionally added and committed.

## Source of truth

Actual source code determines implemented behavior; schema and migrations determine database structure; reproducible tests determine tested behavior; package/config files determine the installed stack. Product and roadmap documents define intended future behavior. Historical reports are context only. See the maintenance checklist in [technical decisions](docs/24-technical-decisions.md).
