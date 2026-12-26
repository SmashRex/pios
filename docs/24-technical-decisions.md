# Technical Decisions and Documentation Maintenance

This file records only decisions visible in code and unresolved choices. A proposed design is not an approved implementation decision.

## Observed decisions (VERIFIED IN CODE)

| Topic | Current choice | Evidence / limitation |
|---|---|---|
| Interface/owner model | Single configured Telegram chat ID | `src/telegram/bot.ts`; not generalized user authorization. |
| Runtime/server | TypeScript ESM, Fastify | package/tsconfig and `src/`. |
| Database | PostgreSQL + `pg` + Drizzle | `src/db/`, eight migrations; additive 0007 applied to the owner-confirmed dev/test DB, production unverified. |
| Telegram | Grammy; polling default; webhook branch | `src/index.ts`, `src/server.ts`; no webhook registration automation. |
| AI | Direct Gemini REST call and hardcoded Gemini model list | `src/ai/`; no runtime provider switch. |
| News collection | RSS/Atom; periodic due checks plus manual invocation | `src/news/`, persistent `collect_news` job and `scripts/run-news-check-now.ts`; live source success not verified. |
| Scheduler | PostgreSQL jobs/runs in same application process | `src/scheduler/`; lease claims, retry/backoff, interval/daily recurrence, and graceful shutdown; no separate worker or operator API. |
| Documents | Opt-in Telegram TXT/PDF/DOCX extraction, text search and deletion | `src/documents/`; disabled by default; extracted text is unencrypted DB data and originals are discarded. |
| Email | Optional Resend REST adapter for scheduled plain-text brief | `src/email/`; all credentials/recipient settings are optional and no live delivery was tested. |
| Topic watchers | Owner-managed literal title/summary keywords | `src/news/topic-watchers.ts`; matches stored stories only, not a verified claim or semantic monitor. |
| Owner date formatting | `Africa/Lagos`; Gemini quota day Pacific | `src/current-date-and-time.ts`, `src/ai/available-gemini-models.ts`. |

No rationale/alternatives ADRs were found. Do not invent why a dependency was chosen.

## Decisions required before related work

1. AI privacy/cost policy and whether free-tier provider data use is acceptable.
2. Provider-neutral model catalogue and task capabilities; allowed Gemini/OpenRouter endpoint(s).
3. Whether dynamic `openrouter/free` is acceptable vs an explicit model allowlist.
4. Data retention, encryption, backups and deletion.
5. Test DB strategy and CI provider.
6. Job source API/terms and LinkedIn approach.
7. Whether to enable document processing; encryption, retention, backup deletion, malware scanning, OCR and the privacy boundary remain decisions/gaps.
8. Scheduler deployment/process topology, operator controls, monitoring and acceptable at-most-once delivery loss behavior.
9. Whether the project will remain single-owner and what additional interfaces require.

Capture a decision as: context, options, choice, consequences, date, owner, and affected docs/code/tests. Do not record a proposal as accepted until the owner approves it.

## Source-of-truth and maintenance checklist

Before a change is considered documented:

- [ ] Update relevant source-of-truth docs and navigation links.
- [ ] Update [roadmap](02-roadmap.md) and [development status](23-development-status.md) with verified status, dependency and acceptance evidence.
- [ ] If schema changes, update migration/data model docs after migration is reviewed.
- [ ] If configuration changes, update `.env.example` with replacement placeholders for credentials/sample connection strings and example defaults for non-secret settings, plus the env-variable table.
- [ ] If a prompt changes, update its `id`/version catalogue, owning module, validation and regression fixture.
- [ ] If provider/model changes, re-check official lifecycle, endpoint availability, features, terms, privacy, rate limits and pricing; record research date and source URLs.
- [ ] If integration tests are run, record exact command, environment class and result without secrets.
- [ ] Update `CHANGELOG.md` with tested/untested distinction.
- [ ] Check Markdown relative links and ensure no user secrets, private message text or live database URLs entered docs.

Use source code for current behavior, migrations for schema, reproducible tests for tested claims, official docs for provider facts, and roadmap docs for planned behavior.
