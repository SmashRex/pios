# Research and Knowledge Management

## Existing state

There is no research-paper collector, research library, paper schema, semantic retrieval, literature synthesis or research-topic monitor. The generic news pipeline and an example entity type string `"research"` do not constitute those features. Status: **NOT IMPLEMENTED**.

Limited public academic discovery now exists through arXiv and Crossref live-search adapters. These are discovery/discovery-snippet capabilities, not a durable research library or claim-verification system.

## Planned research library

- Discover papers from approved metadata/full-text APIs and author repositories; honor terms and licenses.
- Normalize title/authors/venue/DOI/arXiv ID/version/date; deduplicate editions while retaining version relationships.
- Store source metadata, abstracts, owner notes, extracted text where permitted, highlights and claim-level references.
- Monitor selected topics/authors/venues; detect retractions/corrections and preserve prior version state.
- Search by exact metadata and semantic similarity; return cited passages and retrieval provenance.
- Synthesize research directions only from retrieved evidence, distinguishing author claims, PIOS synthesis and open questions.
- Link topics to owner interests/projects without fabricating novelty or claiming comprehensive literature coverage.

## Planned tests and dependencies

Requires source registry/evidence storage, safe ingestion, access/retention policy, search index and scheduler. Test metadata conflicts, duplicate versions, citation integrity, retrieval relevance, stale/retracted papers, prompt injection in PDFs, deleted data and provider privacy. See [RSS/research pipeline](12-rss-and-research-engine.md) and [security](20-security-and-privacy.md).
