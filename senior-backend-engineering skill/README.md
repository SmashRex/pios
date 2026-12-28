# Senior Backend Engineering Skill (Node.js Edition)

A repository-aware engineering skill for AI coding agents working on Node.js backend systems. It combines the original backend engineering references with Node-native utilities and additional standards for requirements, compatibility, security, testing, phase/batch management, and evidence-based reporting.

## Install

Copy the entire `senior-backend-engineering` directory into a skill-discovery location supported by your coding agent. Common conventions include project-level `.agents/skills/` or `.claude/skills/`, but the correct path depends on the agent. Do not assume a path: check the agent's current skill-discovery documentation and project instructions.

Keep the directory name `senior-backend-engineering`. The agent should read `SKILL.md` as the entry point. If the agent does not automatically discover skills, explicitly instruct it to load this skill for backend work and verify that it has read the file.

## Requirements

- Node.js 20 or newer is recommended for the included utilities.
- The utilities use Node.js built-ins and do not require Python.
- No `npm install` is required for the included scripts.
- The target project may have its own runtime and dependency requirements. Follow those rather than upgrading them to match this skill.

## Structure

- `SKILL.md`: activation, scope, mandatory operating protocol, and reference map.
- `references/`: preserved backend design, API, security, database, composition, and engineering-discipline material.
- `standards/`: code quality, architecture, compatibility, security, database, and API standards.
- `workflows/`: task intake, investigation, implementation, root-cause analysis, phase/batch management, stop conditions, and handoffs.
- `testing/`: adversarial, independent, database/integration, performance, and resilience testing guidance.
- `reporting/`: evidence and final report requirements.
- `templates/`: reusable requirement, investigation, regression, batch completion, and handoff templates.
- `scripts/`: Node.js utilities.
- `profiles/`: Node.js backend profile.

## Utilities and limitations

Run utilities from this directory and inspect their help/usage before use:

```bash
node scripts/api-load-tester.js --help
node scripts/api-scaffolder.js --help
node scripts/database-migration-tool.js --help
node scripts/backend-decision-engine.js --help
```

- `api-load-tester.js` sends real HTTP requests. Use only against systems you own or are explicitly authorized to test. A smoke test is not a capacity benchmark.
- `api-scaffolder.js` accepts OpenAPI JSON and generates minimal review-required route stubs for supported Node frameworks. It does not create production business logic.
- `database-migration-tool.js` performs conservative static analysis of supported SQL patterns. It does not connect to a database, apply migrations, or guarantee migration safety.
- `backend-decision-engine.js` provides transparent advisory guidance, not an architecture approval or substitute for engineering judgement.

Do not treat a script's successful execution as proof that an application is correct. Validate generated output, inspect diffs, run project tests, and report the actual evidence.

## Engineering posture

The skill cannot guarantee zero bugs. It is designed to reduce avoidable errors, preserve completed functionality, make failures reproducible, and prevent unsupported completion claims. Apply process according to risk: avoid both careless shortcuts and unnecessary ceremony.
