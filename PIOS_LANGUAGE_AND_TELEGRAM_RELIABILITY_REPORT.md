# PIOS Language and Telegram Reliability Report

Date: 2026-12-28

## 1. Executive summary

This engineering pass added:

- A versioned deterministic language-normalization resource that preserves the exact Telegram message.
- Telegram update and message identifiers, original/normalized text, language-resource version, and interpretation source on playbook executions.
- A separate Telegram delivery error type so send failures are not recorded as generic execution failures.
- A Nigerian English/Pidgin evaluation dataset with development, validation, and final splits.

Remaining:

- The 200-example historical deterministic baseline did not improve; it reproduced 73.0% accuracy, 73.3% macro F1, 72.5% weighted F1, 73.5% playbook selection, 89.5% clarification, and 99.5% contextual-reference accuracy.
- The initial 40-example Nigerian/Pidgin evaluation is weak at 35.0% deterministic accuracy. This is reported honestly and is not described as production reliability.
- No live Gemini run or owner-facing Telegram acceptance session was executed in this workspace session.
- Migration `0015` was subsequently applied and verified live in the follow-up engineering pass; see [PIOS_AI_FIRST_ARCHITECTURE_AND_RELIABILITY_REPORT.md](PIOS_AI_FIRST_ARCHITECTURE_AND_RELIABILITY_REPORT.md).

## 2. Initial findings

The handover identified intermittent Telegram persistence/network failures and earlier unrelated story, watch, and inbound-persistence failures. Existing code already contained:

- Telegram owner authorization and update idempotency.
- Per-chat sequential message handling.
- Durable conversation context and message-specific result lists.
- Story references, ambiguity clarification, and process-restart coverage.
- Playbook execution and `delivery_status` telemetry.

The gaps addressed here were:

- Normalized text and original text were not explicitly separated.
- Story/context resolution depended on existing pointers and message contexts but execution records did not correlate directly to Telegram update/message IDs.
- Telegram send exceptions and outgoing persistence exceptions were not distinguished consistently.
- Console logging did not provide a focused update/chat/message correlation line.
- No separate Nigerian English/Pidgin evaluation dataset existed.

## 3. Implementation details

Modified or added:

- [language-normalizer.ts](src/intelligence/interaction/language-normalizer.ts): `ng-language-v1` deterministic normalization for a bounded set of Pidgin/Nigerian expressions and common typos.
- [conversation-service.ts](src/intelligence/interaction/conversation-service.ts): stores original text, passes normalized text to routing, and associates trace fields with playbook execution.
- [intent-resolver.ts](src/intelligence/interaction/intent-resolver.ts): normalizes deterministically before routing and adds Nigerian/career/scholarship/news patterns.
- [handle-text-message.ts](src/telegram/handle-text-message.ts): logs update/chat/message correlation and records delivery failure status.
- [store.ts](src/telegram/store.ts): distinguishes `TelegramDeliveryError` from outgoing persistence warnings.
- [schema.ts](src/db/schema.ts): adds optional Telegram correlation and interpretation fields to `playbook_executions`.
- [0015_execution_trace_correlation.sql](drizzle/0015_execution_trace_correlation.sql): additive migration with an update/message index.
- [nigerian-english-pidgin.v1.json](eval/nigerian-english-pidgin.v1.json): 40 examples across development, validation, and final splits.
- [eval-nigerian-language-understanding.ts](scripts/eval-nigerian-language-understanding.ts): deterministic metrics and confusion-matrix output.

No credential, environment secret, migration history, table, record, feed, or authorization configuration was changed.

## 4. Execution traceability

The end-to-end correlation keys are now:

1. Telegram `update_id`
2. Owner chat ID
3. Telegram incoming `message_id`
4. Incoming persistence row
5. Playbook execution UUID
6. Intent, playbook, source, original text, normalized text
7. Capabilities invoked and quality checks
8. Execution outcome
9. Outgoing Telegram message ID
10. Delivery status and meaningful failure reason

An actual live redacted execution trace was unavailable in this session because no owner-facing Telegram interaction or live runtime session was available. The existing owner acceptance report remains the source of prior observed live behaviour, and it did not provide a complete redacted trace that could be safely reproduced here.

## 5. Contextual understanding

Existing persisted `telegram_message_contexts` and `conversation_context` remain the resolution sources. The resolver prioritizes:

1. Direct Telegram reply context.
2. Entity-linked brief context.
3. Recent message-specific result lists.
4. Active story/chat pointers.
5. Legacy latest brief fallback.

Numbered references resolve against the selected list, ambiguous lists require clarification, and process restarts are covered by serialized context tests.

Automated contextual checks passed in the 24-case conversational-context suite, including:

- Numbered references after restart.
- Direct replies to older messages.
- Multiple result sets.
- Ambiguous unquoted follow-ups.
- Watch-list responses interrupting active story context.
- Explicit links for one of several stories.
- Rapid sequential message handling.

## 6. Language understanding

The implementation uses deterministic-first routing:

1. Preserve exact original text.
2. Apply `ng-language-v1` whitespace, typo, and bounded Pidgin phrase normalization.
3. Run the existing deterministic intent resolver.
4. Use existing validated Gemini fallback for unresolved or semantic cases through the existing orchestrator.
5. Pass only validated structured intent/extraction into playbooks.

Normalization deliberately avoids negation, dates, times, amounts, names, technical terms, product names, URLs, file names, identifiers, and destructive targets. It does not perform broad substitutions for sensitive words.

## 7. Evaluation results

### Historical 200-example dataset

- Baseline: accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%.
- Baseline: playbook 73.5%, clarification 89.5%, contextual reference 99.5%.
- After run: accuracy 73.0%, macro F1 73.3%, weighted F1 72.5%.
- After run: playbook 73.5%, clarification 89.5%, contextual reference 99.5%.
- Dataset: `eval/language-understanding.v1.json`, version `1.0.0`.
- Prompt/model: deterministic-only; no LLM used.

### Nigerian English/Pidgin dataset

- Dataset: `eval/nigerian-english-pidgin.v1.json`, version `1.0.0`, 40 examples.
- Resource: `ng-language-v1`.
- Deterministic-only accuracy: 35.0%.
- Development split: 5/16 = 31.25%.
- Validation split: 4/14 = 28.57%.
- Final split: 5/10 = 50.0%.
- Strongest evaluated areas: career information and deletion handling.
- Weak areas: contextual continuation, news-topic routing, and some opportunity/story-label mappings.
- Confusion matrix and per-class metrics: [nigerian-language-understanding.v1.json](eval/reports/nigerian-language-understanding.v1.json).
- This low result is a known evaluation limitation and not evidence of a production-ready Pidgin classifier.

Gemini-assisted existing fallback evaluation was executed: 20 examples, 90.0% accuracy, 86.8% macro F1, 100.0% playbook selection, 95.0% clarification, 0 mistakes introduced. This result does not verify the new AI-first interpretation contract end-to-end.

## 8. Telegram acceptance results

- Automated isolated/typecheck suites: passed.
- Mocked Telegram/provider tests: existing suite passed within isolated test configuration.
- Isolated database tests: not run as a live disposable-PostgreSQL session.
- Actual live Gemini: not run.
- Actual owner-facing Telegram: not run.
- Telegram acceptance remains an owner/manual verification item.

Owner-facing checklist:

1. Greetings and ordinary follow-ups.
2. Latest AI, Nigerian, NITDA, and quantum news.
3. Misspellings, abbreviations, Nigerian English, Pidgin, mixed language.
4. “First/second/last/other story”, “continue”, and follow-ups after unrelated messages.
5. Unsupported capability and missing-source handling.
6. Database/Gemini/Telegram failure handling.
7. Non-owner rejection and ambiguous destructive-request clarification.

## 9. Security and safeguards

- Owner-only authorization remains in place.
- Existing database isolation guards remain intact.
- SSRF and database write guards were not weakened.
- Telegram credential was not modified or exposed.
- Execution logs added chat/update/message IDs only; no bot token or normalized private-document content is logged.
- Outgoing text persistence remains limited to existing Telegram message storage behavior.

`DEFERRED: OWNER ACTION REQUIRED`

## 10. Outstanding issues

- Nigerian/Pidgin evaluation accuracy is insufficient and requires independent adversarial expansion rather than rule-tuning against the final split.
- Gemini-assisted interpretation and full orchestrator live verification remain unperformed.
- Live migration `0015` was applied and queried live; Drizzle migration-history reconciliation remains outstanding.
- Live Telegram acceptance and real delivery-success evidence remain unperformed.
- Intermittent PostgreSQL/DNS/network behavior from the existing handover remains a live acceptance blocker.
- The Telegram credential is still outstanding for owner rotation.

## 11. Final status

- **IMPLEMENTED**: versioned normalization, original-text preservation, correlation fields, delivery classification.
- **AUTOMATED TEST VERIFIED**: typecheck and 59 intelligence/context/playbook/reminder tests passed.
- **PARTIALLY VERIFIED**: 200-example historical evaluation and 40-example Nigerian/Pidgin deterministic evaluation.
- **UNVERIFIED**: actual live Gemini interpretation.
- **UNVERIFIED**: live disposable-PostgreSQL migration/application.
- **UNVERIFIED**: actual owner-facing Telegram acceptance.
- **BLOCKED**: sustained live Telegram/runtime acceptance requires owner participation and a live runtime.
- **DEFERRED: OWNER ACTION REQUIRED**: Telegram credential rotation.
