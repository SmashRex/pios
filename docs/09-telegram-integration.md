# Telegram Integration

## Current implementation (VERIFIED IN CODE)

`src/telegram/bot.ts` constructs one Grammy `Bot`. Middleware:

1. Logs update/chat identifiers and returns without processing chats not equal to `TELEGRAM_OWNER_CHAT_ID`.
2. Tracks overlap for incoming messages in process memory.
3. Serializes updates by chat using `@grammyjs/runner`.
4. Calls `saveIncoming`; database unique conflicts make duplicate updates stop before handlers.
5. Routes supported slash commands before the generic intent classifier and accepts owner document uploads when explicitly enabled.

`src/telegram/store.ts` inserts incoming messages and outgoing replies in `telegram_messages`; DB unique constraints cover `update_id` and `(chat_id, message_id)`. Reply handling consults stored text and `telegram_message_entity_links`. The bot's only discovered entity link use is a sent brief message linked to its `briefs` row.

## Modes

- **Polling:** `TELEGRAM_MODE=polling` (default). After Fastify starts, `src/index.ts` initializes the bot and starts `run(bot)`.
- **Webhook:** `TELEGRAM_MODE=webhook` registers `POST /webhooks/telegram` and Grammy checks the configured secret token. This repository does **not** call Telegram `setWebhook`; the owner/operator must arrange URL registration outside this code. Polling is not started in webhook mode.

Do not run both modes for the same bot token concurrently. No public deployment URL or webhook endpoint has been configured or tested.

## Existing user commands and interactions

| Input | Behavior in code |
|---|---|
| `/start` | Sends online text and Telegram chat ID; does not create a `users` row. |
| `/brief` | Builds/reuses a 24-hour daily brief. |
| `/brief 1` … `/brief 168` | Builds/reuses an allowed time window (only 24-hour brief is reused). |
| `/watch add <name> | <keyword1, keyword2>` | Adds a literal keyword watch over stored story titles/summaries. |
| `/watch list` / `/watch remove <name>` | Lists/removes owner-managed watches. |
| Telegram TXT/PDF/DOCX upload | When `DOCUMENTS_ENABLED=true`, downloads within 10 MB and stores extracted text; original bytes are not retained. |
| `/docsearch <phrase>` | Searches stored extracted text locally; returns up to five results. |
| `/docdelete <uuid>` | Deletes one stored document and its searchable text. |
| Reply “link for 2” | Returns title and URL from the linked stored brief item. |
| Reply “explain 2” / numbered follow-up | Reads brief item; attempts page fetch then asks Gemini to explain. |
| Other slash command | Unsupported-command response; does not reach generic AI intent classification. |
| Other text | Gemini intent classification, then generic model answer or “not built” response for schedule/reminders, save and job search. |

Watchers use literal substring matching and are not semantic search or fact verification. Documents are disabled by default; extracted text is stored as ordinary DB text. Existing single-owner authorization and duplicate-update protection apply to new commands and upload handling. No source-management or document-export command exists.

## User-confirmed local testing

**USER CONFIRMED:** the owner created the bot through BotFather, configured credentials and tested the bot locally. No exact commands, expected results, test dates or logs were supplied. This statement confirms only that some local bot test occurred; individual commands, persistence, duplicate handling, webhook security and deployment remain **NOT RUNTIME VERIFIED** unless separately demonstrated.

`scripts/telegram-me.ts` calls Telegram `getMe`; `scripts/test-telegram-webhook-locally.ts` expects a running local server and writes/deletes database rows. Neither was run in the documentation task.

## Local procedure

Set a disposable bot token, owner chat ID, development database, Gemini key and `TELEGRAM_MODE=polling` in `.env`. Run migrations against the intended development DB, then `npm run dev`. Send `/start` from the configured owner chat. Stop the process to stop polling.

For webhook mode, use a controlled externally reachable endpoint, configure Telegram's webhook and secret through an operator-managed procedure, then verify the secret rejection and duplicate behavior using isolated infrastructure. Do not expose actual tokens/secrets in docs or logs.

## Limits

Authorization is a single numeric chat-ID comparison, not Telegram user identity plus chat membership policy. Messages are not tied to a user FK. No rate limit, message retention/cleanup command, durable overlap tracker, callback-query workflow or multi-user isolation is implemented. The scheduler and Telegram polling runner now stop on process shutdown signals.
