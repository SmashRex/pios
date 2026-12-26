# Nigeria and Technology Intelligence

## Existing state

- **Nigerian AI, tech & ecosystem news (`ACTIVE` via `news-intelligence`):** Natural-language queries such as *"What is happening in Nigeria AI space"* route deterministically to `GET_CATEGORY_NEWS` (`news-intelligence:active`), querying stored feeds with regional Nigeria anchoring (`stored-news-search.ts`) and returning matching stories plus an explicit sparse-coverage disclosure when local matches are `<= 2`.
- **Feed sources:** Live verification confirmed that `NITDA` (`https://nitda.gov.ng/feed/`) no longer serves RSS/Atom XML (`unexpected response content type` due to its Next.js HTML `/media/news` migration). Verified live XML feeds **FMCIDE Nigeria** (`https://fmcide.gov.ng/feed/`, Tier 1 official supervising ministry) and **TechCabal** (`https://techcabal.com/feed/`, Tier 2 reputable press) were verified with `fetchFeed` + `parseFeed` and added to `scripts/add-test-news-sources.ts` and `news_sources`.
- **Policy-version tracking (`PLANNED` via `nigeria-intelligence`):** Regulatory draft/version diffing and circular lifecycle comparison (`GET_NIGERIA_TECH_INFORMATION`) remain **PLANNED** and fail closed cleanly.

## Planned monitoring (Layer 20, V2)

- Preserve original circular/policy text, publication/effective dates, issuing body (`NITDA`, `FMCIDE`, `NDPC`, `CBN`, `NCC`), jurisdiction, and version history.
- Distinguish consultation, draft, enacted rule, commencement, and amendment with clause-level diffs and primary-source citations.
