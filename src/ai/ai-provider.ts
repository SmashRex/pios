import type { ModelTier } from "./available-gemini-models.js";

export type AiProviderId = "gemini" | "openrouter";

export type AiTask =
  | "classification"
  | "conversation"
  | "brief_selection"
  | "article_explanation"
  | "document_analysis"
  | "research_synthesis"
  | "structured_extraction";

export type AiCostTier = "free" | "paid" | "unknown";

export type AiAttemptStatus =
  | "ok"
  | "rate_limited"
  | "quota_exhausted"
  | "auth_error"
  | "timeout"
  | "unavailable"
  | "not_found"
  | "blocked_paid"
  | "blocked_policy"
  | "invalid_output"
  | "not_configured";

export type AiDataSensitivity = "standard" | "sensitive";

export type AiSelectionSource = "dispatcher" | "deterministic" | "manual" | "legacy";

export type AiRequiredCapability =
  | "jsonMode"
  | "structuredOutput"
  | "toolCalling"
  | "vision"
  | "longContext"
  | "reasoning"
  | "coding"
  | "documentAnalysis";

export type AiFailureCategory = "provider_failure" | "task_quality_failure" | "policy_blocked";

export type AiRequest = {
  tier: ModelTier;
  task?: AiTask;
  taskId?: string;
  prompt: string;
  systemInstruction?: string;
  expectJson?: boolean;
  jsonSchema?: Record<string, unknown>;
  timeoutMs?: number;
  totalTimeoutMs?: number;
  allowPaid?: boolean;
  sensitivity?: AiDataSensitivity;
  requiredCapabilities?: AiRequiredCapability[];
  preferredProvider?: AiProviderId;
  preferredModelId?: string;
  preferredKeySlot?: string;
  selectionSource?: AiSelectionSource;
  dispatcherProvider?: string | null;
  dispatcherModelId?: string | null;
  fallbackReason?: string | null;
};

export type ProviderReply = {
  text: string;
  actualModelId?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number | null;
  rawFinishReason?: string | null;
};

export type AiAttemptTrace = {
  provider: string;
  requestedModelId: string;
  actualModelId: string | null;
  keySlot: string | null;
  quotaPool: string | null;
  costTier: AiCostTier;
  status: AiAttemptStatus;
  failureCategory?: AiFailureCategory;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number | null;
  retryAfterMs?: number | null;
  error?: string | null;
};

export type AiAnswer = ProviderReply & {
  provider?: string;
  requestedModelId?: string;
  modelId: string; // actual model ID returned (equals requestedModelId unless routed)
  keySlot?: string | null;
  quotaPool?: string | null;
  costTier?: AiCostTier;
  latencyMs: number;
  taskId?: string;
  selectionSource?: AiSelectionSource;
  dispatcherProvider?: string | null;
  dispatcherModelId?: string | null;
  fallbackOccurred?: boolean;
  fallbackReason?: string | null;
  validationOutcome?: "passed" | "failed" | "skipped";
  retryCount?: number;
  attempts?: AiAttemptTrace[];
};

export type ProviderCallContext = {
  apiKey?: string;
  keySlot?: string;
  quotaPool?: string;
};

// Raised when a provider returns HTTP 429 (rate limited).
export class ModelRateLimitedError extends Error {
  retryAfterMs: number | null;
  constructor(message: string, retryAfterMs: number | null = null) {
    super(message);
    this.name = "ModelRateLimitedError";
    this.retryAfterMs = retryAfterMs;
  }
}

// Raised when a provider indicates daily/billing quota exhaustion (distinct from short RPM bursts).
export class ModelQuotaExhaustedError extends ModelRateLimitedError {
  constructor(message: string, retryAfterMs: number | null = null) {
    super(message, retryAfterMs);
    this.name = "ModelQuotaExhaustedError";
  }
}

// Raised when an API key is invalid/revoked/unauthorized (400 API_KEY_INVALID, 401, 403).
// Never treat invalid credentials as temporary quota exhaustion.
export class ModelAuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = "ModelAuthError";
    this.statusCode = statusCode;
  }
}

// Raised when a model is down, missing, timed out, or returned nothing usable.
// temporary = true means it is probably a short hiccup, so only in-memory transient cooldown applies.
export class ModelUnavailableError extends Error {
  temporary: boolean;
  timedOut: boolean;
  statusCode?: number;
  constructor(
    message: string,
    temporary = false,
    options: { timedOut?: boolean; statusCode?: number } = {}
  ) {
    super(message);
    this.name = "ModelUnavailableError";
    this.temporary = temporary;
    this.timedOut = Boolean(options.timedOut);
    this.statusCode = options.statusCode;
  }
}

export class PaidModelBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaidModelBlockedError";
  }
}

export interface AiProvider {
  name: string;
  generate(
    modelId: string,
    request: AiRequest,
    context?: ProviderCallContext
  ): Promise<ProviderReply>;
}

/**
 * Parses an HTTP Retry-After header (delta-seconds or HTTP-date) into milliseconds.
 * Clamped to [1000ms, 24h] so malformed or absurd headers cannot stall forever.
 */
export function parseRetryAfterMs(headerValue: string | null | undefined, nowMs = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    return Math.min(24 * 60 * 60 * 1000, Math.max(1000, Math.round(seconds * 1000)));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return null;
  const delta = dateMs - nowMs;
  if (delta <= 0) return null;
  return Math.min(24 * 60 * 60 * 1000, Math.max(1000, Math.round(delta)));
}
