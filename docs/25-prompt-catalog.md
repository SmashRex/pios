# Prompt Catalogue

Inspected every tracked file in `prompts/` and searched first-party runtime references. Current prompt loader behavior is in [prompt engineering](11-prompt-engineering-and-ai-behaviour.md). Versions below are the existing frontmatter, not a claim that the prompt was evaluated against the current model.

## Existing prompt files

| File / ID / version | Purpose and owner | Inputs / expected output | Validation and status | Limitations |
|---|---|---|---|---|
| [`system/core-agent.md`](../prompts/system/core-agent.md) — `core-agent`, v4 | Base behavior for general chat and article explanation; loaded by `src/telegram/handle-text-message.ts` and `src/brief/explain-brief-item.ts`. | No variables; system instructions for short English, honesty, untrusted user/web input, no unsupported personal-data claims. | Active. No machine-checkable output schema. | Safety depends on prompt compliance; does not retrieve personal records or enforce action permissions. |
| [`tasks/answer-chat-message.md`](../prompts/tasks/answer-chat-message.md) — `answer-chat-message`, v2 | Ordinary Telegram answer; `src/telegram/handle-text-message.ts`. | `current_time`, `message`, `replied_text`; expects plain chat response. | Active; message/reply lengths capped by caller; output truncated before sending, no response schema. | General knowledge only; no grounding/search/tools/profile retrieval. |
| [`tasks/classify-user-message.md`](../prompts/tasks/classify-user-message.md) — `classify-user-message`, v3 | Intent/complexity classifier; `src/ai/classify-user-message.ts`. | `message`, `is_reply`, `replied_text`; expects JSON intent, complexity, reason. | Active; Zod schema and `explain_more`/reply consistency check, fallback from routine to heavy tier. | LLM classification can still be wrong; test fixture not always run in CI. |
| [`tasks/classify-user-message-chatgpt.md`](../prompts/tasks/classify-user-message-chatgpt.md) — `classify-user-message-chatgpt`, v1 | More detailed alternate classifier prompt. | Same classifier fields/placeholders, JSON object. | **UNUSED VARIANT:** no runtime loader call found. If manually selected, parser validation would be the same classifier schema. | Provider-specific name is obsolete/misleading in a Gemini-only app; no runtime owner. Do not delete/replace without reference review. |
| [`tasks/choose-brief-stories.md`](../prompts/tasks/choose-brief-stories.md) — `choose-brief-stories`, v3 | Select relevant stories and write one factual line; `src/brief/choose-stories-for-brief.ts`. | `interests`, `stories`; JSON `picks` of ID/category/line. | Active; Zod bounds shape/category/line, parser rejects out-of-range and duplicate IDs, maximum seven. | Uses hardcoded interests; source text remains untrusted; model may misread evidence. No persisted evidence spans. |
| [`tasks/explain-brief-item.md`](../prompts/tasks/explain-brief-item.md) — `explain-brief-item`, v2 | Explain one brief item; `src/brief/explain-brief-item.ts`. | Time, title/source/trust/date/summary/legacy why/page text; expects plain response. | Active; evidence framing in prompt, output sliced before Telegram send, no semantic/schema validation. | Trust label is not proof; HTML extraction may be incomplete; hallucinations remain possible. |
| [`tests/classify-user-message-cases.json`](../prompts/tests/classify-user-message-cases.json) — no prompt ID/version | Classifier example fixture; read by `scripts/compare-prompt-versions-on-test-cases.ts`. | Message, reply state/text, expected intent. | Test data only; not loaded by runtime. | The comparison script calls Gemini and waits between examples; not a deterministic offline test. |

## Future prompt specifications (PLANNED; no active templates)

All future prompts must use source/evidence IDs, explicit unknown/null states, versioned schemas, model-independent instructions and fixture tests. Never ask a model to make a consequential update directly.

| Prompt task | Intended output and validation requirement |
|---|---|
| News classification | Topic/importance/date/status, source span IDs, confidence/unknown; validate categories and evidence references. |
| Brief selection | Candidate IDs, reason and diversity/urgency signals; validate IDs and cite candidate evidence. |
| Brief summarization | Short summary tied to source passages; factual claim/URL/date validation. |
| Article explanation | Distinguish source claim, established text and uncertainty; cite excerpt IDs and avoid unsupported implications. |
| Source-aware research | Query plan then evidence-linked synthesis, conflicting findings and coverage gaps; cite every material claim. |
| Job-description extraction | Structured responsibilities, required/preferred skills, location/work mode/deadline with span offsets and unknowns. |
| Job matching | Requirement-to-profile evidence mapping, gap/unknown, explanation; no unsupported score boost. |
| Career-profile analysis | Extract candidate facts only; provenance/confidence; require owner confirmation before profile writes. |
| CV health check (Layer 14) | Read-only structured findings for a selected CV, with optional target-role requirements; every observation cites a CV passage, target-fit findings cite requirement spans, extraction uncertainty is explicit, and validation rejects unsupported claims or ATS guarantees. |
| CV tailoring | Choose/reorder owner-approved evidence; preserve factual values; produce claim-to-evidence mapping and diff. |
| Skill-gap analysis | Requirement gaps tied to verified profile evidence; distinguish “not evidenced” from “does not have.” |
| Scholarship eligibility | Criterion-by-criterion eligible/ineligible/unknown with profile evidence and source spans. |
| Nigerian technology intelligence | Classify policy lifecycle/jurisdiction/issuing body and compare versions with citations. |
| Research paper analysis | Question/method/result/limitations from paper passages; author claim vs model synthesis. |
| Opportunity detection | Opportunity type, dates, source, eligibility unknowns and relevance rationale; validate live/open status. |
| Personal memory extraction | Candidate fact/preference, source message, sensitivity/expiry and confidence; owner approval before persist. |
| Weekly intelligence review | Evidence-linked changes, open decisions, suggestions and explicit action approvals. |

## Maintenance

Runtime prompts must have exactly one owning module and stable ID. If a prompt is intentionally unused, label it as an experiment and keep it out of production catalogues. For every change, update version, expected output, validators, fixtures and this document; record model/provider used for evaluation separately from prompt identity.
