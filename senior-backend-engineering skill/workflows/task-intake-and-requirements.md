# Task Intake and Requirement Interpretation

## Before implementation
Convert the user's request into a requirement ledger with:
- Actor, action, target, preconditions, conditions, exclusions, exceptions, output, and compatibility constraints.
- Mandatory requirements, preferences, optional suggestions, and prohibited behaviour separated clearly.
- Acceptance criteria that can be observed and tested.
- Dependencies and decisions that block safe implementation.

## Negation and logical scope
Pay special attention to `not`, `don't`, `must not`, `never`, `except`, `unless`, `only`, `without`, `neither`, `either`, `all`, and `any`. Determine which clause each word modifies. Do not infer business logic from keywords alone.

For compound rules:
1. Translate the requirement into a plain-language predicate.
2. Write explicit boolean grouping, including parentheses where needed.
3. Build a truth table for relevant combinations.
4. Include missing, null, empty, invalid, and unknown states where the data model permits them.
5. Verify precedence where an exclusion overrides a positive condition.

Example only: “verified users may access, except suspended accounts” could mean `isVerified && !isSuspended`. Derive the actual rule from the request and existing business context, never copy this example blindly.

## Ambiguity
Resolve references using current task context and repository evidence. Ask one focused question if an unresolved ambiguity changes security, data integrity, user-visible behaviour, or scope. Otherwise document a conservative assumption and make it visible in the report.

Do not silently drop a requirement. If a requirement is blocked or infeasible, report it explicitly with the reason and a proposed next step.
