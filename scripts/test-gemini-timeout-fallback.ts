import assert from "node:assert/strict";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";
import type { AiProvider } from "../src/ai/ai-provider.js";
import type { GeminiModel } from "../src/ai/available-gemini-models.js";
import type { GeminiKeySlot } from "../src/ai/gemini-keys.js";
import type { RegisteredModel } from "../src/ai/model-registry.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-gemini-timeout-fallback");

const [
  { ModelUnavailableError },
  {
    askAiWithFallback,
    clearTransientCooldownsForTest,
    TRANSIENT_COOLDOWN_MS,
  },
  {
    clearGeminiKeyHealthForTest,
    getGeminiKeyHealthSnapshots,
  },
  { geminiProvider },
  { getRegisteredModel },
  { orchestrateAiRequest },
] = await Promise.all([
  import("../src/ai/ai-provider.js"),
  import("../src/ai/ask-ai-with-fallback.js"),
  import("../src/ai/gemini-keys.js"),
  import("../src/ai/gemini-provider.js"),
  import("../src/ai/model-registry.js"),
  import("../src/ai/orchestrator.js"),
]);

try {
  // 1) Timeout during fetch fails over immediately (1 fetch attempt, no retry stall)
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    const err = new Error("The operation was aborted due to timeout");
    err.name = "TimeoutError";
    throw err;
  };
  const t0 = Date.now();
  await assert.rejects(
    () => geminiProvider.generate("gemini-3.8-flash", { tier: "heavy", prompt: "hi", timeoutMs: 250 }, { apiKey: "AIzaFAKE_TIMEOUT_TEST" }),
    (err: unknown) =>
      err instanceof ModelUnavailableError &&
      err.temporary === true &&
      /timeout after 250ms/i.test(err.message)
  );
  assert.equal(fetchCalls, 1, "Timeout must not retry the same stalled model");
  assert.ok(Date.now() - t0 < 1000, "Timeout must fail fast without retry sleep");

  // 2) Timeout while reading response JSON body surfaces as ModelUnavailableError (not empty response)
  fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      status: 200,
      async json() {
        const err = new Error("The operation was aborted due to timeout");
        err.name = "TimeoutError";
        throw err;
      },
    } as unknown as Response;
  };
  await assert.rejects(
    () => geminiProvider.generate("gemini-3.8-flash", { tier: "heavy", prompt: "hi", timeoutMs: 250 }, { apiKey: "AIzaFAKE_TIMEOUT_TEST" }),
    (err: unknown) =>
      err instanceof ModelUnavailableError &&
      err.temporary === true &&
      /timeout while reading response/i.test(err.message)
  );
  assert.equal(fetchCalls, 1);

  // 3) Transient HTTP 503 still gets one retry and succeeds if second attempt recovers
  fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) {
      return {
        ok: false,
        status: 503,
        async json() {
          return { error: { status: "UNAVAILABLE", message: "overloaded" } };
        },
      } as unknown as Response;
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          candidates: [{ content: { parts: [{ text: "recovered" }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
        };
      },
    } as unknown as Response;
  };
  const recovered = await geminiProvider.generate("gemini-3.8-flash", { tier: "heavy", prompt: "hi" }, { apiKey: "AIzaFAKE_TIMEOUT_TEST" });
  assert.equal(fetchCalls, 2);
  assert.equal(recovered.text, "recovered");

  // 4) Non-JSON 502 error body still retries cleanly without crashing
  fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) {
      return {
        ok: false,
        status: 502,
        async json() {
          throw new SyntaxError("Unexpected token <");
        },
      } as unknown as Response;
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return { candidates: [{ content: { parts: [{ text: "ok-after-502" }] } }] };
      },
    } as unknown as Response;
  };
  const after502 = await geminiProvider.generate("gemini-3.8-flash", { tier: "heavy", prompt: "hi" }, { apiKey: "AIzaFAKE_TIMEOUT_TEST" });
  assert.equal(fetchCalls, 2);
  assert.equal(after502.text, "ok-after-502");
  fetchTrap.reinstall();

  // 5) askAiWithFallback deprioritizes a timed-out model for 60s, preferring healthy fallback,
  //    and still falls back to cooling models if all models are in cooldown.
  clearTransientCooldownsForTest();
  let fakeNow = 1_000_000;
  const attempted: string[] = [];
  let failPrimary = true;
  const models: GeminiModel[] = [
    { id: "gemini-3.8-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
    { id: "gemini-3.6-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
  ];
  const fakeProvider: AiProvider = {
    name: "fake-timeout",
    async generate(modelId) {
      attempted.push(modelId);
      if (modelId === "gemini-3.8-flash" && failPrimary) {
        throw new ModelUnavailableError("gemini-3.8-flash: timeout after 20000ms", true);
      }
      return { text: `answered by ${modelId}` };
    },
  };

  // First call tries primary, times out, fails over immediately to secondary.
  const r1 = await askAiWithFallback(
    { tier: "heavy", prompt: "test 1" },
    { provider: fakeProvider, models, now: () => fakeNow }
  );
  assert.equal(r1.modelId, "gemini-3.6-flash");
  assert.deepEqual(attempted, ["gemini-3.8-flash", "gemini-3.6-flash"]);

  // Second call within cooldown skips straight to healthy secondary.
  attempted.length = 0;
  fakeNow += 10_000;
  const r2 = await askAiWithFallback(
    { tier: "heavy", prompt: "test 2" },
    { provider: fakeProvider, models, now: () => fakeNow }
  );
  assert.equal(r2.modelId, "gemini-3.6-flash");
  assert.deepEqual(attempted, ["gemini-3.6-flash"]);

  // If only the cooling model is passed, it is still attempted rather than falsely throwing.
  attempted.length = 0;
  failPrimary = false;
  const r3 = await askAiWithFallback(
    { tier: "heavy", prompt: "test 3" },
    { provider: fakeProvider, models: [models[0]!], now: () => fakeNow }
  );
  assert.equal(r3.modelId, "gemini-3.8-flash");
  assert.deepEqual(attempted, ["gemini-3.8-flash"]);

  // After success, primary's cooldown is cleared so it is first again immediately.
  attempted.length = 0;
  const r4 = await askAiWithFallback(
    { tier: "heavy", prompt: "test 4" },
    { provider: fakeProvider, models, now: () => fakeNow }
  );
  assert.equal(r4.modelId, "gemini-3.8-flash");
  assert.deepEqual(attempted, ["gemini-3.8-flash"]);

  // After cooldown elapses naturally, primary is retried first again.
  failPrimary = true;
  await askAiWithFallback(
    { tier: "heavy", prompt: "test 5" },
    { provider: fakeProvider, models, now: () => fakeNow }
  );
  attempted.length = 0;
  failPrimary = false;
  fakeNow += TRANSIENT_COOLDOWN_MS + 1;
  const r6 = await askAiWithFallback(
    { tier: "heavy", prompt: "test 6" },
    { provider: fakeProvider, models, now: () => fakeNow }
  );
  assert.equal(r6.modelId, "gemini-3.8-flash");
  assert.deepEqual(attempted, ["gemini-3.8-flash"]);

  // 6) Multi-key Gemini HTTP 503 UNAVAILABLE fails over to the next healthy model immediately
  //    without retrying the remaining key slots or penalizing healthy key slots.
  clearTransientCooldownsForTest();
  clearGeminiKeyHealthForTest();
  const seenCalls: Array<{ modelId: string; keySlot?: string }> = [];
  const fourKeys: GeminiKeySlot[] = [
    { slot: "gemini-key-1", envName: "GEMINI_API_KEY_1", apiKey: "AIzaFAKE1", quotaPool: "pool-1", configured: true },
    { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "AIzaFAKE2", quotaPool: "pool-2", configured: true },
    { slot: "gemini-key-3", envName: "GEMINI_API_KEY_3", apiKey: "AIzaFAKE3", quotaPool: "pool-3", configured: true },
    { slot: "gemini-key-4", envName: "GEMINI_API_KEY_4", apiKey: "AIzaFAKE4", quotaPool: "pool-4", configured: true },
  ];
  const regModels: RegisteredModel[] = [
    getRegisteredModel("gemini-3.8-flash")!,
    getRegisteredModel("gemini-3.6-flash")!,
  ];
  const multiKeyProvider: AiProvider = {
    name: "gemini",
    async generate(modelId, _req, context) {
      seenCalls.push({ modelId, keySlot: context?.keySlot });
      if (modelId === "gemini-3.8-flash") {
        throw new ModelUnavailableError("gemini-3.8-flash: HTTP 503 UNAVAILABLE", true, { statusCode: 503 });
      }
      return { text: `ok-from-${modelId}-${context?.keySlot}` };
    },
  };
  const r503 = await orchestrateAiRequest(
    { tier: "heavy", task: "conversation", prompt: "test 503 failover" },
    {
      providers: { gemini: multiKeyProvider },
      registeredModels: regModels,
      geminiKeys: fourKeys,
      usage: [],
      recordUsage: false,
      now: () => fakeNow,
    }
  );
  assert.equal(r503.modelId, "gemini-3.6-flash");
  assert.equal(r503.keySlot, "gemini-key-1");
  assert.deepEqual(seenCalls, [
    { modelId: "gemini-3.8-flash", keySlot: "gemini-key-1" },
    { modelId: "gemini-3.6-flash", keySlot: "gemini-key-1" },
  ]);
  const key1Snap = getGeminiKeyHealthSnapshots(fakeNow).find((s) => s.slot === "gemini-key-1");
  assert.equal(key1Snap?.requestsFailed ?? 0, 0, "503 model outage must not penalize healthy key slot");

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log("PASS 6 Gemini timeout, 503 model-failover, & transient-cooldown checks (0 outbound HTTP requests)");
} finally {
  clearTransientCooldownsForTest();
  clearGeminiKeyHealthForTest();
  fetchTrap.restore();
}
