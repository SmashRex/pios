# Performance and Resilience Testing

- Define the workload, target environment, authorization, duration, concurrency, and success criteria before load testing.
- Do not load test a third-party or production system without explicit authorization and an agreed safe test window.
- Establish baseline latency, throughput, error rate, and resource observations before comparing changes.
- Include realistic request mixes, payload sizes, authentication, database access, and dependency behaviour.
- Inspect p50, p95, p99 latency, throughput, error rate, saturation, and resource use where tooling supports them.
- Test bounded timeout/retry behaviour and ensure retries do not amplify outages or duplicate side effects.
- Simulate dependency failures and recovery where safe.
- Report limitations of local hardware, mocks, network conditions, and test duration. A short smoke test is not a capacity benchmark.
