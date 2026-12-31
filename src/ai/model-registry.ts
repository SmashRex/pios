import { config, isGeminiConfigured, isOpenRouterConfigured } from "../config.js";
import type {
  AiCostTier,
  AiDataSensitivity,
  AiProviderId,
  AiRequiredCapability,
  AiTask,
} from "./ai-provider.js";
import type { ModelTier } from "./available-gemini-models.js";

export type PrivacyPolicy = "verified_no_train" | "verified_may_train" | "unknown";
export type CapabilityLevel = "low" | "medium" | "high" | "unverified";
export type InputModality = "text" | "image" | "audio" | "video" | "document";
export type OutputModality = "text" | "structured_json";

export type ModelCapabilityStrength = {
  reasoning: CapabilityLevel;
  coding: CapabilityLevel;
  documentAnalysis: CapabilityLevel;
  classification: CapabilityLevel;
};

export type ModelCapabilities = {
  text: boolean;
  jsonMode: boolean;
  structuredOutput: boolean;
  toolCalling: boolean;
  multimodalInput: boolean;
  thinkingLevel: boolean;
  maxInputTokens: number;
  maxOutputTokens: number;
  supportsSamplingParams: boolean;
};

export type ModelPricing = {
  inputUsdPerMillion: number | null;
  outputUsdPerMillion: number | null;
  currency: "USD";
  source: "verified_api" | "provider_docs" | "unknown";
  checkedAt: string;
};

export type RegisteredModel = {
  id: string;
  displayName: string;
  provider: AiProviderId;
  family: string;
  tier: ModelTier;
  costTier: AiCostTier;
  lifecycle: "stable" | "preview" | "deprecated" | "router";
  deprecatedNote?: string;
  requestsPerMinute: number;
  requestsPerDay: number;
  isDynamicRouter?: boolean;
  catalogOnly?: boolean;
  endpointVerifiedAt: string | null;
  capabilities: ModelCapabilities;
  pricing: ModelPricing;
  inputModalities?: InputModality[];
  outputModalities?: OutputModality[];
  privacyPolicy?: PrivacyPolicy;
  capabilityStrength?: ModelCapabilityStrength;
  evidenceSource?: string;
  notes?: string;
};

export type UnverifiedModelCandidate = {
  id: string;
  displayName: string;
  provider: AiProviderId;
  status: "unverified_candidate";
  reason: string;
  suppliedAt: string;
};

const CATALOG_CHECKED_AT = "2026-12-28";

/**
 * User-supplied candidate model IDs and aliases that have NOT been verified against
 * live provider catalogues for pricing, exact API ID, or capabilities.
 * They are intentionally EXCLUDED from MODEL_REGISTRY and AI_ALLOWED_MODELS until verified.
 */
export const UNVERIFIED_MODEL_CANDIDATES: readonly UnverifiedModelCandidate[] = [
  { id: "gemini-2.5-flash-lite", displayName: "Gemini 2.5 Flash-Lite", provider: "gemini", status: "unverified_candidate", reason: "Not yet re-verified in current /v1beta/models snapshot.", suppliedAt: "2026-12-30" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", displayName: "Nemotron 3 Ultra 550B A55B", provider: "openrouter", status: "unverified_candidate", reason: "Exact API ID, $0/$0 pricing, and privacy policy not yet verified.", suppliedAt: "2026-12-30" },
  { id: "nvidia/nemotron-3.5-lightning:free", displayName: "Nemotron 3.5 Lightning", provider: "openrouter", status: "unverified_candidate", reason: "Exact API ID, $0/$0 pricing, and privacy policy not yet verified.", suppliedAt: "2026-12-30" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", displayName: "Nemotron 3 Nano Omni 30B Reasoning", provider: "openrouter", status: "unverified_candidate", reason: "Exact API ID, $0/$0 pricing, and privacy policy not yet verified.", suppliedAt: "2026-12-30" },
  { id: "recursive/flint-v1.1:free", displayName: "Recursive Flint v1.1", provider: "openrouter", status: "unverified_candidate", reason: "Exact API ID, $0/$0 pricing, and privacy policy not yet verified.", suppliedAt: "2026-12-30" },
  { id: "scaledown/toolcall:free", displayName: "ScaleDown Toolcall", provider: "openrouter", status: "unverified_candidate", reason: "Exact API ID, $0/$0 pricing, and privacy policy not yet verified.", suppliedAt: "2026-12-30" },
  { id: "~z-ai/glm-latest:free", displayName: "GLM Latest Alias", provider: "openrouter", status: "unverified_candidate", reason: "Mutable alias — not permitted in active routing without verified fixed model ID and pricing.", suppliedAt: "2026-12-30" },
  { id: "~recursive/flint-latest:free", displayName: "Recursive Flint Latest Alias", provider: "openrouter", status: "unverified_candidate", reason: "Mutable alias — not permitted in active routing without verified fixed model ID and pricing.", suppliedAt: "2026-12-30" },
];

/**
 * Central model catalogue built from live API inspection on 2026-12-28:
 * - Gemini: GET https://generativelanguage.googleapis.com/v1beta/models?pageSize=200 (HTTP 200, 75 models)
 * - OpenRouter: GET https://openrouter.ai/api/v1/models (HTTP 200, 491 models)
 *
 * Pricing is NEVER invented: Gemini free-tier entries carry null USD cost until paid billing applies;
 * OpenRouter free models are verified prompt=0 & completion=0 from the live catalogue;
 * OpenRouter paid samples carry exact USD/1M prices read from the live catalogue on 2026-12-28.
 */
export const MODEL_REGISTRY: RegisteredModel[] = [
  // --- Gemini Routine (Free-tier listed) ---
  {
    id: "gemini-3.5-flash-lite",
    displayName: "Gemini 3.5 Flash-Lite",
    provider: "gemini",
    family: "gemini-3.5",
    tier: "routine",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 15,
    requestsPerDay: 500,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: true,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "provider_docs", checkedAt: CATALOG_CHECKED_AT },
    notes: "Primary routine model; free-tier inputs may be used by Google to improve products.",
  },
  {
    id: "gemini-3.1-flash-lite",
    displayName: "Gemini 3.1 Flash-Lite",
    provider: "gemini",
    family: "gemini-3.1",
    tier: "routine",
    costTier: "free",
    lifecycle: "deprecated",
    deprecatedNote: "Earliest shutdown 2027-05-07; migrate to gemini-3.5-flash-lite.",
    requestsPerMinute: 15,
    requestsPerDay: 500,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: false,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "provider_docs", checkedAt: CATALOG_CHECKED_AT },
  },
  {
    id: "gemini-3.5-flash",
    displayName: "Gemini 3.5 Flash",
    provider: "gemini",
    family: "gemini-3.5",
    tier: "routine",
    costTier: "free",
    lifecycle: "stable",
    catalogOnly: true,
    requestsPerMinute: 10,
    requestsPerDay: 250,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: true,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: null, outputUsdPerMillion: null, currency: "USD", source: "unknown", checkedAt: CATALOG_CHECKED_AT },
    notes: "Catalogue-only until pricing and free-tier quota consistency are verified; excluded from automatic fallback routes.",
  },

  // --- Gemini Helium (Verified live in /v1beta/models) ---
  {
    id: "gemini-helium",
    displayName: "Gemini Helium",
    provider: "gemini",
    family: "gemini-helium",
    tier: "routine",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 10,
    requestsPerDay: 250,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: true,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: false,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "provider_docs", checkedAt: CATALOG_CHECKED_AT },
    notes: "Verified live in /v1beta/models (gemini-4-helium also exists as alias). Supports thinkingLevel; omit temperature/top_p.",
  },

  // --- Gemini 3.6 / 3.8 Heavy ---
  {
    id: "gemini-3.6-flash",
    displayName: "Gemini 3.6 Flash",
    provider: "gemini",
    family: "gemini-3.6",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 5,
    requestsPerDay: 20,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: true,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "provider_docs", checkedAt: CATALOG_CHECKED_AT },
  },
  {
    id: "gemini-3.8-flash",
    displayName: "Gemini 3.8 Flash",
    provider: "gemini",
    family: "gemini-3.8",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 5,
    requestsPerDay: 20,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: true,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "provider_docs", checkedAt: CATALOG_CHECKED_AT },
  },

  // --- Gemini 4 Hydrogen (Verified live in /v1beta/models) ---
  {
    id: "gemini-4-hydrogen",
    displayName: "Gemini 4 Hydrogen",
    provider: "gemini",
    family: "gemini-4-hydrogen",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 5,
    requestsPerDay: 50,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: true,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: false,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "provider_docs", checkedAt: CATALOG_CHECKED_AT },
    notes: "Verified live in /v1beta/models. Supports thinkingLevel (low/medium/high/xhigh, not minimal); omit temperature/top_p.",
  },

  // --- OpenRouter Verified Free Models (pricing prompt=0, completion=0 checked 2026-12-28) ---
  {
    id: "google/gemma-4-31b-it:free",
    displayName: "Gemma 4 31B IT (OpenRouter Free)",
    provider: "openrouter",
    family: "gemma-4",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: false,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 262_144,
      maxOutputTokens: 8_192,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: CATALOG_CHECKED_AT },
    notes: "Supports response_format and tools (not strict structured_outputs schema mode).",
  },
  {
    id: "z-ai/glm-5.3:free",
    displayName: "GLM 5.3 (OpenRouter Free)",
    provider: "openrouter",
    family: "glm-5",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 16_384,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: CATALOG_CHECKED_AT },
  },
  {
    id: "liquid/lfm-3-1.7b:free",
    displayName: "Liquid LFM 3 1.7B (OpenRouter Free)",
    provider: "openrouter",
    family: "lfm-3",
    tier: "routine",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 262_144,
      maxOutputTokens: 8_192,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: CATALOG_CHECKED_AT },
  },
  {
    id: "openrouter/free",
    displayName: "OpenRouter Free Router (Dynamic)",
    provider: "openrouter",
    family: "openrouter-router",
    tier: "routine",
    costTier: "free",
    lifecycle: "router",
    isDynamicRouter: true,
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 200_000,
      maxOutputTokens: 8_192,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: CATALOG_CHECKED_AT },
    notes: "Dynamically routes among free OpenRouter models. Always record actualModelId returned in response.",
  },
  {
    id: "nvidia/nemotron-3.5-super-vl:free",
    displayName: "Nemotron 3.5 Super VL (OpenRouter Free)",
    provider: "openrouter",
    family: "nemotron-3.5",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: "2026-12-29",
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: false,
      maxInputTokens: 1_000_000,
      maxOutputTokens: 131_072,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: "2026-12-29" },
    notes: "Verified prompt=0, completion=0 on 2026-12-29. Supports response_format, structured_outputs, and tools.",
  },
  {
    id: "google/gemma-4-26b-a4b-it:free",
    displayName: "Gemma 4 26B A4B IT (OpenRouter Free)",
    provider: "openrouter",
    family: "gemma-4",
    tier: "routine",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: "2026-12-29",
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: false,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 262_144,
      maxOutputTokens: 32_768,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: "2026-12-29" },
    notes: "Verified prompt=0, completion=0 on 2026-12-29. Supports response_format and tools.",
  },
  {
    id: "particle-ai/particle-1:free",
    displayName: "Particle 1 (OpenRouter Free)",
    provider: "openrouter",
    family: "particle-1",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: "2026-12-29",
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 65_536,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: "2026-12-29" },
    notes: "Verified prompt=0, completion=0 on 2026-12-29. Supports response_format, structured_outputs, and tools.",
  },
  {
    id: "prime-intellect/intellect-4:free",
    displayName: "Intellect 4 (OpenRouter Free)",
    provider: "openrouter",
    family: "intellect-4",
    tier: "heavy",
    costTier: "free",
    lifecycle: "stable",
    requestsPerMinute: 20,
    requestsPerDay: 50,
    endpointVerifiedAt: "2026-12-29",
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 1_048_576,
      maxOutputTokens: 131_072,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0, currency: "USD", source: "verified_api", checkedAt: "2026-12-29" },
    notes: "Verified prompt=0, completion=0 on 2026-12-29. Supports response_format, structured_outputs, and tools.",
  },

  // --- OpenRouter Paid Models (Permanently Blocked Reference Records — never callable) ---
  {
    id: "openai/gpt-4o-mini",
    displayName: "GPT-4o mini (OpenRouter Paid)",
    provider: "openrouter",
    family: "gpt-4o",
    tier: "heavy",
    costTier: "paid",
    lifecycle: "stable",
    requestsPerMinute: 60,
    requestsPerDay: 1000,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: true,
      thinkingLevel: false,
      maxInputTokens: 128_000,
      maxOutputTokens: 16_384,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.6, currency: "USD", source: "verified_api", checkedAt: CATALOG_CHECKED_AT },
    notes: "Reference record only; unconditionally blocked by PIOS OpenRouter free-only policy regardless of flags or spend caps.",
  },
  {
    id: "meta-llama/llama-3.3-70b-instruct",
    displayName: "Llama 3.3 70B Instruct (OpenRouter Paid)",
    provider: "openrouter",
    family: "llama-3.3",
    tier: "heavy",
    costTier: "paid",
    lifecycle: "stable",
    requestsPerMinute: 60,
    requestsPerDay: 1000,
    endpointVerifiedAt: CATALOG_CHECKED_AT,
    capabilities: {
      text: true,
      jsonMode: true,
      structuredOutput: true,
      toolCalling: true,
      multimodalInput: false,
      thinkingLevel: false,
      maxInputTokens: 131_072,
      maxOutputTokens: 16_384,
      supportsSamplingParams: true,
    },
    pricing: { inputUsdPerMillion: 0.59, outputUsdPerMillion: 0.79, currency: "USD", source: "verified_api", checkedAt: CATALOG_CHECKED_AT },
    notes: "Reference record only; unconditionally blocked by PIOS OpenRouter free-only policy regardless of flags or spend caps.",
  },
];

export function getRegisteredModel(modelId: string): RegisteredModel | undefined {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized) return undefined;
  return MODEL_REGISTRY.find((model) => model.id.toLowerCase() === normalized);
}

export function isProviderConfigured(provider: AiProviderId): boolean {
  if (provider === "gemini") return isGeminiConfigured;
  if (provider === "openrouter") return isOpenRouterConfigured;
  return false;
}

/**
 * Absolute free-only predicate for OpenRouter:
 * Returns true ONLY when pricing is verified free (prompt=0, completion=0) from the live API.
 * Never trusts a ":free" suffix or any paid-override flag.
 */
export function isOpenRouterVerifiedFree(model: RegisteredModel | undefined): boolean {
  if (!model || model.provider !== "openrouter") return false;
  return (
    model.costTier === "free" &&
    model.pricing.source === "verified_api" &&
    model.pricing.inputUsdPerMillion === 0 &&
    model.pricing.outputUsdPerMillion === 0
  );
}

/**
 * Conservative privacy eligibility check.
 * Sensitive data is blocked unless the model's data-handling policy is verified no-train.
 * Models with unknown privacy status are rejected conservatively for sensitive payloads.
 */
export function getEffectivePrivacyPolicy(model: RegisteredModel): PrivacyPolicy {
  if (model.privacyPolicy) return model.privacyPolicy;
  // Conservative defaults when not explicitly annotated on a catalogue record:
  // - Free-tier Gemini notes inputs may be used to improve Google products.
  // - OpenRouter upstream free providers have unverified data-retention policies.
  if (model.provider === "gemini" && model.costTier === "free") return "verified_may_train";
  return "unknown";
}

export function isPrivacyEligible(
  model: RegisteredModel,
  sensitivity: AiDataSensitivity = "standard"
): { eligible: boolean; policy: PrivacyPolicy; reason?: string } {
  const policy = getEffectivePrivacyPolicy(model);
  if (sensitivity === "sensitive" && policy !== "verified_no_train") {
    return {
      eligible: false,
      policy,
      reason: `Model "${model.id}" has privacy policy "${policy}" (requires "verified_no_train" for sensitive data)`,
    };
  }
  return { eligible: true, policy };
}

export function getEffectiveCapabilityStrength(model: RegisteredModel): ModelCapabilityStrength {
  if (model.capabilityStrength) return model.capabilityStrength;
  if (model.tier === "heavy") {
    return {
      reasoning: "high",
      coding: model.provider === "gemini" ? "high" : "medium",
      documentAnalysis: model.capabilities.maxInputTokens >= 200_000 ? "high" : "medium",
      classification: "high",
    };
  }
  return {
    reasoning: model.id === "liquid/lfm-3-1.7b:free" ? "low" : "medium",
    coding: model.id === "liquid/lfm-3-1.7b:free" ? "low" : "medium",
    documentAnalysis: model.capabilities.maxInputTokens >= 500_000 ? "medium" : "low",
    classification: "high",
  };
}

export function satisfiesRequiredCapabilities(
  model: RegisteredModel,
  required: readonly AiRequiredCapability[] = []
): { ok: boolean; missing?: string } {
  const strength = getEffectiveCapabilityStrength(model);
  for (const cap of required) {
    switch (cap) {
      case "jsonMode":
        if (!model.capabilities.jsonMode) return { ok: false, missing: cap };
        break;
      case "structuredOutput":
        if (!model.capabilities.structuredOutput) return { ok: false, missing: cap };
        break;
      case "toolCalling":
        if (!model.capabilities.toolCalling) return { ok: false, missing: cap };
        break;
      case "vision":
        if (!model.capabilities.multimodalInput) return { ok: false, missing: cap };
        break;
      case "longContext":
        if (model.capabilities.maxInputTokens < 200_000) return { ok: false, missing: cap };
        break;
      case "reasoning":
        if (strength.reasoning === "low" || strength.reasoning === "unverified") {
          return { ok: false, missing: cap };
        }
        break;
      case "coding":
        if (strength.coding === "low" || strength.coding === "unverified") {
          return { ok: false, missing: cap };
        }
        break;
      case "documentAnalysis":
        if (strength.documentAnalysis === "low" || strength.documentAnalysis === "unverified") {
          return { ok: false, missing: cap };
        }
        break;
    }
  }
  return { ok: true };
}

export function isModelAllowedByPolicy(
  model: RegisteredModel,
  options: {
    allowPaid?: boolean;
    requireJson?: boolean;
    requireStructuredOutput?: boolean;
    requiredCapabilities?: readonly AiRequiredCapability[];
    sensitivity?: AiDataSensitivity;
  } = {}
): { allowed: boolean; reason?: string } {
  // ABSOLUTE FREE-ONLY POLICY FOR OPENROUTER — evaluated BEFORE any allowlist or flag.
  // Never overridable by AI_ALLOW_PAID_MODELS, allowPaid, or AI_MAX_DAILY_COST_USD.
  if (model.provider === "openrouter" && !isOpenRouterVerifiedFree(model)) {
    return {
      allowed: false,
      reason: `OpenRouter model "${model.id}" is unconditionally blocked: PIOS prohibits all paid or unverified OpenRouter models`,
    };
  }

  if (
    config.AI_ALLOWED_PROVIDERS_LIST.length > 0 &&
    !config.AI_ALLOWED_PROVIDERS_LIST.includes(model.provider)
  ) {
    return { allowed: false, reason: `Provider "${model.provider}" is not in AI_ALLOWED_PROVIDERS (src/ai/ai-policy.ts)` };
  }

  if (
    config.AI_ALLOWED_MODELS_LIST.length > 0 &&
    !config.AI_ALLOWED_MODELS_LIST.includes(model.id.toLowerCase())
  ) {
    return { allowed: false, reason: `Model "${model.id}" is not in AI_ALLOWED_MODELS (src/ai/ai-policy.ts)` };
  }

  if (model.catalogOnly) {
    return { allowed: false, reason: `Model "${model.id}" is catalogue-only and excluded from automatic routing` };
  }

  if (model.isDynamicRouter && !config.OPENROUTER_ALLOW_DYNAMIC_FREE_ROUTER) {
    return { allowed: false, reason: "Dynamic openrouter/free router is disabled by config" };
  }

  // Fail closed for non-OpenRouter models as well: paid/unknown pricing requires explicit central opt-in.
  const paidAllowed =
    model.provider !== "openrouter" &&
    config.AI_ALLOW_PAID_MODELS === true &&
    options.allowPaid !== false;
  if (model.costTier === "paid" && !paidAllowed) {
    return {
      allowed: false,
      reason: `Paid model "${model.id}" is blocked by policy`,
    };
  }

  if (model.costTier === "unknown" && !paidAllowed) {
    return { allowed: false, reason: `Model "${model.id}" has unverified pricing and is blocked in free-only mode` };
  }

  const privacy = isPrivacyEligible(model, options.sensitivity ?? "standard");
  if (!privacy.eligible) {
    return { allowed: false, reason: privacy.reason };
  }

  if (options.requireStructuredOutput && !model.capabilities.structuredOutput) {
    return { allowed: false, reason: `Model "${model.id}" does not advertise structured_outputs support` };
  }

  if (options.requireJson && !model.capabilities.jsonMode) {
    return { allowed: false, reason: `Model "${model.id}" does not advertise JSON mode support` };
  }

  if (options.requiredCapabilities && options.requiredCapabilities.length > 0) {
    const capCheck = satisfiesRequiredCapabilities(model, options.requiredCapabilities);
    if (!capCheck.ok) {
      return { allowed: false, reason: `Model "${model.id}" lacks required capability "${capCheck.missing}"` };
    }
  }

  return { allowed: true };
}

export function estimateCostUsd(
  model: RegisteredModel | undefined,
  inputTokens?: number,
  outputTokens?: number
): number | null {
  if (!model) return null;
  if (model.costTier === "free") return 0;
  if (
    model.pricing.inputUsdPerMillion === null ||
    model.pricing.outputUsdPerMillion === null
  ) {
    return null;
  }
  const inTokens = typeof inputTokens === "number" && Number.isFinite(inputTokens) ? Math.max(0, inputTokens) : 0;
  const outTokens = typeof outputTokens === "number" && Number.isFinite(outputTokens) ? Math.max(0, outputTokens) : 0;
  const cost =
    (inTokens / 1_000_000) * model.pricing.inputUsdPerMillion +
    (outTokens / 1_000_000) * model.pricing.outputUsdPerMillion;
  return Number(cost.toFixed(8));
}

const ORCHESTRATED_FALLBACK_ORDER: Record<AiTask, Record<ModelTier, string[]>> = {
  classification: {
    routine: [
      "gemini-3.5-flash-lite",
      "gemini-helium",
      "gemini-3.1-flash-lite",
      "gemini-4-hydrogen",
      "google/gemma-4-26b-a4b-it:free",
      "google/gemma-4-31b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "liquid/lfm-3-1.7b:free",
      "openrouter/free",
    ],
    heavy: [
      "gemini-3.6-flash",
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
      "gemini-helium",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "google/gemma-4-31b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "particle-ai/particle-1:free",
      "openrouter/free",
    ],
  },
  conversation: {
    routine: [
      "gemini-3.5-flash-lite",
      "gemini-helium",
      "gemini-3.1-flash-lite",
      "gemini-4-hydrogen",
      "google/gemma-4-26b-a4b-it:free",
      "google/gemma-4-31b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "openrouter/free",
    ],
    heavy: [
      "gemini-3.6-flash",
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
      "gemini-helium",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "google/gemma-4-31b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "prime-intellect/intellect-4:free",
      "openrouter/free",
    ],
  },
  brief_selection: {
    routine: [
      "gemini-3.5-flash-lite",
      "gemini-helium",
      "gemini-3.1-flash-lite",
      "google/gemma-4-26b-a4b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "openrouter/free",
    ],
    heavy: [
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-4-hydrogen",
      "gemini-helium",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "google/gemma-4-31b-it:free",
      "openrouter/free",
    ],
  },
  article_explanation: {
    routine: [
      "gemini-3.5-flash-lite",
      "gemini-helium",
      "gemini-3.1-flash-lite",
      "google/gemma-4-31b-it:free",
      "google/gemma-4-26b-a4b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "openrouter/free",
    ],
    heavy: [
      "gemini-3.6-flash",
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
      "gemini-helium",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "google/gemma-4-31b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "openrouter/free",
    ],
  },
  document_analysis: {
    routine: [],
    heavy: [
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-4-hydrogen",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "particle-ai/particle-1:free",
      "openrouter/free",
    ],
  },
  research_synthesis: {
    routine: [],
    heavy: [
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-4-hydrogen",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "prime-intellect/intellect-4:free",
      "openrouter/free",
    ],
  },
  structured_extraction: {
    routine: [
      "gemini-3.5-flash-lite",
      "gemini-helium",
      "gemini-3.1-flash-lite",
      "gemini-4-hydrogen",
      "google/gemma-4-26b-a4b-it:free",
      "google/gemma-4-31b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "liquid/lfm-3-1.7b:free",
      "openrouter/free",
    ],
    heavy: [
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-4-hydrogen",
      "gemini-helium",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "google/gemma-4-31b-it:free",
      "particle-ai/particle-1:free",
      "openrouter/free",
    ],
  },
};

export function getOrchestratedCandidates(params: {
  tier: ModelTier;
  task?: AiTask;
  expectJson?: boolean;
  requireStructuredOutput?: boolean;
  requiredCapabilities?: readonly AiRequiredCapability[];
  sensitivity?: AiDataSensitivity;
  allowPaid?: boolean;
  preferredProvider?: AiProviderId;
  preferredModelId?: string;
  checkProviderConfigured?: boolean;
}): { candidates: RegisteredModel[]; skipped: Array<{ modelId: string; provider: string; reason: string }> } {
  const task: AiTask = params.task ?? "conversation";
  const orderedIds = ORCHESTRATED_FALLBACK_ORDER[task][params.tier];
  const skipped: Array<{ modelId: string; provider: string; reason: string }> = [];
  const rawList: RegisteredModel[] = [];

  if (params.preferredModelId) {
    const preferred = getRegisteredModel(params.preferredModelId);
    if (preferred) {
      rawList.push(preferred);
    } else {
      skipped.push({
        modelId: params.preferredModelId,
        provider: "unknown",
        reason: `Model "${params.preferredModelId}" is not in MODEL_REGISTRY`,
      });
    }
  }

  for (const id of orderedIds) {
    const model = getRegisteredModel(id);
    if (!model) continue;
    if (!rawList.some((m) => m.id === model.id)) rawList.push(model);
  }

  // Sort preferred provider ahead if requested, preserving free-before-paid ordering!
  const prioritized = [...rawList].sort((a, b) => {
    if (params.preferredModelId) {
      if (a.id === params.preferredModelId) return -1;
      if (b.id === params.preferredModelId) return 1;
    }
    if (a.costTier !== b.costTier) {
      const rank = { free: 0, unknown: 1, paid: 2 } as const;
      return rank[a.costTier] - rank[b.costTier];
    }
    if (params.preferredProvider) {
      if (a.provider === params.preferredProvider && b.provider !== params.preferredProvider) return -1;
      if (b.provider === params.preferredProvider && a.provider !== params.preferredProvider) return 1;
    }
    return 0;
  });

  const candidates: RegisteredModel[] = [];
  for (const model of prioritized) {
    const policy = isModelAllowedByPolicy(model, {
      allowPaid: params.allowPaid,
      requireJson: params.expectJson,
      requireStructuredOutput: params.requireStructuredOutput,
      requiredCapabilities: params.requiredCapabilities,
      sensitivity: params.sensitivity,
    });
    if (!policy.allowed) {
      skipped.push({ modelId: model.id, provider: model.provider, reason: policy.reason ?? "blocked" });
      continue;
    }
    if (params.checkProviderConfigured !== false && !isProviderConfigured(model.provider)) {
      skipped.push({ modelId: model.id, provider: model.provider, reason: `Provider "${model.provider}" is not configured` });
      continue;
    }
    candidates.push(model);
  }

  return { candidates, skipped };
}
