# Evidence, Confidence, and Honest Status

Classify findings:
- **Confirmed:** reproduced or directly established by reliable current evidence.
- **Likely:** supported by evidence but not fully isolated.
- **Possible:** plausible hypothesis requiring further testing.
- **Unknown:** insufficient evidence to make a useful claim.

Separate facts, assumptions, and recommendations. Confidence is not a substitute for evidence. Never claim a route, database, deployment, or external integration was verified if it was not exercised.

Report tool execution accurately:
- command and working directory;
- relevant environment/runtime version (without secrets);
- exit code;
- observed output;
- whether output was complete or truncated;
- whether the result was mocked, local, sandbox, or production.

If a task is partially implemented, enumerate completed and incomplete acceptance criteria. If a test was not run, state why and what is needed to run it.
