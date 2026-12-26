import type { ModelTier } from "./available-gemini-models.js";

export type AiTask =
  | "classification"
  | "conversation"
  | "brief_selection"
  | "article_explanation"
  | "document_analysis"
  | "research_synthesis"
  | "structured_extraction";

export type AiRequest = {
  tier: ModelTier;
  task?: AiTask;
  prompt: string;
  systemInstruction?: string;
  expectJson?: boolean;
  timeoutMs?: number;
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
// temporary = true means it is probably a short hiccup, so no cooldown is needed.
export class ModelUnavailableError extends Error {
  temporary: boolean;
  constructor(message: string, temporary = false) {
    super(message);
    this.temporary = temporary;
  }
}

export interface AiProvider {
  name: string;
  generate(modelId: string, request: AiRequest): Promise<ProviderReply>;
}
