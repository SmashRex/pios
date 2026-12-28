# Repository Structure

## First-party directories

```text
.
├── README.md                         # Project entry point and docs navigation
├── HANDOVER.md                       # Current engineering handover
├── CHANGELOG.md                      # Milestone & migration summary
├── PIOS_REMEDIATION_ISSUE_TRACKER.md # Original seven-phase issue status
├── AGENTS.md                         # Permanent AI engineering-session instructions
├── .env.example                      # Configuration template (no secrets)
├── package.json / package-lock.json  # Dependencies & npm scripts
├── tsconfig.json                     # App TypeScript compiler config
├── drizzle.config.ts                 # Drizzle Kit config (DATABASE_URL)
├── docs/                             # Maintained technical & roadmap docs (00–25)
├── drizzle/
│   ├── 0000_*.sql ... 0014_*.sql     # 15 additive PostgreSQL migration entries
│   └── meta/                         # Drizzle snapshots & migration journal
├── playbooks/
│   ├── core/                         # general-conversation.md, research-methodology.md
│   ├── intelligence/                 # news, topic-monitoring, nigeria, ai, quantum
│   ├── knowledge/                    # document-intelligence, research-library
│   └── opportunities/                # career-intelligence, scholarship-intelligence
├── toolbox/
│   ├── manifest.json                 # Approved playbook asset registry
│   ├── references/                   # Source evaluation & quality checklists
│   ├── schemas/                      # Resolved intent JSON schema
│   └── templates/                    # Brief & story formatting templates
├── prompts/
│   ├── system/                       # core-agent.md
│   ├── tasks/                        # Chat, intent classification, brief selection & story explanation prompts
│   └── tests/                        # Classifier test fixtures
├── scripts/                          # Offline unit/black-box/SSRF suites, guarded DB tests & ops helpers
│   ├── test-db-guard.ts              # Mandatory isolation guard for PostgreSQL tests
│   └── test-blackbox-acceptance.ts   # End-to-end offline black-box acceptance suite
└── src/
    ├── ai/                           # Gemini REST adapter, task routing, usage tracking & prompt loader
    ├── brief/                        # Stored-news brief selection, persistence & item explanation
    ├── db/                           # PostgreSQL pool & Drizzle schema
    ├── documents/                    # Opt-in TXT/PDF/DOCX extraction, search & deletion
    ├── email/                        # Optional Resend email adapter
    ├── intelligence/
    │   ├── interaction/              # Orchestrator, intent/time-window/context resolvers, search, formatting, introspection
    │   └── playbooks/                # Loader, registry, resolver, executor & quality-gate validators
    ├── news/                         # RSS/Atom parsing, SSRF-safe HTTP fetch, source checker & topic watchers
    ├── scheduler/                    # Persistent jobs, leases, retries, run history & handlers
    ├── telegram/                     # Grammy bot, owner gate, commands, message persistence & delivery status
    ├── config.ts
    ├── current-date-and-time.ts
    ├── index.ts
    └── server.ts
```

## Important script categories

- **Offline unit/security/context suites (`npm test`, `npm run test:intelligence`, `npm run test:blackbox`):** Force `NODE_ENV=test` and `PIOS_DISABLE_DB_PERSISTENCE=true` before module imports so they never touch live PostgreSQL or external APIs.
- **Guarded PostgreSQL integration tests (`npm run test:db`, `scripts/test-message-context-db.ts`):** Protected by `scripts/test-db-guard.ts`; fail closed unless `PIOS_ALLOW_DB_TESTS=true` AND an explicit disposable `PIOS_TEST_DATABASE_URL` (non-`neondb`) are supplied.
- **Operational utilities:** `scripts/add-test-news-sources.ts` (idempotent `onConflictDoNothing` seed list including `FMCIDE Nigeria` & `TechCabal`), `scripts/run-news-check-now.ts`, DB/API probes (`db-test.ts`, `telegram-me.ts`).

The root-level `PIOS_*.md` reports remain untouched historical point-in-time snapshots.
