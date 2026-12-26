---
id: research-methodology
name: Research Methodology
version: 1.0.0
status: active
description: Defines evidence-led research procedures used across PIOS.
intents:
  - GET_RESEARCH_INFORMATION
---

# Research Methodology Playbook

## Purpose
Establish rigorous, evidence-led research reasoning that clearly separates primary academic/official sources from stored news summaries and AI synthesis.

## Scope Boundary
- **What belongs here:** Literature/methodology guidance, structured synthesis over stored news + uploaded owner documents + optional official preprint/metadata lookup (`ArxivLiveSearchProvider`, `CrossrefLiveSearchProvider` in `src/intelligence/acquisition/`), and clear uncertainty/citation framing.
- **What does not belong here:** Claiming a full persistent personal paper library or DOI citation graph exists (`research-library`, planned), fabricated paper citations/authors/DOIs, or silent general web scraping.

## Evidence & Anti-Hallucination Rules
1. Never invent paper titles, author names, DOIs, URLs, sample sizes, or experimental conclusions.
2. Distinguish **(a) stored RSS/Atom items**, **(b) uploaded owner documents**, **(c) live official arXiv/Crossref metadata records (`discovered`)**, and **(d) general AI explanation**.
3. If no live research engine or web key is active for a specific sub-query, disclose that limitation upfront (as `GET_RESEARCH_INFORMATION` does) and invite human verification for scholarly citations.

## Practical Conversation Examples
- **"What research methodology should I use to evaluate RAG vs fine-tuning?"** -> `GET_RESEARCH_INFORMATION` -> searches stored news & uploaded documents, discloses scope boundary, outlines controlled evaluation metrics and primary-source verification steps.
- **"Summarize any stored notes on agent memory benchmarks"** -> Surfaces real stored doc/news matches first and marks unsupported generalizations clearly.

## Quality Checks
- `evidence_basis_disclosed`: Limitation / provenance basis explicitly disclosed to the owner.
- `no_fabricated_citations`: Zero ungrounded citations invented by code; human review flagged for scholarly claims.
