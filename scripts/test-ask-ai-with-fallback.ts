import { inArray } from "drizzle-orm";
import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";
import type { AiProvider } from "../src/ai/ai-provider.js";

const allowLive = process.argv.includes("--live") || process.env.PIOS_ALLOW_LIVE_TESTS === "true";
const fetchTrap = allowLive ? null : installNoExternalFetchTrap("test-ask-ai-with-fallback");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { geminiModelDailyUsage },
  { ModelRateLimitedError },
  { AllModelsUnavailableError, askAiWithFallback },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
  import("../src/ai/ai-provider.js"),
  import("../src/ai/ask-ai-with-fallback.js"),
]);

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
  await assertDisposableTestDatabase(db);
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

  if (allowLive) {
    // Real call. Only executes when --live is explicitly passed.
    const real = await askAiWithFallback({
      tier: "routine",
      prompt: "Reply with exactly one word: ready",
    });
    console.log("4) real call:", real.modelId, "|", JSON.stringify(real.text), "|", real.latencyMs, "ms |", real.inputTokens, "in /", real.outputTokens, "out");
  } else {
    console.log("4) live AI check skipped (pass --live to authorize real provider request)");
  }
} finally {
  await db.delete(geminiModelDailyUsage).where(inArray(geminiModelDailyUsage.modelId, FAKE_IDS)).catch(() => {});
  await pool.end().catch(() => {});
  fetchTrap?.restore();
}