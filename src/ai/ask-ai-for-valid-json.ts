import { AllModelsUnavailableError, askAiWithFallback } from "./ask-ai-with-fallback.js";

// Asks a routine model first. If it is down, or its answer fails the check,
// tries the heavy models. The parse function returns null for an invalid answer.
export async function askAiForValidJson<T>(params: {
  prompt: string;
  parse: (text: string) => T | null;
}) {
  for (const tier of ["routine", "heavy"] as const) {
    let answer: Awaited<ReturnType<typeof askAiWithFallback>>;
    try {
      answer = await askAiWithFallback({ tier, prompt: params.prompt, expectJson: true });
    } catch (e) {
      if (e instanceof AllModelsUnavailableError) {
        console.warn(`[ai] ${tier} models unavailable, escalating`);
        continue;
      }
      throw e;
    }

    const value = params.parse(answer.text);
    if (value !== null) return { value, modelId: answer.modelId, tier };
    console.warn(`[ai] ${answer.modelId} returned an invalid answer for this task, escalating`);
  }
  throw new Error("No model returned a valid answer");
}