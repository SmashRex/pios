# Database Engineering and Migration Safety

- Inspect the real schema, migrations, constraints, indexes, relationships, and ORM/query-builder conventions before changing persistence logic.
- Verify the target environment and database identity before running migrations, seed scripts, reset commands, or destructive operations. Never expose connection strings or credentials.
- Prefer additive, backward-compatible schema changes. Plan expand/migrate/contract steps for changes that cannot be deployed atomically.
- Use transactions when a set of writes must succeed or fail together. Understand isolation, locking, and retry implications.
- Preserve referential integrity, uniqueness, tenant boundaries, and data ownership.
- Consider nullability, defaults, existing rows, backfills, large-table locks, index build behaviour, and deployment ordering.
- Provide rollback guidance where practical. A rollback is not safe merely because a down migration exists; assess data loss and irreversible transformations.
- Do not automatically apply generated SQL. Review it and use the project's migration framework.
- Test duplicate records, concurrent writes, stale updates, partial failures, constraint violations, and rollback behaviour where relevant.
- Investigate N+1 queries, unbounded reads, missing indexes, long transactions, inefficient pagination, and connection-pool misuse.
- Keep seed data deterministic and non-destructive unless reset behaviour is explicitly requested and the target is verified.
- Distinguish static schema analysis from a real database integration test. Report what actually ran.
