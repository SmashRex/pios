# Telegram Integration

## Current implementation (VERIFIED IN CODE)

`src/telegram/bot.ts` constructs one Grammy `Bot`:

1. Logs update/chat identifiers and rejects any chat not equal to `TELEGRAM_OWNER_CHAT_ID1`.
2. Serializes updates by chat via `@grammyjs/runner` (`sequentialize`) and tracks in-process overlap.
3. Calls `saveIncoming`; unique DB constraints (`update_id`, `(chat_id, message_id)`) suppress duplicate updates cleanly before handlers execute.
4. Routes explicit slash commands (`/start`, `/brief`, `/watch`, `/docsearch`, `/docdelete`, `/remind`) and opt-in document uploads BEFORE the natural-language orchestrator.
5. Delegates all other incoming text & replies to `handleTextMessage()` -> `handleConversationMessage()`.
6. Natural-language text is first interpreted into a Zod-valid Gemini structured interpretation. Original text is preserved; uncertain/ambiguous interpretations require clarification.

## Conversational context & delivery telemetry

- Outbound messages sent by the orchestrator save:
  - Entity links in `telegram_message_entity_links` (`briefs.id` for briefs/stored-news lists)
  - Message-specific item snapshots in `telegram_message_contexts` (`0010`) so direct replies to older lists/stories resolve the exact referenced item even after unrelated turns or process restarts
  - Per-chat state (`lastIntent`, `lastTopic`, `lastUserMessage`, `lastAssistantMessage`, `lastBriefId`, `lastStory*`, `stylePreferences`) in `conversation_context` (`0009`, `0011`)
- `handleTextMessage()` updates `playbook_executions.delivery_status` after `replyAndStore`: `"delivered"` when Telegram returns `message_id`, `"unknown"` if `message_id` is absent, or `"failed"` with error details if sending throws.

## Supported commands & natural-language interactions

| Input | Behavior in code |
|---|---|
| `/start` | Sends online status message and chat ID. |
| `/brief` / `/brief <hours>` | Builds/reuses stored-news brief in `OWNER_TIME_ZONE`. |
| `/watch add|list|remove` or natural language ("Monitor AI agents") | Lists and creates literal keyword watchers. Removal requires exact target resolution and `/confirm <token>`. |
| `/remind <text>`, list/done/cancel natural-language requests | Creates, lists, reschedules, and completes persistent reminders. Cancellation requires exact target resolution and explicit confirmation. |
| TXT/PDF/DOCX upload, `/docsearch <q>`, `/docdelete <uuid>` | When `DOCUMENTS_ENABLED=true`, parses and searches stored plaintext documents. Deletion requires exact UUID lookup and `/confirm <token>`. |
| Category/topic/time news ("AI and technology news", "What is happening in Nigeria AI space") | Searches stored feeds via word-boundary ranking (`stored-news-search.ts`) and formats clean Unicode with per-item category emoji and trust badge (`official source` / `reputable press`) — never unsolicited links. |
| "Explain 2", "link for 2", "original link", direct Telegram reply | Resolves numbered or active story accurately from `telegram_message_contexts` or `conversation_context`; links return canonical URLs directly without triggering story explanations. |
| Style directives ("Send emojis", "Be brief", "Explain more", "Use simple English", "Structure your answers", "No emojis") | Persists `conversation_context.style_preferences` and shapes formatting/prompts across turns. |
| Self-awareness ("What AI model are you using?", "Which feeds do you monitor?") | `GET_SYSTEM_INFO` inspects verified `GEMINI_MODELS`, task routing order, daily DB usage, playbooks, and `news_sources`. |
| Short elliptical follow-ups ("How", "Why?", "Which one?") & integration how-to ("How can I make you see my Twitter feed?") | Uses `repliedText` + recent user/assistant messages; answers integration questions constructively (RSS/Atom, `/watch`, doc uploads) and gracefully falls back if Gemini is unavailable. |
| Planned capabilities (scholarships, career/CV, NITDA policy version diffing) | Fail closed honestly via planned playbooks or descriptive `UNSUPPORTED_CAPABILITY` topic. |

## Modes

- **Polling (`TELEGRAM_MODE=polling`, default):** Active via Grammy runner after Fastify listens.
- **Webhook (`TELEGRAM_MODE=webhook`):** Registers `POST /webhooks/telegram` with `TELEGRAM_WEBHOOK_SECRET`; does not call Telegram `setWebhook`.
