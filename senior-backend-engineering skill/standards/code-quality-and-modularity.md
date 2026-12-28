# Code Quality, Modularity, and Comments

## Design rules
- Give each module and function a clear, cohesive responsibility. Prefer high cohesion and low coupling.
- Reuse existing abstractions when they fit. Do not create duplicate services, validators, helpers, or clients without checking first.
- Avoid premature abstraction, god objects, circular dependencies, hidden side effects, and unnecessary framework layers.
- Preserve established naming, exports, function signatures, error contracts, and project conventions unless a justified change is approved.
- Keep business logic separate from transport, persistence, and configuration concerns where the existing architecture supports that separation.
- Use TypeScript types at boundaries and internally. Avoid `any`, unsafe assertions, and unvalidated casts when safer alternatives are practical.
- Make asynchronous behaviour explicit. Await work that must complete, handle rejections, and do not create accidental fire-and-forget operations.

## File-size guidance
- Aim for fewer than 100 lines per source file when practical.
- 100–200 lines is acceptable when the file remains cohesive.
- At 200–400 lines, actively assess whether cohesive responsibilities can be extracted.
- Treat 400 lines as a soft upper ceiling, not an absolute law. Exceed it only when splitting would harm cohesion, readability, or discoverability; explain why in the report.
- Count meaningful source lines consistently. Do not split a file into tiny fragments merely to satisfy a metric.

## Comments and documentation
- Add comments for non-obvious reasoning, business rules, security assumptions, edge cases, concurrency behaviour, and deliberate trade-offs.
- Do not narrate obvious syntax or duplicate what the code already says.
- Add JSDoc to public/reusable functions and complex interfaces where it clarifies parameters, return values, thrown errors, or side effects.
- Keep comments accurate when implementation changes. Remove stale or misleading comments.
- Comments are not a substitute for tests, types, or clear naming.

## Change discipline
- Make the smallest coherent change that fully satisfies the acceptance criteria.
- Do not perform unrelated cleanup or broad refactors during a narrowly scoped task.
- If a refactor is necessary, explain the dependency or correctness reason and include regression coverage.
