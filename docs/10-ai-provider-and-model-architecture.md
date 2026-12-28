# AI Provider and Model Architecture

**Research checked:** 2026-12-26 against official Gemini and OpenRouter pages linked below. Provider catalogues, account-tier quotas and routing change; re-check before a production model decision.

## Current implementation

Natural-language Telegram messages now use an AI-first interpretation stage in `src/ai/language-understanding.ts`. Gemini receives the original text and bounded persisted context, returns a validated interpretation including intent, entities, parameters, context references, communicative purpose, tone, language style, ambiguities, confidence, clarification requirement, and suggested capability/playbook. The existing deterministic resolver remains an explicit fallback and backend validation aid. AI output cannot execute actions directly.

PIOS currently uses Gemini via direct `fetch` in `src/ai/gemini-provider.ts` and requires `GEMINI_API_KEY1`. `src/ai/available-gemini-models.ts` hardcodes four model IDs and numeric RPM/RPD values:

- `gemini-3.5-flash-lite` (routine)
- `gemini-3.1-flash-lite` (routine)
- `gemini-3.8-flash` (heavy)
- `gemini-3.6-flash` (heavy)

`askAiWithFallback` selects this static list, filters it using local DB daily counts/cooldowns, then calls Gemini. Although the model configuration includes `requestsPerMinute` (RPM) values, the current runtime eligibility filter does **not** enforce them; it checks daily counts and a recorded rate-limit cooldown instead. These configured RPM values are metadata, not an active limiter. `AiProvider` is an interface and requests now label tasks (`classification`, `conversation`, `brief_selection`, `article_explanation`, `document_analysis`, `research_synthesis`, `structured_extraction`) with deterministic Gemini model ordering. Document/research policies are defined but no AI document/research feature calls them. Runtime remains Gemini-only; there is no dynamic catalogue refresh, provider capability discovery, universal budget or provider switch. **PARTIALLY IMPLEMENTED**, not provider-independent in operation.

## Provider-independent design (PLANNED)

Separate concerns rather than spreading provider model strings:

1. **Provider**: service boundary/processor (Google Gemini, optional OpenRouter).
2. **Adapter**: translates normalized request/response, cancellation, provider errors and usage.
3. **Catalogue**: provider model ID, display name, API/endpoint, lifecycle, context/output limits, modalities, supported parameters/capabilities, pricing/free status, last verified time.
4. **Capabilities**: e.g. text generation, JSON Schema output, tool calls, context budget, image/document input, streaming, reasoning controls. Capability is endpoint/provider-specific and must be checked.
5. **Task type**: `fast_classification`, `structured_extraction`, `conversation`, `research_synthesis`, `document_analysis`, `complex_reasoning`. These describe work, not a model.
6. **Selection policy**: task constraints, quality/latency, privacy class, price ceiling, allowed providers, free-only mode and explicit owner-approved fallback.
7. **Fallback**: retry transient errors, then only select candidates satisfying the same capability and spend/privacy constraints. Do not equate invalid output with rate limiting; log structured failure reason.
8. **Usage/cost ledger**: provider/model returned by service, request/task ID, token counts, price/currency, free/paid tier, error/retry, and budget decision. Avoid storing prompt content in operational usage records.

Features should call a stable `generate(task, input, constraints)` service. A model registry resolves a compatible endpoint. The adapter returns normalized content, structured output, usage and the actual model ID. Providers remain replaceable without rewriting Telegram/brief/job/CV modules.

### Model lifecycle and discovery

- Treat provider IDs as opaque strings stored in provider configuration, never as feature logic constants.
- Use public catalogues for candidate discovery, but confirm endpoint support and account access before activation.
- Refresh metadata on a controlled schedule or deployment review; retain a dated snapshot and approval history.
- Mark deprecated/preview models, alert on deprecation, test replacement against task fixtures, and switch config after explicit approval.
- Fail closed when a task requires JSON/tools and no candidate meets the constraint.
- Do not automatically adopt an arbitrary newly listed model; model name, data policy, cost and quality require review.

## Gemini model research

Google's current Gemini API model pages use these IDs (not generic product display names):

| Catalog entry (as of research date) | Evidence and capabilities | Free/privacy/availability caveat |
|---|---|---|
| `gemini-4-carbon` | Official model page labels it stable; 1,048,576 unified context, 65,536 synchronous max output (long decode can raise limit), text/image/video/audio/document input; structured outputs, function calling and other tools listed. | Page says no free tier. Google AI Studio link exists. Not a free-first candidate. |
| `gemini-4-neon` | Official page labels it stable; 1,048,576 unified context, 65,536 default synchronous output (long decode option), structured outputs and function calling listed. | Page says no free tier. AI Studio link exists; paid pricing. |
| `gemini-4-hydrogen` | Official page labels it stable; 1,048,576 unified context, 65,536 default synchronous output (long decode option), structured outputs and function calling listed. | Free tier listed, but page says free-tier inputs may be used to improve products. AI Studio link exists. |
| `gemini-helium` | Official page labels it stable; 1,048,576 unified context, 65,536 default output, structured outputs/function calling listed; configurable thinking levels. | Free tier listed, but page says free-tier inputs may be used to improve products. AI Studio link exists. |
| `gemini-3.8-flash` | Official page labels stable; 1,048,576 input and 65,536 output; JSON structured output and function calling listed; Gemini API page describes a free tier for text/image/video/audio input. | Current page states free-tier requests may be used to improve Google products; check terms/account before sending personal documents. Paid price is scheduled to change 2027-01-01. |
| `gemini-3.5-flash-lite` | Official page lists stable model code, 1,048,576 input, 65,536 output, structured output and function calling; free tier is listed. | Free-tier inputs may be used to improve products per model page. |
| `gemini-3.1-flash-lite` | Official page lists stable code, 1,048,576 input, 65,536 output, structured output and function calling; free tier listed. | Deprecations page gives earliest shutdown date 2027-05-07 and recommends `gemini-3.5-flash-lite`; free-tier data terms apply. |
| `gemini-3.6-flash` | Current official model index lists it as a stable Flash family member. | Exact owner's availability/quota and replacement strategy remain to be checked. |

The official Gemini API model catalogue presents API model codes and AI Studio entry points. This does **not** prove that a particular code is enabled/available on the owner's project. The Gemini API's `GET /v1beta/models` method can list models available to an authenticated project and includes `supportedGenerationMethods`; each candidate must be confirmed to support the method PIOS actually calls. The current code calls `generateContent`; do not assume model support for another API is interchangeable. During the infrastructure iteration, an authenticated model-catalogue request returned successfully and listed configured models with `generateContent` support. This verifies catalogue access only, not generation quality, quota or paid/free terms. No model-generation request was made. `scripts/list-gemini-models-for-my-key.ts` performs a provider request and its output is project-specific.

Google states quotas vary by model, project and usage tier; RPM, input TPM and RPD are common dimensions; RPD resets at midnight Pacific. AI Studio shows active project limits, and published limits are not guaranteed capacity. No static hardcoded quota table should be treated as authoritative. The repository's model counts were recorded in 2026, are not verified now and omit TPM.

Newer family names in official catalog include Carbon, Neon, Hydrogen and Helium. `gemini-4-argon` is marked deprecated; Google says requests from eligible existing projects route to Carbon as of 2026-12-15, while new projects cannot call Argon. Do not add these IDs based solely on this summary; confirm each product page/API method and project availability before changing configuration.

## OpenRouter evaluation

OpenRouter documents an OpenAI-compatible API, including Responses and Chat Completions, and a catalogue endpoint (`GET /api/v1/models`) exposing model IDs, pricing, context, modalities and supported parameters. It can simplify transport and model discovery but is another processor/provider boundary. No OpenRouter key, dependency or adapter exists in PIOS.

### Free-first policy

- The public free collection currently lists changing `:free` model variants; examples on 2026-12-26 included several provider-qualified IDs. Treat the list as a dated snapshot, not a permanent shortlist.
- `openrouter/free` dynamically routes to a compatible free model; the actual model is returned in the response. The owner gives up deterministic model choice and must record that returned ID.
- OpenRouter's published free-model limits currently state 20 requests/minute and 50 requests/day below the published lifetime-credit threshold, and 20 requests/minute/1,000 per day at the higher tier. The page notes the higher daily ceiling may activate one credit below the displayed threshold because of rounding. Verify the current policy and key before relying on it.
- Free endpoints can be unavailable, slower or limited. Capabilities and structured-output support vary by model **and provider endpoint**. OpenRouter advises checking supported parameters and requiring them in provider preferences.
- Do not include paid IDs in a fallback array when “free only” is required; OpenRouter documents that paid fallbacks are billed. `openrouter/free` is a router, not a guarantee of a stable free endpoint.
- Model page/response pricing and usage should be captured. Fail closed rather than silently selecting paid providers. Keep spend caps at provider/account and application layers.

### Compatibility and switching

An OpenRouter adapter can use REST or its optional SDK (not installed). It must normalize system messages, JSON Schema mode, tool calls, streaming, errors, model ID and usage into the PIOS provider contract. OpenRouter normalizes APIs but does not make every feature equivalent. Filter by `supported_parameters`; for structured outputs, use a compatible model/provider endpoint and `require_parameters: true`. Tool calling is likewise supported only on eligible models/endpoints. Test each task output against the same fixtures used for Gemini.

Provider change must not rewrite Telegram, collectors or domain services. Store provider/model policy separately; config should specify allowed provider, free/paid cap, capability constraints, candidate/alias and explicit fallback policy. A provider switch changes adapter/config and runs regression/quality/privacy checks.

## Decisions before implementation

1. Is free tier more important than privacy for personal data? Google model pages mark several free tiers as product-improvement eligible while paid tiers are not; verify exact current terms and user controls.
2. Is dynamic `openrouter/free` acceptable for reproducibility, or should PIOS select a specific verified `:free` ID?
3. What hard monthly/daily spend ceiling and permission are allowed? Paid fallback must be opt-in.
4. Which task outputs require strict schema/tool support and minimum evaluation quality?
5. Are document contents allowed to leave the local/private system, and which providers may process them?

## Official sources checked 2026-12-26

- [Gemini API docs](https://ai.google.dev/gemini-api/docs), [models](https://ai.google.dev/gemini-api/docs/models), [model-list API](https://ai.google.dev/api/models), [Carbon](https://ai.google.dev/gemini-api/docs/models/gemini-4-carbon), [Neon](https://ai.google.dev/gemini-api/docs/models/gemini-4-neon), [Hydrogen](https://ai.google.dev/gemini-api/docs/models/gemini-4-hydrogen), [Helium](https://ai.google.dev/gemini-api/docs/models/gemini-helium), [3.8 Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash), [3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite), [3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite)
- [Gemini deprecations](https://ai.google.dev/gemini-api/docs/deprecations), [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [function calling](https://ai.google.dev/gemini-api/docs/function-calling), [API keys/AI Studio projects](https://ai.google.dev/gemini-api/docs/api-key), [Google AI Studio](https://aistudio.google.com/)
- [OpenRouter docs](https://openrouter.ai/docs), [model catalogue](https://openrouter.ai/models), [free models](https://openrouter.ai/collections/free-models), [free router](https://openrouter.ai/docs/guides/routing/routers/free-router), [rate limits](https://openrouter.ai/docs/api_reference/limits), [model-list API](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties), [structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs), [tool calling](https://openrouter.ai/docs/guides/features/tool-calling)

Catalogues, prices, lifecycle dates and limits can change after the research date. Project-specific access was **NOT RUNTIME VERIFIED**.
