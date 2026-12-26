# Deployment and Operations

## Current state

PIOS is **USER CONFIRMED local-only** and has **NOT been deployed to production**. No deployment URL, cloud manifest, Dockerfile, compose file, CI workflow, service definition, monitoring/alert configuration, backup procedure or restore evidence exists in the inspected repository. A historical commit message refers to Neon; that is not current deployment proof.

## Local run modes

See [local development](06-local-development.md):

- Polling is the default and is started after Fastify listens.
- Webhook mode registers `/webhooks/telegram` with secret-token validation, but Telegram webhook registration is external/manual.
- `/health` is liveness-like; `/health/db` checks database and may reveal database diagnostic text.
- A same-process persistent worker runs periodic due-feed collection and a daily brief in the configured owner timezone. The manual feed-check script remains available.
- Optional Resend email is disabled unless API key, sender and recipient are all configured; no real email was sent in verification.
- The scheduler and Telegram runner stop on SIGINT/SIGTERM and the DB pool closes through Fastify shutdown.

The configured local backend was already running during this iteration; it restarted through the existing `tsx watch` process after source changes. `/health` and `/health/db` were checked successfully after the scheduler wiring. This verifies only local liveness/DB access, not successful live feed polling, daily Telegram delivery or email.

## Production is a future design

Before any deployment, decide host/network, managed PostgreSQL, TLS, secret manager, process/worker topology, migration release procedure, health/readiness semantics, log retention, monitoring and backup targets. Do not write a fictional URL or claim cloud services are configured.

Minimum release controls: isolate public HTTP from DB, TLS and outbound allowlists, owner-only webhook access, secret rotation, limited DB role, private backups with restore test, separate worker/process supervision if needed, migration backup/roll-forward plan, structured redacted logs, request/job metrics, alerting, shutdown drains and rollback procedure. The current in-process scheduler has no health/metrics endpoint or operator retry/cancel API; inspect the job/run/delivery tables until those controls are added.

Do not deploy until SSRF protections and a controlled integration/security test suite are in place. See [security](20-security-and-privacy.md) and [testing](21-testing-and-quality-assurance.md).
