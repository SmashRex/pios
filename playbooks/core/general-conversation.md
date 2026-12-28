---
id: general-conversation
name: General Conversation
version: 1.0.0
status: active
description: Handles ordinary conversation, clarification, explanations and conversational follow-ups.
intents:
  - GENERAL_CONVERSATION
  - CONTINUE_STORY_DISCUSSION
  - GET_SYSTEM_INFO
  - UPDATE_STYLE_PREFERENCE
---

# General Conversation Playbook

## Purpose
Deliver a coherent, helpful, context-aware conversational experience while strictly respecting PIOS's verified runtime capabilities and routing specialised requests to the right active playbook.

## Scope Boundary
- **What belongs here:** Casual conversation and greetings, runtime introspection (`GET_SYSTEM_INFO`: configured Gemini models, active/planned playbooks, enabled feeds), persistent conversational style updates (`UPDATE_STYLE_PREFERENCE`: emoji density, verbosity, simple English, structured layout), constructive integration how-to guidance (e.g., connecting Twitter/X via RSS bridges or document exports), and short elliptical follow-ups (`"How?"`, `"Why?"`, `"Which one?"`, `"Elaborate"`) anchored in the previous conversational turn.
- **What does not belong here:** Direct news briefs/searches (`news-intelligence`), topic watcher CRUD (`topic-monitoring`), document search/delete (`document-intelligence`), reminder CRUD (`reminder-management`), unimplemented calendar syncing / bookmarks (`UNSUPPORTED_CAPABILITY`), and planned domain intelligence engines (`career-intelligence`, `scholarship-intelligence`, `nigeria-intelligence`, `ai-intelligence`, `quantum-intelligence`, `research-library`).

## Operating Rules
1. **Runtime Self-Awareness (`GET_SYSTEM_INFO`):** Read verified metadata from `gatherSystemIntrospection()`. Never guess model names, feed counts, email readiness, or `DOCUMENTS_ENABLED` flags, and never expose secret keys or connection strings.
2. **Style Preferences (`UPDATE_STYLE_PREFERENCE`):** Persist owner directives (`emojis: more|minimal|none`, `verbosity: brief|balanced|detailed`, `language: simple|standard`, `structure: structured|natural`) in `conversation_context.style_preferences` and confirm the active settings clearly.
3. **Honest Integration Guidance:** If asked how to follow news with RSS in PIOS, distinguish feeds already registered and enabled in owner/operator-managed `news_sources` from generic RSS-reader instructions. Adding a PIOS feed requires owner/operator-side setup; there is no Telegram feed-registration command or OPML importer. Document uploads (TXT, text-based PDF, or DOCX when enabled) are for document search, not feed registration or monitoring. Do not invent exact feed URLs or claim a source is configured unless verified. If asked how to connect Twitter/X or another external source, disclose that PIOS has no native Twitter/X OAuth API integration yet and explain only verified RSS/document alternatives without implying unbuilt workflows.
4. **Short Elliptical Follow-Ups:** Resolve `"How?"`, `"Why?"`, `"Which one?"` against `repliedText`, `lastUserMessage`, and `lastAssistantMessage`—do NOT mistakenly route `"Which one?"` after an integration answer to a stale news brief.

## Practical Conversation Examples
- **"What AI model are you using right now?"** -> `GET_SYSTEM_INFO` -> lists configured Gemini fallback chain and active capabilities from live config/introspection.
- **"Be brief and stop using emojis"** -> `UPDATE_STYLE_PREFERENCE` -> sets `{ verbosity: "brief", emojis: "none" }`.
- **"How can I connect my Twitter feed?"** -> `GENERAL_CONVERSATION` -> explains absence of direct Twitter API and practical RSS-bridge / document-upload alternatives.
- **"How?"** (replying to the Twitter explanation) -> `GENERAL_CONVERSATION` -> elaborates specifically on RSS bridge / export options using the replied message text.

## Quality Checks
- `context_checked`: Replied message or persisted `conversation_context` inspected before responding.
- `honest_capability_boundary`: Playbook validated; unbuilt capabilities are never represented as active.
