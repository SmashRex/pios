import type { ModelTier } from "./available-gemini-models.js";

export type AiRequest = {
  tier: ModelTier;
  prompt: string;
  systemInstruction?: string;
};

export type ProviderReply = {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
};

export type AiAnswer = ProviderReply & {
  modelId: string;
  latencyMs: number;
};

// Raised when a provider says "too many requests" (HTTP 429).
export class ModelRateLimitedError extends Error {}

// Raised when a model is down, missing, timed out, or returned nothing usable.
export class ModelUnavailableError extends Error {}

export interface AiProvider {
  name: string;
  generate(modelId: string, request: AiRequest): Promise<ProviderReply>;
}