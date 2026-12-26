# RSS/Atom and Research Engine

## Existing collector & stored-news search (VERIFIED IN CODE)

PIOS uses RSS/Atom/RDF ingestion plus deterministic word-boundary stored-news search (no external live web search or semantic claim verification yet):

1. Sources live in `news_sources` (`trust_tier` 1 official, 2 reputable press, 3 community). `scripts/add-test-news-sources.ts` seeds sources idempotently (`onConflictDoNothing`), including live-verified Nigerian feeds **FMCIDE Nigeria** (`https://fmcide.gov.ng/feed/`, Tier 1) and **TechCabal** (`https://techcabal.com/feed/`, Tier 2). Note: `NITDA` (`https://nitda.gov.ng/feed/`) fails upstream because NITDA migrated to a Next.js HTML frontend (`/media/news`) without an RSS/Atom XML endpoint (`unexpected response content type`).
2. `checkDueSources()` checks enabled due feeds sequentially through `src/news/safe-http-fetch.ts` (SSRF-safe URL validation, public-IP/DNS pinning, 3-redirect limit, 20s timeout, 8 MB limit, XML content-type validation, conditional `ETag`/`If-Modified-Since`, exponential backoff).
3. `parseFeed()` normalizes RSS/Atom/RDF XML, `feed-item-cleanup.ts` decodes non-markup HTML entities cleanly while keeping `<`/`>` escaped, normalizes canonical URLs, and computes SHA-256 edit fingerprints.
4. `stored-news-search.ts` queries enabled stored feeds cleanly:
   - Strips search stopwords (`"and"`, `"or"`, `"in"`, `"about"`, `"news"`, etc.) via `SEARCH_STOPWORDS` so unrelated articles never match noise tokens.
   - Applies Postgres word-boundary regex (`~* \m...\M`) for short tokens (`<= 3` chars like `ai`, `mcp`, `cve`, `ncc`) and strict whole-word JS regex (`<= 6` chars, e.g. `ai` never matches `said`, `cloud` never matches astronomy `gas clouds`).
   - Enforces regional Nigeria anchoring (`requiresNigeriaAnchor`) when `category === "Nigeria"` or Nigeria terms are requested so global/NASA stories never pollute Nigerian AI queries.
   - Infers each story's individual category (`inferStoryCategory`) so mixed feeds never stamp `🤖` (`AI`) onto a `NASA` (`Science`) story.
   - Formats attribution with trust-tier badges (` · official source`, ` · reputable press`) without unsolicited URLs unless requested.
5. Scheduled `collect_news` checks due feeds and runs `queueTopicWatcherMatches()` over items whose `first_seen_at` falls in the preceding 60 minutes (up to 500 items), matching normalized literal keywords in `topic_watchers` against `title + summary`.

## SSRF / HTTP security boundary

All feed fetches and article-page reads pass through `src/news/safe-http-fetch.ts` (covered by 17 deterministic offline checks in `scripts/test-safe-http-fetch.ts`). Neither SSRF checks nor TLS verification are relaxed for failing feeds such as NITDA.

## Remaining research engine gaps (PLANNED)

- Semantic/embedding deduplication across sources reporting the same event.
- Immutable retrieved passage/claim evidence spans and corroboration checks.
- Source retirement/health automation and archive/HTML fallback extractors for non-RSS official agencies.
