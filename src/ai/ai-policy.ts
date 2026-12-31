/**
 * Non-secret AI provider and model allowlist.
 *
 * This file is the single source of truth for which providers and models PIOS
 * is allowed to call — no environment secret is needed for public model names.
 *
 * ABSOLUTE FREE-ONLY POLICY FOR OPENROUTER:
 * PIOS must NEVER call a paid or unverified OpenRouter model under any
 * circumstances. This cannot be overridden by AI_ALLOW_PAID_MODELS, allowPaid,
 * AI_MAX_DAILY_COST_USD, manual model IDs, or dispatcher recommendations.
 * Paid OpenRouter models are intentionally excluded from AI_ALLOWED_MODELS.
 */

export const AI_ALLOWED_PROVIDERS = ["gemini", "openrouter"] as const;

export const AI_ALLOWED_MODELS = [
  // Google Gemini (free-tier listed; verified in /v1beta/models on 2026-12-28)
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash",
  "gemini-helium",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",

  // OpenRouter verified free models (pricing prompt=0, completion=0 checked 2026-12-28 / 2026-12-29)
  "openrouter/free",
  "z-ai/glm-5.3:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "particle-ai/particle-1:free",
  "prime-intellect/intellect-4:free",
  "liquid/lfm-3-1.7b:free",
] as const;

export const AI_ALLOWED_PROVIDERS_LIST: string[] = AI_ALLOWED_PROVIDERS.map((p) =>
  p.toLowerCase()
);

export const AI_ALLOWED_MODELS_LIST: string[] = AI_ALLOWED_MODELS.map((m) =>
  m.toLowerCase()
);
