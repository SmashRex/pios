---
id: news-intelligence
name: News Intelligence
version: 1.0.0
status: active
description: Discovers, organises, analyses and communicates relevant news and developments.
intents:
  - GET_GENERAL_NEWS_BRIEF
  - GET_CATEGORY_NEWS
  - GET_TOPIC_NEWS
  - GET_NEWS_FOR_TIME_WINDOW
  - GET_STORY_LINK
  - EXPLAIN_STORY
  - CONTINUE_STORY_DISCUSSION
---

# News Intelligence Playbook

## Purpose
Provide accurate, evidence-aware intelligence about current developments relevant to the owner—explaining what happened, why it matters, what evidence supports reporting, and what to watch next—without noisy clutter or fabricated facts.

## Scope Boundary
- **What belongs here:** Daily/scheduled briefs (`/brief`), category or topic searches over stored news (`AI`, `Tech`, `Security`, `Quantum`, `Nigeria`, `Africa`, `World`, `Science`, `Opportunities`), time-windowed queries (`today`, `last 3 days`, `this week`), story explanations (`explain 3`, `tell me more about number 2`), link retrieval (`link for 2`, `all links`), and continuation follow-ups on active stories.
- **What does not belong here:** Creating/listing/removing continuous topic watches (`topic-monitoring`), reminders (`reminder-management`), uploaded personal documents (`document-intelligence`), unbuilt live general web search when no search API key is configured, and unimplemented policy-version tracking (`nigeria-intelligence`, planned).

## Active Sources & Evidence Channels
1. **Channel A — Stored Feeds (`searchStoredNews`, `getBrief`):** Uses enabled RSS/Atom sources in `news_sources` (including `OpenAI news`, `Google DeepMind blog`, `Node.js blog`, `TypeScript blog`, `NASA`, `WHO news`, `BBC News Africa`, `FMCIDE Nigeria`, `TechCabal`, and `NITDA`).
   - *Note on Nigeria feeds:* `FMCIDE Nigeria` (`https://fmcide.gov.ng/feed/`) and `TechCabal` (`https://techcabal.com/feed/`) are active RSS feeds. `NITDA` (`https://nitda.gov.ng/feed/`) currently redirects to an HTML page (`/media/news`) and fails RSS XML parsing until remediated.
2. **Channel C — Deep Story Investigation (`readStoryPage` via SSRF-safe HTTP fetch):** Only fetches a story's saved URL when explaining an individual item (`EXPLAIN_STORY` / `CONTINUE_STORY_DISCUSSION`).

## Presentation & UX Rules (Telegram vs Email)
- **Telegram briefs & topic lists (NO unsolicited links):** Present numbered stories (`1..N`) grouped/labelled cleanly by category (`🤖 AI`, `🇳🇬 Nigeria`, `💻 Tech`, etc.), concise headline + one-line summary + publisher/date cue. **Do NOT include raw URLs inside Telegram briefs or stored-news search lists**—invite the owner to reply with `"explain 2"` or `"link for 2"`.
- **Telegram link requests (`GET_STORY_LINK`):** Return the exact verified HTTP(S) URL cleanly when the owner asks (`"link for 2"`, `"original link"`, `"all links"`), updating `link_response` message context while preserving story identity.
- **Email briefs (`daily_brief`, `weekly_digest`):** Include verified source URLs in both HTML and plain-text email templates.

## Evidence & Provenance Rules
- Never fabricate headlines, dates, URLs, or quotes.
- When `readStoryPage` cannot retrieve full article text (paywall, timeout, WAF), explicitly disclose: *"Based on the stored feed title and summary only; full article page could not be retrieved."*
- Never claim stored-feed summaries were independently corroborated across multiple primary sources unless explicitly verified.
- When a stored-news search matches zero items for the requested window, state clearly that no stored items matched and suggest checking configured sources or widening the time window—never backfill unrelated global stories into regional (`Nigeria`) queries.

## Practical Conversation Examples
- **"What's happening in the AI space today?"** -> `GET_CATEGORY_NEWS` (`category: AI`, `24h`) -> returns numbered AI stories from stored feeds without raw URLs; saves `stored_news_search` context.
- **"Give me Nigeria tech news"** -> `GET_CATEGORY_NEWS` (`category: Nigeria`) -> enforces Nigeria relevance anchor (`FMCIDE`, `TechCabal`, `NITDA`, Nigeria entities) so non-Nigerian stories never leak in.
- **"Explain 2"** (or reply to brief) -> `EXPLAIN_STORY` -> resolves item #2 from `telegram_message_contexts` or `lastBriefId`, attempts SSRF-safe `readStoryPage`, returns structured explanation + evidence disclosure.
- **"Give me the original link"** (right after `"Explain 2"`) -> `GET_STORY_LINK` -> resolves active story #2 and returns its exact verified URL immediately (not an unrequested re-explanation of another item).
- **"What happened in the news last week?"** -> `GET_NEWS_FOR_TIME_WINDOW` (`hours: 168`) -> queries `[now - 168h, now]` cleanly.

## Quality Checks
- `brief_persisted`: Brief or search list brief ID recorded when stories are offered.
- `source_urls_valid`: Every referenced story carries a valid `http(s)://` URL.
- `evidence_basis_disclosed`: Stored-only vs `readStoryPage` extraction status explicitly surfaced.
- `story_exists`: Link/explain targets resolve deterministically without silent cross-context drift.
