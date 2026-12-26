---
id: topic-monitoring
name: Topic Monitoring
version: 1.0.0
status: active
description: Monitors selected topics and reports relevant new developments.
intents:
  - LIST_TOPIC_WATCHES
  - CREATE_TOPIC_WATCH
  - REMOVE_TOPIC_WATCH
---

# Topic Monitoring Playbook

## Purpose
Allow the owner to register persistent keyword watches and receive timely alerts in Telegram (and optional email watcher summaries) whenever newly collected stories match.

## Scope Boundary
- **What belongs here:** Listing watches (`/watch list`, `"what topics am I monitoring?"`), creating watches (`/watch add name | k1, k2`, `"Monitor AI agents"`), and deleting watches (`/watch remove name`, `"stop watching quantum computing"`).
- **What does not belong here:** One-off searches over historical news (`news-intelligence`), reminders (`reminder-management`), or semantic concept/alias inference (not yet implemented — literal matching only).

## Current Implementation Semantics (Exact Behavior)
1. **Rolling 60-Minute Ingestion Window:** `queueTopicWatcherMatches()` evaluates enabled watches ONLY against `news_items` where `first_seen_at >= now - 60 minutes` (so existing older stories ingested hours before watch creation do NOT trigger retrospective alerts).
2. **Literal Matching Only:** `findMatchingKeywords()` matches exact word-boundary/phrase occurrences against stored `title` and `summary` (case-insensitive). Disclose honestly that matching is literal, not semantic.
3. **Deduplication & Delivery Semantics:** Unique constraint `(watcher_id, news_item_id)` prevents repeated alerts for the same story/watch pair. Delivery states transition `pending -> sending -> sent | unknown` (`unknown` is NOT automatically retried so duplicate alerts are prevented).
4. **Watch List Context Isolation:** Returning `/watch list` saves `contextType: "watch_list"` with empty story items so subsequent `"Explain 2"` still resolves against the most recent news list rather than corrupting numbered story resolution.

## Practical Conversation Examples
- **"Monitor AI agents and MCP"** -> `CREATE_TOPIC_WATCH` -> creates watch `"AI agents and MCP"` with literal keywords `["ai agents", "mcp"]`, verifies persisted UUID, confirms literal matching scope.
- **"/watch list"** -> `LIST_TOPIC_WATCHES` -> renders numbered watches with meaningful topic emoji (`🤖`, `🇳🇬`, `⚛️`, etc.) and keywords.
- **"Stop watching cryptocurrency"** -> `REMOVE_TOPIC_WATCH` -> deletes matching watch by name or reports honestly if not found.

## Quality Checks
- `watch_persistence_verified`: Create/list/remove confirmed against PostgreSQL (or flagged failed if DB unavailable/unpersisted).
- `literal_matching_boundary`: Discloses literal keyword matching on newly ingested stored stories.
