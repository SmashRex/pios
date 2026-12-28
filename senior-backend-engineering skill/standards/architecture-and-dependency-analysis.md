# Architecture and Dependency Analysis

Before changing a component, establish the actual architecture from source code rather than inferring it from folder names.

## Repository reconnaissance
1. Inspect project instructions (`AGENTS.md` and equivalent), README files, manifests, lockfiles, runtime configuration, and build/test scripts.
2. Identify package manager, Node.js version, module format, framework, ORM/query builder, database, test runner, deployment model, and entry points.
3. Locate route registration, middleware, handlers/controllers, services, repositories/models, jobs, event subscribers, integrations, and error handlers.
4. Identify the authoritative source for each concern. Resolve duplicated or stale configuration before relying on it.
5. Search for existing implementations before creating a new abstraction or utility.

## Dependency impact map
For every shared or externally visible change, identify:
- Definition, export, importers, direct callers, indirect callers, and dynamic references.
- Route registration, middleware order, handler, service, repository, and response consumers.
- Database tables, columns, constraints, indexes, migrations, and data ownership.
- Events, queues, scheduled jobs, webhooks, background workers, and external integrations.
- Environment variables, feature flags, configuration files, deployment manifests, and scripts.
- Tests, fixtures, mocks, generated clients, documentation, and monitoring/alerts.

Text search is useful discovery, not proof of complete usage. Consider dependency injection, reflection, dynamic imports, generated code, plugin registration, event-driven consumers, and external clients.

## Change impact report
Classify affected components as direct, indirect, compatibility-sensitive, data-sensitive, or unverified. State which consumers were inspected and what could not be verified. Do not claim a complete impact analysis when dynamic or external consumers remain unknown.

## Architecture decisions
Prefer the architecture already in use. Explain alternatives only when a meaningful trade-off exists. Do not migrate Express to Fastify, change ORMs, introduce microservices, or replace a database without explicit scope and evidence that the change is justified.
