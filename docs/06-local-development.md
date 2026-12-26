# Local Development

PIOS is **USER CONFIRMED as developed/tested locally; not deployed**. The owner reports BotFather creation/configuration and local bot testing, but did not provide individual test results. The code paths and commands below are independently inspected; live behavior remains limited to the evidence in [testing](21-testing-and-quality-assurance.md).

## Requirements

- Node.js with `process.loadEnvFile` (Node 20.6+); this repository declares no engine range.
- npm and dependencies from `package-lock.json`.
- A development PostgreSQL database that can be safely migrated.
- A Telegram bot token and owner chat ID for bot execution.
- Gemini API key/project access for AI-backed paths.

## Setup (not executed as part of this documentation task)

From the repository root in PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
# Edit .env and replace placeholders; never paste actual secrets into source files.
npm run db:migrate
npm run dev
```

Only migrate a fresh, explicitly selected development database. `npm run db:migrate` changes database state. Do not copy real production credentials into an untrusted test environment.

`npm run dev` starts `tsx watch src/index.ts`; it starts Fastify and then Telegram long polling when `TELEGRAM_MODE=polling`. Required environment values are parsed at module startup. The configured database and both Telegram/Gemini variables are required even when the immediate task would not use every integration.

## Checks and scripts

```powershell
npm run typecheck
npm run typecheck:scripts
npm test
```

DB-backed persistence checks require an explicit opt-in and a confirmed disposable database:

```powershell
$env:PIOS_ALLOW_DB_TESTS='true'
npm run test:db
```

The unit regressions can also be run individually:

```powershell
.\node_modules\.bin\tsx.cmd scripts\test-feed-parsing.ts
.\node_modules\.bin\tsx.cmd scripts\test-brief-message-format.ts
.\node_modules\.bin\tsx.cmd scripts\test-brief-reply-parsing.ts
.\node_modules\.bin\tsx.cmd scripts\test-overlapping-message-tracking.ts
```

`npm test` includes assertion-based local scripts. There is no lint script. Several legacy scripts still print results without reliably failing on errors; many others access a live DB, Gemini, Telegram or the public internet. See [test safety](21-testing-and-quality-assurance.md) before running them. The DB opt-in does not by itself validate that a selected database is disposable.

## Production build and start

`npm run build` runs `tsc` and emits `dist/`; `npm start` executes `dist/index.js`. These commands were not run during the baseline because build output is mutating and no deployment is configured. Polling is the default; a webhook requires separate Telegram-side URL registration, which this repository does not implement.

## Owner-confirmed testing

**USER CONFIRMED:** BotFather bot creation, credential configuration, and local bot testing were performed by the owner. This is the full confirmed detail. Do not infer that `/brief`, webhook, database durability, duplicate handling, model quota, or all commands were individually tested.
