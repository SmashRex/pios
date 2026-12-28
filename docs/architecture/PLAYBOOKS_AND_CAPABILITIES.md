# PIOS Playbooks, Capabilities, Tools, and Orchestration

## Purpose

This document defines the architectural meaning of PIOS playbooks based on the current source implementation. It does not describe a proposed framework that has not been implemented.

## What a PIOS playbook is

A PIOS playbook is a versioned Markdown workflow package registered in `src/intelligence/playbooks/registry.ts`. It describes a specialized category of work and references approved capabilities, toolbox assets, quality checks, dependencies, safety constraints, and a stable identifier.

The executor loads and validates the Markdown definition, checks the registry status, starts a durable execution record where persistence is available, invokes the central orchestrator's approved capability branches, runs quality checks, and records delivery status.

## What a PIOS playbook is not

A playbook is not:

- a mandatory wrapper around every Telegram message;
- a replacement for the orchestrator;
- a tool or database API;
- an instruction that the AI model may execute directly;
- a permission to bypass Telegram owner authorization or database safety guards;
- a mechanism that activates planned workflows simply because documentation exists.

## Component comparison

| Component | Responsibility |
|---|---|
| AI language-understanding layer | Reads the owner's natural language, preserves original text, produces a validated interpretation, and reports uncertainty. |
| Orchestrator | Receives validated interpretation, loads context, resolves a capability/workflow, coordinates execution, applies quality gates, and generates the response. |
| Capability | A specific PIOS function such as stored-news search, story retrieval, reminder creation, or document search. |
| Tool | An implementation mechanism used by a capability, such as PostgreSQL, Telegram, Gemini, RSS fetching, or document parsing. |
| Playbook | A reusable specialized instruction/workflow package with activation conditions, dependencies, quality checks, safety requirements, and versioning. |
| General conversation | A direct response path for greetings, casual questions, humour, clarification, and other interaction that does not require a specialized workflow. |

## Claude Skills comparison

The concept is broadly similar to a Claude Skill: a reusable, versioned package of instructions for a specialized task. PIOS playbooks are more strictly governed than a passive prompt: their activation is checked against a typed intent and registry, planned playbooks cannot execute, tools are allowlisted through the toolbox manifest, and execution and quality evidence are recorded.

Claude-style Skills are primarily instruction packages. PIOS playbooks are registered workflow metadata plus Markdown instructions; actual mutations remain in typed backend capability code and cannot be performed by the AI interpretation model.

## Why ordinary conversation does not invoke a playbook

Greetings, jokes, thank-you messages, casual questions, and conversational clarification are handled directly through the existing response architecture. A greeting such as "Good morning" does not need news, reminder, document, or research instructions.

The registry still contains `general-conversation`, but ordinary conversation bypasses execution-record startup and specialized capability branches. The playbook remains available for conversational routing metadata and future specialized conversational procedures.

## Existing inventory

### Active

| ID | Purpose |
|---|---|
| `general-conversation` | Ordinary conversation and conversational context. |
| `news-intelligence` | Stored news, briefs, story links, and story explanation. |
| `topic-monitoring` | Topic-watch creation, listing, and removal. |
| `document-intelligence` | Document search, extraction, and guarded deletion. |
| `research-methodology` | Evidence-led research synthesis. |
| `reminder-management` | Reminder create/list/update/complete/cancel/scheduler delivery. |

### Planned

| ID | Purpose |
|---|---|
| `career-intelligence` | Career/job discovery and profile-aware evaluation. |
| `scholarship-intelligence` | Scholarship/fellowship discovery. |
| `nigeria-intelligence` | Nigerian policy and technology intelligence. |
| `ai-intelligence` | AI/model/agent developments. |
| `quantum-intelligence` | Quantum and quantum-machine-learning research. |
| `research-library` | Paper library organization and bibliographic search. |

Planned playbooks do not execute until implementation and registry activation explicitly change status.

## Activation lifecycle

```text
Telegram update
  -> owner authorization
  -> inbound persistence
  -> bounded context retrieval
  -> AI language interpretation
  -> Zod/schema validation
  -> deterministic fallback or backend validation
  -> orchestrator intent and capability resolution
  -> general conversation direct response OR registered active playbook
  -> capability/tool execution
  -> quality checks
  -> response generation
  -> Telegram send
  -> outgoing persistence and delivery status
```

## Routing examples

- "Good morning" -> direct general conversation.
- "That is funny 😂" -> direct general conversation.
- "Show me today's AI news" -> news capability/news intelligence playbook.
- "Explain the first story" -> context resolution plus news story capability.
- "Create a reminder tomorrow" -> reminder capability/reminder playbook.
- "Find scholarships in Canada" -> honest planned capability response until the scholarship playbook is implemented.
- "Delete the old report" -> document deletion with clarification and confirmation safeguards.

## Versioning and quality checks

Registered playbooks have stable IDs and semantic versions. Execution records retain playbook ID/version, intent, capabilities invoked, quality checks, status, and delivery status. Quality checks are evidence-based and may prevent a successful claim when the evidence is absent.

## Security boundaries

AI interpretation is untrusted input. It cannot execute SQL, shell commands, Telegram actions, or database mutations. The owner gate remains first. The orchestrator enforces registry status and capability restrictions, reminder/document mutations remain guarded, external content is not executable instructions, and SSRF protections remain outside the playbook layer.

## Current gaps

- Live AI interpretation coverage is implemented but not live Gemini acceptance verified.
- Some planned playbooks remain intentionally planned.
- Migration `0015` was applied live to the intended configured Neon database and still must be reflected by the repository migration mechanism/history in a future controlled migration pass.
- Live Pidgin AI-news routing was found to map to the planned AI Intelligence playbook and was corrected by backend remapping to active News Intelligence.
- Clarification responses now clear stale playbook/topic/execution pointers.
