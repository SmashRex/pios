# Database and Integration Testing

- Use an isolated test database or explicitly provisioned test schema. Verify the target before any write or reset.
- Never infer that a URL named `test` is safe without checking the host, database name, environment, and project configuration. Do not print credentials.
- Test migrations against representative schema/data and verify rollback or recovery where practical.
- Exercise constraints, duplicate handling, transaction rollback, concurrent updates, stale writes, and partial failure.
- Test provider adapters with deterministic contract fixtures, then perform authorized sandbox integration tests when available.
- Test webhook signature validation, duplicate delivery, event ordering, replay, and idempotent side effects.
- Distinguish mocked tests, local integration tests, sandbox tests, and production observations in reports.
- Clean up only data created by the test. Never truncate or reset an uncertain database.
