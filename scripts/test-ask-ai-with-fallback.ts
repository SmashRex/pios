import { inArray } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { geminiModelDailyUsage } from "../src/db/schema.js";
import { ModelRateLimitedError, type AiProvider } from "../src/ai/ai-provider.js";
import {
  AllModelsUnavailableError,
  askAiWithFallback,
} from "../src/ai/ask-ai-with-fallback.js";

const FAKE_IDS = ["fake-model-1", "fake-model-2", "fake-model-3"];
const fake = (id: string) => ({
  id,
  tier: "routine" as const,
  requestsPerMinute: 5,
  requestsPerDay: 20,
});

const calls: string[] = [];
const fakeProvider: AiProvider = {
  name: "fake",
  async generate(modelId) {
    calls.push(modelId);
    if (modelId === "fake-model-1" || modelId === "fake-model-3") {
      throw new ModelRateLimitedError("pretend limit");
    }
    return { text: `answer from ${modelId}` };
  },
};

try {
  const models = [fake("fake-model-1"), fake("fake-model-2")];

  const first = await askAiWithFallback({ tier: "routine", prompt: "x" }, { provider: fakeProvider, models });
  console.log("1) answered by:", first.modelId, "| tried:", calls, "(expect fake-model-2 | fake-model-1, fake-model-2)");

  calls.length = 0;
  const second = await askAiWithFallback({ tier: "routine", prompt: "x" }, { provider: fakeProvider, models });
  console.log("2) answered by:", second.modelId, "| tried:", calls, "(expect fake-model-2 | fake-model-2 only)");

  try {
    await askAiWithFallback({ tier: "routine", prompt: "x" }, { provider: fakeProvider, models: [fake("fake-model-3")] });
    console.log("3) FAILED: expected an error");
  } catch (e) {
    console.log("3) all-fail error raised:", e instanceof AllModelsUnavailableError, "(expect true)");
  }

  // Real call. This uses 1 request from the real model's daily budget.
  const real = await askAiWithFallback({
    tier: "routine",
    prompt: "Reply with exactly one word: ready",
  });
  console.log("4) real call:", real.modelId, "|", JSON.stringify(real.text), "|", real.latencyMs, "ms |", real.inputTokens, "in /", real.outputTokens, "out");
} finally {
  await db.delete(geminiModelDailyUsage).where(inArray(geminiModelDailyUsage.modelId, FAKE_IDS));
  await pool.end();
}