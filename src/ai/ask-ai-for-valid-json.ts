import type { AiTask } from "./ai-provider.js";
import type { ModelTier } from "./available-gemini-models.js";
import { AllModelsUnavailableError, askAiWithFallback } from "./ask-ai-with-fallback.js";

// Asks the first tier for JSON. If its models are down, or the answer fails the check,
// tries the next tier. The parse function returns null for an invalid answer.
export async function askAiForValidJson<T>(params: {
  prompt: string;
  parse: (text: string) => T | null;
  task?: AiTask;
  tiers?: ModelTier[]; // which tiers to try, in order
}) {
  const tiers: ModelTier[] = params.tiers ?? ["routine", "heavy"];

  for (const tier of tiers) {
    let answer: Awaited<ReturnType<typeof askAiWithFallback>>;
    try {
      answer = await askAiWithFallback({
        tier,
        task: params.task ?? "structured_extraction",
        prompt: params.prompt,
        expectJson: true,
      });
    } catch (e) {
      if (e instanceof AllModelsUnavailableError) {
        console.warn(`[ai] ${tier} models unavailable, trying the next tier`);
        continue;
      }
      throw e;
    }

    const value = params.parse(answer.text);
    if (value !== null) {
      return {
        value,
        modelId: answer.modelId,
        provider: answer.provider,
        keySlot: answer.keySlot,
        costTier: answer.costTier,
        latencyMs: answer.latencyMs,
        inputTokens: answer.inputTokens,
        outputTokens: answer.outputTokens,
        estimatedCostUsd: answer.estimatedCostUsd,
        attempts: answer.attempts,
        tier,
      };
    }
    console.warn(`[ai] ${answer.modelId} returned an invalid answer for this task, trying the next tier`);
  }
  throw new Error("No model returned a valid answer");
}