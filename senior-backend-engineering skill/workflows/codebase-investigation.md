# Codebase Investigation Workflow

1. Read applicable agent instructions, README, changelog, package manifests, lockfiles, and project configuration.
2. Inspect Git status before touching files. Preserve pre-existing user changes and untracked files.
3. Identify runtime, package manager, scripts, framework, database, ORM, test runner, and deployment target.
4. Inspect the relevant directory structure and real application entry points.
5. Locate route registration, middleware, handlers, services, repositories, models, background jobs, events, and integrations.
6. Search for relevant symbols and inspect their definitions, imports, callers, and consumers.
7. Trace success and failure paths, including data transformations and error propagation.
8. Inspect environment variable names and configuration loading. Never expose secret values.
9. Inspect tests and run a relevant baseline when practical. Record pre-existing failures.
10. Produce an impact map and list unknowns before implementation.

Do not edit during reconnaissance unless the user explicitly requests an exploratory patch. Do not assume that documentation, comments, or a previous AI summary reflects the current implementation.
