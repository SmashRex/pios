import {
  ModelRateLimitedError,
  ModelUnavailableError,
  type AiAnswer,
  type AiProvider,
  type AiRequest,
} from "./ai-provider.js";
import { geminiProvider } from "./gemini-provider.js";
import { getModelsToTry, type GeminiModel } from "./available-gemini-models.js";
import {
  filterModelsWithRoom,
  getUsageForToday,
  markModelRateLimited,
  recordModelRequest,
} from "./count-model-requests.js";

export class AllModelsUnavailableError extends Error {}

type Options = {
  provider?: AiProvider; // lets tests use a fake provider
  models?: GeminiModel[]; // lets tests use fake models
};

export async function askAiWithFallback(
  request: AiRequest,
  options: Options = {}
): Promise<AiAnswer> {
  const provider = options.provider ?? geminiProvider;
  const candidates = options.models ?? getModelsToTry(request.tier);

  const usage = await getUsageForToday();
  const available = filterModelsWithRoom(candidates, usage);

  if (available.length === 0) {
    throw new AllModelsUnavailableError("Every model is used up or cooling down.");
  }

  const failures: string[] = [];

  for (const model of available) {
    const started = Date.now();
    try {
      const reply = await provider.generate(model.id, request);

      await recordModelRequest(model.id).catch((e) =>
        console.error("could not record request count:", e.message)
      );

      return { ...reply, modelId: model.id, latencyMs: Date.now() - started };
    } catch (err) {
      if (err instanceof ModelRateLimitedError || err instanceof ModelUnavailableError) {
                console.warn(`[ai] ${model.id} failed: ${(err as Error).message}`);
        // Both cases: skip this model for a few minutes and try the next one.
        await markModelRateLimited(model.id).catch((e) =>
          console.error("could not save cooldown:", e.message)
        );
        failures.push((err as Error).message);
        continue;
      }
      throw err;
    }
  }

  throw new AllModelsUnavailableError(`No model could answer. ${failures.join(" | ")}`);
}