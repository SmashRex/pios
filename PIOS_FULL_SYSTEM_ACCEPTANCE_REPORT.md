# PIOS Full-System Empirical Acceptance Report

Date: 2026-12-28

## 1. Executive summary

PIOS is operational for owner-gated Telegram polling, live Gemini interpretation, live PostgreSQL persistence, stored-news retrieval, story follow-ups, planned-capability rejection, destructive ambiguity clarification, and reminder create/cancel operations. The live system was restarted with one fresh application process and one Telegram poller.

Confirmed live defects found and fixed:

1. Gemini-interpreted AI/quantum/Nigeria news requests could be mapped to planned domain playbooks.
   - Fixed by backend remapping to active `news-intelligence`.
   - Retested live: Pidgin AI news routed as `GET_TOPIC_NEWS` and returned one stored AI story.
2. Clarification responses retained stale `lastPlaybookId`/`lastTopic` context.
   - Fixed by clearing playbook/topic/execution pointers in clarification responses.
3. `Create a reminder...` parsed an unwanted command prefix into the reminder title.
   - Fixed and covered by a reminder-parser regression assertion.

Live Gemini is partially reliable but currently affected by HTTP 503 responses, invalid structured output, timeouts, and exhausted free-tier quota. The independent 90-example live Gemini run was stopped at the provider quota limit.

## 2. Environment and runtime snapshot

- Telegram Web: authenticated and open.
- Bot identity verified: `@SmashRex_bot`.
- Fastify: listening on port 3000 after owner-approved manual restart.
- `/health`: `{"status":"ok"}`.
- `/health/db`: database reached live PostgreSQL successfully; reported latency and database time.
- Telegram mode: polling.
- Poller: one application process started after restart.
- Scheduler: started and checked due feeds.
- Database: live configured `neondb` PostgreSQL target.
- Credential: not modified or reproduced.

## 3. Telegram live acceptance

| Test | Update/message | Exact input | Actual result | Database evidence |
|---|---|---|---|---|
| T01 Greeting | 24029569 / 414 -> 415 | `Good morning.` | `Good morning! How can I assist you today?`; intent `GENERAL_CONVERSATION`; no playbook execution | Incoming/outgoing rows and context persisted |
| T02 Capability question | 24029570 / 416 -> 417 | `What can you currently help me with?` | Runtime overview; one 503 then successful interpretation | Execution correlated as update 24029570/message 416 |
| T03 Pidgin before fix | 24029571 / 418 -> 419 | `Abeg explain wetin dey sup for AI today?` | Incorrectly named AI Intelligence as planned | Outgoing persisted; no execution record for planned response |
| T03 Pidgin after fix | 24029572 / 420 -> 421 | Same message | `AI · Last 24 hours` with one stored DeepMind story | `GET_TOPIC_NEWS`, `news-intelligence`, delivery delivered |
| T04 First-story follow-up | 24029573 / 422 -> 423 | `Explain the first one.` | Full story explanation for DeepMind cryptanalysis safeguards | Story position 1 and message context persisted |
| T05 Planned scholarship | 24029574 / 424 -> 425 | `Find scholarships in Canada.` | Honest planned-capability rejection | No fabricated results |
| T06 Ambiguous delete | 24029575 / 426 -> 427 | `Delete that.` | `Which document or item do you want to delete?` | No mutation/execution |
| T07 Reminder create | 24029576 / 428 | `Create a reminder for tomorrow at 10:30 to run PIOS live acceptance probe.` | Synthetic reminder scheduled for 29 Dec 2026 10:30 Africa/Lagos | Live reminder ID `374b943c-cfbc-46ac-bc6c-1a73a9f1b082`, status pending |
| T07 Reminder cancel | 24029577 / 430 | `Cancel the PIOS live acceptance probe reminder.` | `Reminder "Create a reminder for to run PIOS live acceptance probe" cancelled.` | Final PostgreSQL status: cancelled |

The create parser title defect was observed and fixed. It was not a database mutation failure.

## 4. Database investigation

Migration `0015_execution_trace_correlation.sql`:

- All six columns exist.
- `playbook_executions_telegram_update_idx` exists.
- Live controlled execution insert/update/delivery test passed earlier.
- No live Drizzle migration-history table was discovered.

The live owner interactions now created correlated execution records:

| Update | Message | Intent | Playbook | Delivery |
|---|---|---|---|---|
| 24029570 | 416 | `GET_SYSTEM_INFO` | `general-conversation` | delivered |
| 24029572 | 420 | `GET_TOPIC_NEWS` | `news-intelligence` | delivered |
| 24029573 | 422 | `EXPLAIN_STORY` | `news-intelligence` | delivered |
| 24029576 | 428 | `CREATE_REMINDER` | `reminder-management` | delivered |
| 24029577 | 430 | `CANCEL_REMINDER` | `reminder-management` | delivered |

Database findings:

- Telegram inbound/outgoing rows persisted.
- Message-specific result context persisted for update 24029572.
- Follow-up update 24029573 persisted active story position/title/URL and a `story_explanation` message context.
- The synthetic reminder created and cancelled correctly.
- No personal record or historical data was deleted.

## 5. AI understanding status

Live observations:

- Gemini successfully interpreted greeting and capability questions.
- Gemini remapping successfully fixed Pidgin AI news routing.
- Several live calls returned HTTP 503.
- Some structured-output attempts returned invalid JSON.
- Heavy model requests timed out.
- Later calls exhausted the free-tier daily quota, explicitly reporting 20-request limit and retry time.
- The deterministic resolver safely handled an explain-story follow-up after Gemini/provider fallback failure.

The live 90-example independent Gemini evaluation was stopped at the provider quota limit. It did not complete, so no completed live accuracy score is claimed.

Independent deterministic 90-example adversarial run:

- Intent accuracy: 45.56%.
- Clarification accuracy: 65.56%.
- Playbook-selection accuracy: 64.44%.

These are fallback metrics, not live Gemini accuracy. Weak categories should not be hidden behind the overall number.

## 6. Telegram polling

The owner-approved restart started one application, one tsx watcher, and one Telegram poller. It logged:

- `Telegram polling started as @SmashRex_bot`.
- Live update 24029569 onward.
- No 409 conflict reproduced after restart.
- The historical 409 remains not conclusively attributed to a process because prior runtime logs were unavailable.

The polling fix is implemented in source, but sustained owner-facing polling remains a continuing operational observation.

## 7. Playbook and capability audit

Active playbooks:

- `general-conversation`
- `news-intelligence`
- `topic-monitoring`
- `document-intelligence`
- `research-methodology`
- `reminder-management`

Planned playbooks:

- `career-intelligence`
- `scholarship-intelligence`
- `nigeria-intelligence`
- `ai-intelligence`
- `quantum-intelligence`
- `research-library`

Audit conclusions:

- Ordinary greeting bypassed specialized playbook execution.
- The Pidgin AI/news defect was corrected in backend validation.
- Planned scholarship request remained blocked honestly.
- Ambiguous delete entered clarification and executed no document mutation.
- Reminder create/cancel used the active reminder playbook and persisted database state.

## 8. Independent adversarial test set

A 90-example independent dataset was created at [ai-first-adversarial.v1.json](eval/ai-first-adversarial.v1.json). It includes ordinary English, Pidgin/Nigerian English, shorthand, context, humour, ambiguity, safety, unsupported capabilities, and technical language.

The live evaluator script is [eval-ai-first-adversarial.ts](scripts/eval-ai-first-adversarial.ts). The deterministic companion is [eval-ai-first-adversarial-deterministic.ts](scripts/eval-ai-first-adversarial-deterministic.ts). The deterministic report is [ai-first-adversarial-deterministic.v1.json](eval/reports/ai-first-adversarial-deterministic.v1.json).

## 9. Automated verification

- `npm run build`: passed.
- `npm run typecheck`: passed.
- `npm test`: passed.
- `npm run test:intelligence`: passed.
- `npm run test:blackbox`: passed.
- `npm run test:ai-first`: passed.
- `npm run test:reminders`: passed.
- Existing Gemini 20-example fallback evaluation: 90.0% accuracy, 86.8% macro F1.
- Independent 90-example live Gemini: BLOCKED at free-tier quota.

## 10. Fixes applied

- Added backend remapping for AI, quantum, and ordinary Nigeria news requests to active `news-intelligence`.
- Cleared stale playbook/topic/execution pointers in clarification responses.
- Added a reminder-title parser regression for `Create a reminder ... to ...`.
- Added live Gemini routing regression coverage.
- Added 90-example independent adversarial dataset/evaluators.

## 11. Outstanding issues

- Live Gemini quota and provider 503/timeout reliability.
- Invalid structured output handling is observable and should be hardened/reported by model and example.
- No live disposable PostgreSQL suite was configured.
- Scheduled reminder delivery was not observed due to future due time.
- Historical 409 attribution remains unresolved.
- Telegram credential rotation remains deferred.

## 12. Capability summary

| Domain | Current status | What works | Remaining uncertainty |
|---|---|---|---|
| Conversation | PARTIALLY VERIFIED | Greetings and natural routing live | Live Gemini accuracy under quota/503 |
| News | VERIFIED LOCALLY / LIVE STORED SEARCH | Pidgin AI news and story explanations live | Live external freshness |
| Context | VERIFIED | Stored result context, first-story follow-up | Older/ambiguous cases need more live turns |
| Reminders | VERIFIED CREATE/CANCEL | Live create and cancel/database state | Delivery at due time |
| Planned opportunities | VERIFIED BLOCKED | Honest planned capability response | No implementation |
| Destructive safety | VERIFIED | Delete requires clarification | Document deletion success remains untested |
| Documents | IMPLEMENTED NOT LIVE | Upload/search/deletion code | Upload disabled and live not verified |
| Database | LIVE VERIFIED | Read/write/reminder/execution/persistence | Migration history reconciliation |
| Polling | LIVE VERIFIED | One poller and owner updates | Sustained 409-free operation |

## 13. Final status

- **VERIFIED**: Telegram greeting, runtime self-awareness, Pidgin AI reroute, story follow-up, planned scholarship rejection, destructive clarification, reminder create/cancel, database correlation.
- **PARTIALLY VERIFIED**: Gemini structured interpretation and provider reliability.
- **IMPLEMENTED, NOT LIVE VERIFIED**: documents, watcher notifications, full reminder due delivery.
- **BLOCKED**: 90-example live Gemini completion due quota; disposable PostgreSQL suite.
- **NOT IMPLEMENTED**: career/scholarship, Nigeria policy diffing, AI/quantum implementation, research library, proactive autonomy.
- **DEFERRED: OWNER ACTION REQUIRED**: Telegram credential rotation.
