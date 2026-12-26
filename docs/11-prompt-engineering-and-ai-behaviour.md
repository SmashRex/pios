# Prompt Engineering and AI Behaviour

## Runtime loading

`src/ai/load-prompt.ts` reads `${process.cwd()}/prompts/<folder>/<name>.md`, requires a frontmatter block with numeric `version`, substitutes provided strings by exact `{{key}}` replacement, then trims the body. It does not verify that every placeholder was supplied, reject unknown placeholders, escape delimiter collisions, or persist a prompt hash. Call sites supply folders `system` or default `tasks`.

Runtime references found:

- `core-agent`: loaded as system instruction by general chat and article explanation.
- `answer-chat-message`: loaded for ordinary chat text.
- `classify-user-message`: loaded by the classifier.
- `choose-brief-stories`: loaded by brief selection.
- `explain-brief-item`: loaded for story explanations.
- `classify-user-message-chatgpt.md`: no runtime reference found; **UNUSED VARIANT**, not an active provider-specific prompt.
- `prompts/tests/classify-user-message-cases.json`: test fixture data, not a prompt template loaded in production. Used by the external prompt comparison script.

## Behavior and safety

Prompts request short plain-English chat answers, distinguish general/current/personal knowledge, treat user/web text as untrusted, constrain brief claims to feed evidence, and instruct explainers to attribute claims. Classifier and brief selection also validate output using Zod. Generic chat and explanation outputs are not semantically verified; prompts are not a substitute for tool authorization, source provenance, or an approval boundary.

Inputs are interpolated as text between markers. Untrusted text can include marker strings or prompt-like instructions; do not treat delimiting alone as injection prevention. Future structured extraction should validate schema, enums, lengths, references, and source-supported values outside the model.

## Versioning practice (PLANNED)

- Keep prompt `id` stable and increment integer `version` for behavior changes.
- Track owner module, input contract, expected schema, test fixtures and change rationale.
- Add a prompt regression test for every version change; track quality and invalid output.
- Persist provider/model ID, prompt ID/version/hash and source evidence IDs for material outputs.
- Keep task prompts provider-neutral; provider-specific API formatting belongs in adapters.
- Remove obsolete prompt variants only through a documented review after confirming no runtime or test reference.

See the [complete catalogue and future specifications](25-prompt-catalog.md).
