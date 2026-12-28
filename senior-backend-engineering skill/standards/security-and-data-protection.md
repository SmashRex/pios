# Security and Data Protection

Apply security controls proportionately to the threat model and sensitivity of the system.

- Validate and normalize untrusted inputs at system boundaries. Use parameterized database operations and safe output encoding.
- Separate authentication from authorization. Enforce authorization at resource and object level, not only at route or role level.
- Check ownership and tenant boundaries on every resource operation. Test identifier substitution and cross-user access.
- Store secrets outside source control. Never print `.env` contents, credentials, access tokens, cookies, private keys, or sensitive personal/production data.
- Inspect environment variable names and configuration loading. Values may be inspected only when authorized and necessary; redact them in all output.
- Use least privilege for users, services, database accounts, and integrations.
- Apply rate limits and abuse controls to sensitive or resource-intensive operations.
- Verify webhook signatures, timestamps/replay protections where supported, payload schemas, and idempotency.
- Protect against injection in SQL, NoSQL, shell, template, and query contexts.
- Avoid leaking stack traces, internal identifiers, secrets, or sensitive records to public responses.
- Review dependency advisories and update compatibility before changing dependency versions.
- Test expired/revoked credentials, refresh flows, logout, privilege changes, and authorization failures.
- Treat logs and reports as sensitive outputs. Redact secrets while preserving diagnostic structure.
- Do not run intrusive security scans or load tests against systems without authorization.

When a security issue is found, describe impact and evidence without publishing exploit instructions that would facilitate abuse against third parties. Recommend safe remediation and verification.
