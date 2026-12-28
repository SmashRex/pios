# API and Integration Engineering

- Preserve existing API contracts unless a breaking change is explicitly authorized and coordinated with consumers.
- Use HTTP methods, status codes, headers, pagination, and error structures consistently with the project contract.
- Validate request parameters, bodies, headers, and external provider responses.
- Trace the full request lifecycle: route registration → middleware → authentication/authorization → validation → handler/controller → service → repository/provider → response/error handler.
- Check route ordering, parameter collisions, version prefixes, mounted routers, and middleware scope.
- Use explicit timeouts and bounded retries. Apply exponential backoff with jitter where appropriate and avoid retrying non-idempotent operations without an idempotency strategy.
- Make payment, webhook, and other side-effecting operations idempotent where duplicate delivery is possible.
- Verify webhook signatures and provider-specific event semantics. Persist event identifiers or idempotency keys when needed.
- Handle provider outages, rate limits, malformed responses, partial success, and network interruption.
- Test pagination boundaries and stable ordering. Avoid duplicate or missing records between pages when data changes.
- Consider concurrency and race conditions around resource updates and state transitions.
- Use API versioning or compatible additive evolution where public consumers may exist.
