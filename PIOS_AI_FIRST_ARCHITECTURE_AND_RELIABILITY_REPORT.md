# PIOS AI-First Architecture and Reliability Report

Date: 2026-12-28

## 1. Executive summary

PIOS now has an AI-first structured interpretation stage for incoming natural-language Telegram text. Gemini receives the original message and bounded persisted context, validates a Zod interpretation, and the existing orchestrator remains responsible for authorization, routing, capabilities, quality gates, database actions, and Telegram delivery.

Ordinary conversation bypasses specialized playbook execution. Registered active playbooks remain for genuinely specialized workflows.

The live database root cause for the execution-persistence failure was confirmed and migration `0015_execution_trace_correlation.sql` was applied transactionally to the configured `neondb` application target. A controlled insert/update/delivery test passed and synthetic data was deleted.

Telegram duplicate-start protection and 409 diagnostics were added. No Node process was killed and the owner's manual terminal workflow was preserved.

## 2. Terminal error investigation

### Failed `playbook_executions` insertion

Confirmed:

- The live `playbook_executions` table lacked `telegram_update_id`, `telegram_message_id`, `original_message`, `normalized_message`, `language_resource_version`, and `interpretation_source`.
- The live table also lacked `playbook_executions_telegram_update_idx`.
- The live database target was `neondb` on the configured Neon host.
- No live Drizzle migration-history table was discovered.
- The previous runtime insertion therefore attempted columns that did not exist in the live schema.
- The executor caught the start insert failure and returned an in-memory record with a generated ID, allowing the response to continue even though no durable row existed.

Fixed:

- Start persistence failures now set `durablyRecorded=false`.
- The diagnostic includes SQLSTATE/code where available, redacted context identifiers, playbook, and intent.
- Completion/delivery updates skip missing nondurable records instead of updating or claiming a row.
- A user-safe response can still complete where the underlying capability is safe.

### Telegram 409 conflict

The supplied terminal evidence reported a grammY 409 `terminated by other getUpdates request`. Current process inspection identified running Node commands for `npm run dev`, `tsx watch src/index.ts`, and an application child process. The exact competing process responsible for the historical 409 was not retained in a correlatable log.

Confirmed possibilities:

- `tsx watch` can restart the application and overlap an older child/parent lifecycle.
- A second terminal or hosted runtime can independently poll the same bot token.
- The owner has a manual terminal workflow that must remain authoritative.

Not performed:

- No process was killed.
- No credential or polling mode was changed.
- No historical poller was identified with enough evidence to attribute the 409 to one of these processes.

The implementation now prevents duplicate start calls within one process and logs a specific 409 competing-poller condition without crashing the HTTP server.

## 3. Database migration

- Target before migration: configured `DATABASE_URL`, database `neondb`, public schema.
- Credential data: not printed or stored in this report.
- Migration before: six correlation columns and the correlation index were absent.
- Migration history: no discovered live Drizzle migration table; repository journal entries remain through `0014`.
- Action: applied `drizzle/0015_execution_trace_correlation.sql` transactionally.
- Result:
  - all six additive columns exist with the expected text/bigint types;
  - `playbook_executions_telegram_update_idx` exists on `(chat_id, telegram_update_id)`;
  - controlled synthetic insert, status update, and delivery update passed;
  - synthetic row was deleted.
- No table, historical row, migration record, or news/document/reminder data was deleted.
- Migration-history reconciliation remains a controlled follow-up: do not falsify history or replay all earlier migrations against a database whose migration provenance is unknown.

## 4. AI-first architecture

```text
Telegram update
  -> owner authorization
  -> update/message idempotent persistence
  -> original text preserved
  -> bounded conversation/story context
  -> Gemini structured interpretation
  -> Zod schema validation
  -> deterministic fallback or backend validation
  -> central orchestrator
  -> capability/playbook routing
  -> quality gates and database safety
  -> response generation
  -> Telegram delivery
  -> outgoing persistence and delivery status
```

The interpretation contract includes original/interpreted/normalized text, intent, entities, parameters, context references, communicative purpose, tone, language style, ambiguities, confidence, clarification requirement, suggested capability/playbook, and a concise reasoning summary.

AI output is untrusted. It cannot execute SQL, shell commands, Telegram actions, or arbitrary tools. The backend enforces owner authorization, the typed registry, active/planned status, existing database safety, destructive-operation confirmation, and quality gates.

If Gemini is unavailable or returns invalid JSON, PIOS uses the deterministic resolver where safe or requests clarification rather than claiming successful interpretation.

## 5. Playbook architecture

A PIOS playbook is a versioned reusable Markdown workflow package registered with typed intent mappings, required capabilities, toolbox assets, quality checks, safety constraints, and active/planned status.

It differs from:

- **Orchestrator:** coordinates interpretation, context, routing, execution, quality gates, and response.
- **Capability:** performs a specific function.
- **Tool:** implements a capability at the infrastructure level.
- **General conversation:** direct natural response that does not require specialized workflow instructions.

Ordinary greetings, jokes, thanks, and casual questions bypass specialized playbook execution. Specialized workflows include news briefs/story resolution, topic watches, documents, reminders, and evidence-led research.

Existing inventory:

- Active: `general-conversation`, `news-intelligence`, `topic-monitoring`, `document-intelligence`, `research-methodology`, `reminder-management`.
- Planned: `career-intelligence`, `scholarship-intelligence`, `nigeria-intelligence`, `ai-intelligence`, `quantum-intelligence`, `research-library`.

Architecture documentation: [PLAYBOOKS_AND_CAPABILITIES.md](docs/architecture/PLAYBOOKS_AND_CAPABILITIES.md).

## 6. Evaluation

Historical deterministic baseline:

- Accuracy 73.0%.
- Macro F1 73.3%.
- Weighted F1 72.5%.
- Playbook selection 73.5%.
- Clarification 89.5%.
- Contextual reference 99.5%.

Re-run after the initial language pass:

- Accuracy 73.0%.
- Macro F1 73.3%.
- Weighted F1 72.5%.
- Same historical playbook/clarification/context metrics.

Nigerian/Pidgin separate deterministic evaluation:

- Dataset 40 examples, development/validation/final splits.
- Deterministic accuracy 35.0%.
- Development 31.25%, validation 28.57%, final 50.0%.
- Confusion matrix and per-class metrics: [nigerian-language-understanding.v1.json](eval/reports/nigerian-language-understanding.v1.json).

Live AI-first interpretation is partially verified by owner-facing Telegram tests. The independent 90-example live Gemini evaluator was blocked by free-tier quota exhaustion after observed 503, invalid structured-output, and timeout failures. No completed 90-example live accuracy score is claimed.
Separate existing Gemini-assisted 20-example evaluation: accuracy 90.0%, macro F1 86.8%, playbook selection 100.0%, clarification 95.0%, zero mistakes introduced. This evaluates the existing Gemini fallback track, not a complete 90-example AI-first end-to-end evaluation.

## 7. Telegram verification

- Automated Telegram middleware/routing suites: passed offline.
- Mocked provider and delivery-status suites: passed offline.
- Live Node process/command inspection: performed.
- Live database migration/persistence test: passed.
- Live Gemini interpretation: PARTIALLY VERIFIED; 503/invalid output/timeout/quota failures observed.
- Actual owner-facing Telegram acceptance: verified for greeting, runtime introspection, Pidgin AI news, story follow-up, planned scholarship, destructive clarification, and reminder create/cancel.
- Polling conflict was reported by owner; it was not reproduced or resolved by killing processes.

## 8. Files changed

Important implementation files:

- [language-understanding.ts](src/ai/language-understanding.ts)
- [language-understanding prompt](prompts/tasks/language-understanding.md)
- [conversation-service.ts](src/intelligence/interaction/conversation-service.ts)
- [executor.ts](src/intelligence/playbooks/executor.ts)
- [types.ts](src/intelligence/playbooks/types.ts)
- [bot.ts](src/telegram/bot.ts)
- [index.ts](src/index.ts)
- [schema.ts](src/db/schema.ts)
- [0015 migration](drizzle/0015_execution_trace_correlation.sql)

## 9. Documentation updated

- [HANDOVER.md](HANDOVER.md)
- [README.md](README.md)
- [CHANGELOG.md](CHANGELOG.md)
- [roadmap](docs/02-roadmap.md)
- [system architecture](docs/03-system-architecture.md)
- [Telegram integration](docs/09-telegram-integration.md)
- [AI provider architecture](docs/10-ai-provider-and-model-architecture.md)
- [testing and QA](docs/21-testing-and-quality-assurance.md)
- [development status](docs/23-development-status.md)
- [playbook architecture](docs/architecture/PLAYBOOKS_AND_CAPABILITIES.md)

## 10. Outstanding issues

- Live AI-first Gemini behavior and model/prompt version acceptance.
- Independent adversarial Nigerian/Pidgin evaluation expansion.
- Migration-history reconciliation for Drizzle.
- Live disposable PostgreSQL suite and backup/restore rehearsal.
- Owner-facing Telegram acceptance after the 409 conflict and migration.
- Sustained live PostgreSQL/Telegram reliability.
- Credential rotation.

## 11. Final status

- **IMPLEMENTED**: AI-first interpretation contract, ordinary conversation direct routing, deterministic fallback, nondurable execution handling, Telegram 409 guards.
- **AUTOMATED TEST VERIFIED**: typecheck/build/intelligence/context/playbook suites.
- **DATABASE VERIFIED**: migration `0015` applied and controlled live insert/update/delivery test passed.
- **LIVE AI VERIFIED**: existing Gemini-assisted 20-example fallback evaluation passed at 90.0% accuracy; the full 90-example AI-first live evaluation is blocked by quota.
- **TELEGRAM OWNER VERIFIED**: greeting, runtime introspection, Pidgin AI news, story follow-up, scholarship rejection, destructive clarification, and reminder create/cancel.
- **PARTIALLY VERIFIED**: historical and Nigerian/Pidgin evaluation datasets.
- **BLOCKED**: live migration-history reconciliation and sustained owner-facing polling acceptance until runtime evidence is available.
- **DEFERRED: OWNER ACTION REQUIRED**: Telegram credential rotation.
