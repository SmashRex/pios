# Repository Structure

## Tracked first-party inventory

The inspected Git tree has 97 tracked files: 37 `src/` files, 33 `scripts/` files, 15 `drizzle/` files, 7 `prompts/` files, and 5 root configuration/lock files. `node_modules/` is installed dependency content, not first-party application code.

```text
.
├── README.md                         # Project entry point and docs navigation
├── HANDOVER.md                       # Current development handover
├── CHANGELOG.md                      # Milestone summary, not runtime proof
├── .env.example                      # Credential placeholders and non-secret example defaults
├── package.json / package-lock.json  # Scripts and locked dependencies
├── tsconfig.json
├── drizzle.config.ts
├── docs/                             # Architecture, operations, roadmap and domain specs
├── drizzle/
│   ├── 0000_*.sql ... 0007_*.sql     # Eight additive schema migrations
│   └── meta/                         # Eight snapshots and migration journal
├── prompts/
│   ├── system/                       # Core system prompt
│   ├── tasks/                        # Runtime and unused prompt variants
│   └── tests/                        # Classifier cases (data fixture)
├── scripts/                          # Manual operations, probes and ad hoc tests
└── src/
    ├── ai/                           # Gemini adapter/task routing, fallback, quotas and prompts
    ├── brief/                        # On-demand news brief workflow
    ├── db/                           # Pool and Drizzle schema
    ├── documents/                    # Telegram download and bounded text extraction/search
    ├── email/                        # Optional Resend adapter
    ├── news/                         # RSS/Atom, safe fetch, watcher matching
    ├── scheduler/                    # Persistent jobs, leases, retry and handlers
    ├── telegram/                     # Bot and message flows
    ├── config.ts
    ├── current-date-and-time.ts
    ├── index.ts
    └── server.ts
```

## Important scripts

- Manual feed fetch: `scripts/run-news-check-now.ts`.
- DB inspection: `scripts/db-test.ts`, `db-tables.ts`, `db-messages.ts`, plus show-saved scripts. They use configured DB and should be treated as integration utilities.
- Provider/bot probes: Gemini scripts and `telegram-me.ts` make external API requests.
- Pure/local checks: feed parser, brief formatting, reply parser and overlap tracking scripts.
- DB-writing scripts include source insertion, duplicate tests, brief reuse/storage tests, model-count tests, entity-link tests and story-change tests. Read each before executing.
- Webhook test requires a live local server and DB and creates/deletes rows.

## Documentation and Git status

The 97-file tracked Git tree describes the committed baseline; subsequent work in this workspace has modified tracked package/source files and added untracked reports, docs, migration/source/test files. The documentation baseline, prior iteration reports and this new implementation report are untracked; nothing has been staged or committed. `layer7-review-bundle.txt` is pre-existing, preserved and not authoritative. This is a point-in-time status; check `git status --short` before further changes. `.env` is ignored and must not be committed.

For function-level module behavior, see [architecture](03-system-architecture.md), [database](08-database-and-data-model.md), and [prompt catalogue](25-prompt-catalog.md).
