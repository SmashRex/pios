# RSS/Atom and Research Engine

## Existing collector (VERIFIED IN CODE)

The implemented module is a feed collector; it is not the planned research engine.

1. Sources are rows in `news_sources` with URL, trust tier, enabled flag, interval and check state. Source insertion in the repository is a manual script (`scripts/add-test-news-sources.ts`), not an application command.
2. `checkDueSources()` selects enabled rows, filters due sources and checks them sequentially with a one-second pause. It backs off after failures up to eight times the configured interval.
3. `checkSource()` uses the shared safe HTTP boundary with a 20-second overall timeout, 5-second connection timeout, at most three manually validated redirects, and stored `If-None-Match`/`If-Modified-Since` validators. Validators are removed if a redirect changes origin. A 304 updates source success state.
4. Feed bodies are limited to 8,000,000 bytes while streaming; XML/feed content types are checked and at most 50 entries are considered.
5. `parseFeed()` recognizes RSS, Atom and RDF, extracts links/title/summary/date, strips basic markup, and drops invalid/linkless or duplicate canonical URLs.
6. URL cleanup forces HTTPS, strips selected tracking parameters/fragments, sorts query keys and trims trailing slash. A SHA-256 title/summary fingerprint detects edits.
7. New/changed/unchanged items are persisted. First successful check tags newly discovered items `found_at_setup`; source stores validators, timestamps, failures and last error.
8. Collection can be run manually with `scripts/run-news-check-now.ts` or by the persistent `collect_news` job. The job runs on a short recurring interval and the collector's per-source interval/backoff decides which feeds are actually due.

The running local app's scheduler exercised `checkDueSources()` against its configured source rows during verification: it checked 8 due feeds and reported 1 failure; later passes found 0 feeds due. This confirms that the scheduled collector ran, not that every source is healthy or its stories are fresh. The parser/cleanup regression also passed, and `/health/db` returned HTTP 200 against the owner-confirmed development/test target.

## Brief path

`findStoriesForBrief()` selects enabled source items with a publication date in the chosen window, orders by trust tier/date and excludes items already linked to any brief. Gemini gets source/trust/date/title and short summary, chooses up to seven distinct story IDs, category and one-line summary; Zod validates the shape. `saveBrief()` saves brief/items in a transaction with copied story fields. `/brief` sends and links the Telegram message. Briefs are reused for up to six hours for the default daily window. “link for n” returns stored URL; explanation attempts a page fetch and uses saved source content otherwise.

Trust tiers are labels, not fact verification. Selection doesn't preserve claim-level evidence, perform independent corroboration or deduplicate semantically. The brief's sentence is model-authored from feed title/summary. Feed freshness/accuracy and current DB source configuration are **NOT RUNTIME VERIFIED**.

Topic watches are owner-managed literal keywords. The scheduled `collect_news` handler evaluates them after due-feed checks, using stored titles and summaries only; it does not inspect full article content. It scans the newest 500 items first seen during the preceding hour, so this is a rolling lookback rather than a complete historical backfill. A match is a relevance candidate, not semantic retrieval, claim verification or a guarantee that every topic mention is found. See the [scheduler topic-watch lifecycle](13-scheduler-and-automation.md#topic-watch-lifecycle).

## Feed and article HTTP security boundary

The former implementation followed redirects automatically and validated the article URL only after fetching; feed collection did the same. Both paths now use `src/news/safe-http-fetch.ts` at the request boundary. It accepts only credential-free HTTP(S) URLs on standard ports, rejects local/special-use names and non-public IP ranges, resolves all hostname addresses, and rejects a hostname if any answer is prohibited. A per-request Undici agent pins the connection lookup to the validated address while retaining the URL hostname for TLS verification/SNI and HTTP Host behavior. TLS verification is not disabled.

Redirects are manual, limited to three, loop-checked, resolved relative to the previous URL, and fully revalidated before the next connection. Conditional validators and other sensitive headers are removed on cross-origin redirects. The shared boundary enforces connection, header/body and overall timeouts; accepted content types; an Undici response-size ceiling; and a second streamed-byte limit before decoding. Feed responses allow XML types (and missing/plain-text types for legacy feeds, with the XML parser still validating content); article responses require HTML/XHTML. Errors are generic and do not include URLs or resolver details.

`scripts/test-safe-http-fetch.ts` exercises both callers with mocked DNS and HTTP responses; all 17 grouped checks passed locally on 2026-12-26. No real feed, public website, internal endpoint, database or deployed network was contacted. The OS-backed `dns.lookup` resolver is used in production, but its results are pinned per request so a later DNS answer cannot change the socket destination. Standard-port enforcement may exclude otherwise legitimate feeds on custom ports; network egress controls remain advisable defense in depth.

The network boundary is locally tested but is not a penetration test or production certification. The local scheduled collector ran against configured feeds as noted above; the Telegram article-reply path was not separately tested against a live article page.

## Future research architecture (PLANNED)

- Source registry with owners, terms, trust rationale, fetch limits and validation status.
- Ingestion jobs with URL/DNS/redirect safety, ETag/Last-Modified, size/type/time budgets and per-source circuit breakers.
- Immutable retrieved evidence records with canonical URL, publication/retrieval times, content hash, excerpt offsets and source version.
- Deterministic canonical dedup plus semantic similarity as a review aid, never silent deletion of distinct reports.
- Separate classification, relevance and claim extraction from model-authored summaries.
- Claim-level citations and corroboration/conflict handling; trust tier must not be presented as truth.
- User-managed topics/watchers, scheduled collection and report delivery via the persistent job layer.
- Searchable research items and evidence-backed synthesis with correction/retraction handling.

See [scheduler](13-scheduler-and-automation.md), [research library](18-research-and-knowledge-management.md), and [security](20-security-and-privacy.md).
