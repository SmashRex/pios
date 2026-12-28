# Local Development

## Requirements

- Node.js `24.x` (aligned by `.nvmrc`, `package.json` engines, and GitHub Actions)
- Dependencies via `npm ci`
- PostgreSQL database (configured via `DATABASE_URL`)
- Telegram Bot Token, `TELEGRAM_OWNER_CHAT_ID1`, and `TELEGRAM_WEBHOOK_SECRET`
- Gemini API key (`GEMINI_API_KEY1`)

## Setup

```bash
npm ci
cp .env.example .env
# Populate credentials in .env; keep TELEGRAM_MODE=polling for local runs.
npm run db:migrate
npm run dev
```

Only run `npm run db:migrate` against the intended database after reviewing `drizzle/*.sql`.

## Automated verification & test isolation

### 1. Offline checks (safe anytime — zero live DB or external API calls)

```bash
npm run lint
npm test
npm run test:intelligence
npm run test:blackbox
npm run build
```

These suites set `NODE_ENV=test`, `PIOS_DISABLE_DB_PERSISTENCE=true`, and clear live DB/AI/Telegram env vars before importing `src/` modules.

### 2. Guarded PostgreSQL integration tests (disposable DB only)

DB-mutating test scripts (`npm run test:db` and `scripts/test-message-context-db.ts`) enforce `scripts/test-db-guard.ts`. They refuse to run and exit non-zero unless BOTH:

- `PIOS_ALLOW_DB_TESTS=true`
- `PIOS_TEST_DATABASE_URL` points to an explicit disposable PostgreSQL database (non-`neondb`).

```bash
PIOS_ALLOW_DB_TESTS=true PIOS_TEST_DATABASE_URL="postgres://user:pass@localhost:5432/pios_test" npm run test:db
```

### 3. Production build

```bash
npm run build
npm start
```

See [testing and QA](21-testing-and-quality-assurance.md) for the complete distinction between offline unit, isolated DB, mocked API, and live runtime verification.
