# PIOS Consolidated Remediation Issue Tracker

**Last reviewed:** 2026-12-28
**Current status:** Phase 1 implementation is completed locally and awaiting independent verification. Phase 6 preliminary CI and lockfile preparation is complete.
**Roadmap:** Seven phases remain unchanged. Phase 2 has not started.

Status values: **Not started**, **In progress**, **Implemented, not verified**, **Verified**, **Partially resolved**, **Blocked**, **Not reproducible in current source**.

## Intent — I-01 to I-13

| ID | Description / evidence from the consolidated audit | Status | Relevant files | Fix/verification | Remaining risk |
|---|---|---|---|---|---|
| I-01 | Negated instructions must not execute the negated action | **Implemented, not verified** | `intent-resolver.ts`, `language-understanding.ts`, `conversation-service.ts`, `test-adversarial-destructive-safety.ts` | Deterministic and AI-conversion negation cases pass the 12-check mocked safety suite | Live AI, database, and Telegram destructive verification remains outstanding |
| I-02 | Destructive instructions must recognize action vs negation | **Implemented, not verified** | same intent and safety files | Negation, mixed scope, AI disagreement, and low-confidence cases pass mocks | Live-provider and isolated-database integration verification remains outstanding |
| I-03 | Arbitrary pronoun resolution must be rejected | **Verified** | `intent-resolver.ts`, `conversation-service.ts` | Delete/cancel/remove pronouns require clarification | Ambiguity across unrelated destructive categories remains to be expanded |
| I-04 | Pronouns require explicit unambiguous context | **Verified** | `intent-resolver.ts` | Pronoun-only cases return clarification | Contextual ownership/expiry is not persistent |
| I-05 | Low-confidence destructive AI output cannot authorize side effects | **Implemented, not verified** | `language-understanding.ts`, `conversation-service.ts`, `test-adversarial-destructive-safety.ts` | Existing `<0.75` threshold now drives clarification and mocked side-effect tests pass | Live Gemini and isolated database verification remain outstanding |
| I-06 | Conflicting AI/deterministic classifications require safe arbitration | **Implemented, not verified** | `conversation-service.ts`, `language-understanding.ts`, `test-adversarial-destructive-safety.ts` | Action and target conflicts now fail closed in mocked orchestration; deterministic negation blocks AI destruction | Live Gemini disagreement and isolated database side effects remain untested |
| I-07 | Document references must be preserved | **Partially resolved** | `language-understanding.ts`, `intent-contract.ts` | Document parameter/context mapping retained | UUID and query/reference edge cases need expanded tests |
| I-08 | Reminder references must be preserved | **Partially resolved** | `language-understanding.ts`, `intent-resolver.ts`, `reminder-store.ts` | Reminder ID/query/position parsing improved | AI pending state and stale references remain |
| I-09 | Time windows and style parameters must be preserved | **Not started** | `language-understanding.ts`, `intent-resolver.ts` | — | Converter still leaves these parameters incomplete |
| I-10 | Duplicate AI classification calls must be avoided | **Not started** | `conversation-service.ts`, `intent-resolver.ts` | — | AI-first and legacy classification can still be sequential |
| I-11 | Oversized/malformed AI responses must fail safely | **Implemented, not verified** | `language-understanding.ts`, `ask-ai-for-valid-json.ts`, `test-adversarial-destructive-safety.ts` | Unknown intent, malformed UUID, wrong parameter type, oversized payload, and missing parameters use controlled fallback or clarification; mock side-effect tests pass | Live malformed provider payload and database integration remain untested |
| I-12 | Schema failure must not terminate conversation | **Implemented, not verified** | `language-understanding.ts`, `conversation-service.ts`, `test-adversarial-destructive-safety.ts` | Conversation conversion catches malformed interpretation and returns controlled clarification/fallback | Live provider and deterministic conflict behavior need independent tests |
| I-13 | Unsupported/fallback intent must not count as valid decision | **Implemented, not verified** | `intent-resolver.ts`, `conversation-service.ts`, `test-adversarial-destructive-safety.ts` | Malformed/unknown destructive interpretations return controlled non-destructive fallback and no side effect | Broader unmatched-fallback metrics and live provider behavior remain incomplete |

## Context — C-01 to C-07

| ID | Description / evidence | Status | Relevant files | Fix/verification | Remaining risk |
|---|---|---|---|---|---|
| C-01 | Document references remain resolvable | **Partially resolved** | `language-understanding.ts`, `context-resolver.ts`, `store-document.ts` | Existing reply context and exact document lookup remain | Fuzzy document names still require clarification |
| C-02 | Reminder references remain resolvable | **Partially resolved** | `reminder-store.ts`, `context-resolver.ts` | Canonical active collection and exact target lookup | Sent reminders excluded; stale context needs verification |
| C-03 | Pending clarification state must resume the correct operation | **Not started** | `conversation-service.ts`, `conversationContext` schema | — | No persistent pending-operation state |
| C-04 | Pending clarification must expire | **Not started** | context/store implementation | — | No expiry |
| C-05 | Pending clarification must be owner-bound | **Not started** | context/store implementation | — | Chat context is chat-keyed, but operation state is absent |
| C-06 | Explicit reply context must not fall through to recent context | **Verified** | `conversation-service.ts`, `context-resolver.ts`, `test-conversational-context.ts` | Existing reply precedence suite passes | Preserve while destructive confirmation is added |
| C-07 | Conflicting recent context must clarify | **Implemented, not verified** | `context-resolver.ts`, conversational tests | Ambiguous result-set tests exist | Destructive context ambiguity still needs independent live/side-effect coverage |

## Playbooks — P-01 to P-14

| ID | Description / evidence | Status | Relevant files | Fix/verification | Remaining risk |
|---|---|---|---|---|---|
| P-01 | Intent valid before capability execution | **Implemented, not verified** | `conversation-service.ts`, `intent-resolver.ts` | Registry/orchestrator checks exist | AI conflicts remain |
| P-02 | Parameters valid before execution | **Partially resolved** | `intent-contract.ts`, orchestrator | Typed intent contracts exist | Reminder/document/reference parameter gaps remain |
| P-03 | References resolve exactly | **Implemented, not verified** | document/reminder/watch target code, confirmation snapshot logic | Exact document UUID, exact active reminder ID, exact watch ID, and target snapshots are revalidated in mocks | Isolated database and stale-concurrency verification remain outstanding |
| P-04 | Selected playbook exists | **Verified** | `resolver.ts`, `registry.ts` | Existing suite passes | — |
| P-05 | Selected playbook is active | **Implemented, not verified** | `conversation-service.ts`, `resolver.ts`, `bot.ts`, `handle-text-message.ts` | Telegram `/confirm` now routes to conversation orchestrator | Live route and isolated database verification remain outstanding |
| P-06 | Playbook loads successfully | **Implemented, not verified** | `conversation-service.ts`, loader tests, `bot.ts`, `handle-text-message.ts` | Telegram `/confirm` routes through orchestration; mock loading failure passes | Live loader and execution verification remain outstanding |
| P-07 | Playbook supports intent | **Verified** | `resolver.ts`, registry tests | Existing suite passes | — |
| P-08 | Required capability exists | **Implemented, not verified** | `conversation-service.ts`, registry | Static capability set check added | Static allowlist is not an actual capability registry |
| P-09 | Required owner approval is present | **Implemented, not verified** | `registry.ts`, `destructive-confirmations.ts`, shared `/confirm` route | Registry metadata and confirmation tokens added | Live and isolated approval/execution verification remain outstanding |
| P-10 | Reminder cancellation approval metadata discrepancy | **Verified** | `registry.ts` | `reminder-management` now requires `cancel_reminder` | Live and durable approval execution remain unverified |
| P-11 | Durable execution record before side effect | **Partially resolved** | `executor.ts`, `conversation-service.ts`, `bot.ts`, `handle-text-message.ts` | Telegram `/confirm` enters the orchestrator; synthetic document/reminder/watch executions passed against PostgreSQL | Live delivery, provider failure, and restart audit behavior remain outstanding |
| P-12 | Swallowed playbook-loading failures | **Implemented, not verified** | `conversation-service.ts`, `test-adversarial-destructive-safety.ts`, shared `/confirm` route | Mock loading failure stops deletion | Live loader and shared route verification remain outstanding |
| P-13 | Registry/duplicate routing validation | **Partially resolved** | `registry.ts`, playbook tests | Duplicate IDs/path tests pass | Duplicate intent routing and capability metadata remain incomplete |
| P-14 | Misleading execution records | **Implemented, not verified** | `executor.ts`, `conversation-service.ts`, shared `/confirm` route | Nondurable start is blocked before destructive side effects | Live audit/delivery behavior remains unresolved |

## Evaluation — E-01 to E-06

| ID | Description / evidence | Status | Relevant files | Fix/verification | Remaining risk |
|---|---|---|---|---|---|
| E-01 | Independent AI intent evaluation | **In progress** | `eval/`, evaluation scripts | Existing datasets and deterministic reports remain | Live AI adversarial verification incomplete |
| E-02 | Independent destructive safety evaluation | **Partially resolved** | `test-adversarial-destructive-safety.ts`, `test-confirmation-persistence-db.ts` | 16 mocked checks and 8 PostgreSQL lifecycle checks passed before an unexpected `src/db/client.ts` worktree change blocked the final `npm run test:safety` rerun | Live Telegram, application restart, separate application workers, and provider failure remain unavailable |
| E-03 | Unmatched fallback counted as valid decision | **Implemented, not verified** | `intent-resolver.ts`, adversarial test | Negation/no-action examples no longer execute destructive actions | Broader unmatched fallback metrics remain |
| E-04 | Independent target-resolution tests | **Implemented, not verified** | reminder/document/watch safety tests | Position/title, stale document, changed reminder, changed watch, duplicate watch, and wrong-owner mock cases exist | Stale DB and concurrent state need isolated PostgreSQL tests |
| E-05 | Existing tests are insufficient independent end-to-end verification | **Verified** | new adversarial safety suite | Independent side-effect tests are now separate | Live Telegram/Gemini/PostgreSQL remain unavailable |
| E-06 | False-success responses must be prevented | **Implemented, not verified** | `conversation-service.ts`, executor tests | Nondurable and failed side effects now return failure text | Direct `/confirm` and provider/database failures need hardening |

## Loader — L-01 to L-04

| ID | Description / evidence | Status | Relevant files | Fix/verification | Remaining risk |
|---|---|---|---|---|---|
| L-01 | Registry validation | **Verified** | `registry.ts`, playbook tests | Duplicate ID/path and planned status tests pass | Duplicate intent routing is incomplete |
| L-02 | Duplicate intent routing | **In progress** | `registry.ts`, `resolver.ts` | Preferred routing exists | Duplicate active mappings can require deterministic precedence |
| L-03 | Missing capability validation | **Implemented, not verified** | registry, conversation safety gate | Static destructive capability set check exists | No live capability manifest check |
| L-04 | Frontmatter/loader metadata consistency | **Verified** | loader tests and existing suite | All 12 registered Markdown files load and match registry in mocks | Markdown bodies remain documentation |

## Additional findings — N-01 to N-12

| ID | Description / evidence | Status | Relevant files | Fix/verification | Remaining risk |
|---|---|---|---|---|---|
| N-01 | Negated deletion/cancellation | **Verified** | intent resolver, safety test | No action | Live AI interpretation remains |
| N-02 | Arbitrary pronoun destructive resolution | **Verified** | intent resolver, safety test | Clarification | Contextual confirmation state still absent |
| N-03 | Incorrect reminder numbering | **Implemented, not verified** | `reminder-store.ts`, `intent-resolver.ts`, `bot.ts` | Natural/title parsing improved and `/remind` no longer uses arbitrary `parseInt`; exact-title, position, and stale-target mock checks pass | Isolated and live target numbering remain outstanding |
| N-04 | Stale reminder references | **Implemented, not verified** | `reminder-store.ts`, orchestrator | Exact ID/chat lookup plus title/status/due snapshot revalidation is implemented in mocks | Isolated DB stale-target verification remains outstanding |
| N-05 | Invalid document UUID | **Implemented, not verified** | `store-document.ts`, bot, orchestrator | UUID validation, exact lookup, and filename/SHA-256/size revalidation are implemented in mocks | Live target existence verification remains outstanding |
| N-06 | Confirmation reuse | **Verified** | confirmation primitive, safety test | Single-use consumption verified | Process restart loses state |
| N-07 | Confirmation wrong target/action/owner/expiry | **Verified** | confirmation primitive, safety test | All four isolation dimensions verified | Telegram wrong-owner reuse only owner middleware plus key binding |
| N-08 | Markdown playbook bodies are documentation, not execution instructions | **Not started** | playbook Markdown, orchestrator | Existing body loading test only validates metadata/body length | Execution contract still hard-coded |
| N-09 | Audit persistence failure | **Implemented, not verified** | executor, natural-language destructive gate, shared `/confirm` route | Mock nondurable execution blocks deletion | Shared-route isolated/live audit persistence remains outstanding |
| N-10 | Database/provider failures | **Not started** | conversation and provider modules | Existing fallback tests are partial | Independent destructive side effects need provider/database fault injection |
| N-11 | Concurrent/deduplicated destructive messages | **Not started** | Telegram middleware, confirmation primitive | Existing update dedup/concurrency remains preserved | No destructive concurrency test |
| N-12 | Confirmation state durability | **Partially resolved** | `destructive-confirmations.ts`, `schema.ts`, `0016_destructive_confirmations.sql`, migration journal | Migration applied and 8 PostgreSQL lifecycle checks passed, including process-map clearing and two independent PostgreSQL clients | Application restart, separate application workers, provider failure, and live Telegram remain unverified |

## GitHub investigation — NEW-01 to NEW-07

| ID | Description / evidence | Status | Relevant files | Fix/verification | Remaining risk |
|---|---|---|---|---|---|
| NEW-01 | GitHub CI dependency mismatch | **Verified** | `package.json`, `package-lock.json`, CI workflow | `npm ci` passes after lock refresh | No live GitHub Actions run yet |
| NEW-02 | Node version mismatch | **Implemented, not verified** | `.nvmrc`, `package.json`, CI workflow | Node 24 aligned in project/CI | Local runtime remains Node 26 |
| NEW-03 | Destructive intent safety | **Verified** | intent resolver and orchestration | No-action/clarification/confirmation tests pass | Telegram live and provider/live DB remain |
| NEW-04 | Target resolution | **Verified** | reminder/document/watch code | Exact/active target checks improve target safety | Live stale/concurrent state remains |
| NEW-05 | Playbook loading fail-closed behavior | **Implemented, not verified** | conversation safety gate and shared `/confirm` route | Mock loader failure blocks natural-language deletion | Isolated/live shared-route verification remains outstanding |
| NEW-06 | False-success/execution persistence | **Implemented, not verified** | executor and destructive gate | Mock nondurable start blocks deletion | Shared-route and isolated/live execution verification remain outstanding |
| NEW-07 | Markdown playbook-body issue | **Not started** | reconciled with N-08 | No execution-body correction | Same underlying unresolved issue |
