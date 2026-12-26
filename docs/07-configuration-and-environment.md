# Configuration and Environment

`src/config.ts` loads `.env` via Node's `process.loadEnvFile()` when available, validates values with Zod and exits on invalid configuration. Platform variables can replace `.env`. The workspace `.env.example` is a template: secret credentials and the sample database connection string are replacement placeholders; non-secret settings are example defaults. Optional Resend credential lines are commented placeholders. Review all values before use. **Never commit `.env` or actual credentials.**

| Variable | Required | Validation/default | Purpose |
|---|---|---|---|
| `NODE_ENV` | No | development / production / test; default `development` | Fastify logger mode. |
| `PORT` | No | positive integer; default `3000` | Fastify listen port. |
| `LOG_LEVEL` | No | Pino level; default `info` | Logging verbosity. |
| `DATABASE_URL` | Yes | Must start with `postgres` | PostgreSQL connection string. |
| `TELEGRAM_BOT_TOKEN` | Yes | Non-empty | Grammy bot authentication. |
| `TELEGRAM_OWNER_CHAT_ID1` | Yes | Coerced integer | Exact chat ID allowed through bot middleware. |
| `TELEGRAM_WEBHOOK_SECRET` | Yes | At least 16 characters | Telegram webhook secret-token check. |
| `TELEGRAM_MODE` | No | `polling` or `webhook`; default `polling` | Selects polling runner or webhook route. |
| `GEMINI_API_KEY1` | Yes | Non-empty | Gemini REST API key. |
| `DAILY_BRIEF_LOCAL_TIME` | No | `HH:mm`; default `08:00` | Daily brief wall-clock time in `OWNER_TIME_ZONE`. |
| `OWNER_TIME_ZONE` | No | IANA timezone; default `Africa/Lagos` | Interprets daily recurrence; execution instants are persisted in UTC. |
| `NEWS_COLLECTION_INTERVAL_SECONDS` | No | Integer >= 10; default `60` | Scheduler poll recurrence; source intervals/backoff still decide which feeds are due. |
| `SCHEDULER_POLL_INTERVAL_MS` | No | Integer >= 250; default `5000` | Worker polling delay. |
| `DOCUMENTS_ENABLED` | No | `true` / `false`; default `false` | Explicitly enables Telegram document extraction and plaintext database storage. |
| `RESEND_API_KEY` | No | Optional credential | Enables email only when all three Resend settings are supplied. |
| `RESEND_FROM` | No | Optional sender string | Resend sender identity. |
| `RESEND_TO` | No | Optional email address | Owner recipient for scheduled plain-text briefs. |

`drizzle.config.ts` independently reads `DATABASE_URL` and uses the PostgreSQL dialect. The `.env.example` values are examples/placeholders, not copied local credentials. Resend is optional and has no installed SDK; PIOS calls the Resend HTTP API only when all settings are present. There is no `OPENROUTER_API_KEY` because OpenRouter is not configured.

As of 2026-12-26, `.env.example` and the documentation baseline are untracked in this workspace; see [repository structure](05-repository-structure.md).

## Safety notes

- `npm run db:migrate` changes the selected database. Confirm `DATABASE_URL` targets an isolated development DB first.
- Do not log, paste, or include key values in bug reports. Restrict/rotate keys using the relevant provider console.
- Polling is default. In webhook mode, configure Telegram delivery separately; the application does not call `setWebhook`.
- Documents are disabled by default. Enabling them stores extracted text unencrypted in PostgreSQL; review [document privacy](15-cv-and-document-intelligence.md) before opting in.
- `TELEGRAM_WEBHOOK_SECRET` is mandatory even in polling mode.
- Gemini credentials must be checked for current key restrictions, quotas and project policy in Google AI Studio. An authenticated model-catalogue request succeeded during the infrastructure iteration; no model generation was requested, and account terms/quota were not established by that catalogue result.
