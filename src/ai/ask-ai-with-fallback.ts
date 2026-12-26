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

// Usage counts are only an estimate, so a failed lookup must not block an answer.
async function readUsageSafely() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await getUsageForToday();
    } catch (e) {
      const cause = (e as { cause?: { code?: string; message?: string } }).cause;
      console.warn(
        `[db] usage lookup failed (attempt ${attempt}): ${cause?.code ?? ""} ${cause?.message ?? (e as Error).message}`
      );
    }
  }
  return [];
}

export async function askAiWithFallback(
  request: AiRequest,
  options: Options = {}
): Promise<AiAnswer> {
  const provider = options.provider ?? geminiProvider;
  const candidates = options.models ?? getModelsToTry(request.tier, request.task);

  const usage = await readUsageSafely();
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
        const message = (err as Error).message;
        console.warn(`[ai] ${model.id} failed: ${message}`);

        // A short hiccup does not lock the model out. Anything else gets a cooldown.
        const isShortHiccup = err instanceof ModelUnavailableError && err.temporary;
        if (!isShortHiccup) {
          await markModelRateLimited(model.id).catch((e) =>
            console.error("could not save cooldown:", e.message)
          );
        }
        failures.push(message);
        continue;
      }
      throw err;
    }
  }

  throw new AllModelsUnavailableError(`No model could answer. ${failures.join(" | ")}`);
}