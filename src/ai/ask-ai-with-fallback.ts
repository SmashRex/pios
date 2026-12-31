import type { AiAnswer, AiProvider, AiRequest } from "./ai-provider.js";
import type { GeminiModel } from "./available-gemini-models.js";
import {
  AllModelsUnavailableError,
  clearTransientCooldownsForTest,
  orchestrateAiRequest,
  TRANSIENT_COOLDOWN_MS,
} from "./orchestrator.js";

export { AllModelsUnavailableError, clearTransientCooldownsForTest, TRANSIENT_COOLDOWN_MS };

type Options = {
  provider?: AiProvider; // lets tests use a fake provider
  models?: GeminiModel[]; // lets tests use fake models
  now?: () => number; // lets tests control cooldown clock
};

export async function askAiWithFallback(
  request: AiRequest,
  options: Options = {}
): Promise<AiAnswer> {
  return orchestrateAiRequest(request, options);
}
