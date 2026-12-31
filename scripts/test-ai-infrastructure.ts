import assert from "node:assert/strict";
import Fastify from "fastify";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";
import type { AiProvider } from "../src/ai/ai-provider.js";
import type { GeminiKeySlot } from "../src/ai/gemini-keys.js";
import type { RegisteredModel } from "../src/ai/model-registry.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-ai-infrastructure");

const [
  {
    ModelAuthError,
    ModelQuotaExhaustedError,
    ModelRateLimitedError,
    ModelUnavailableError,
    parseRetryAfterMs,
  },
  {
    clearGeminiKeyHealthForTest,
    getEligibleGeminiKeys,
    getGeminiKeyHealthSnapshots,
    recordGeminiKeyAuthError,
    recordGeminiKeyRateLimit,
    recordGeminiKeySuccess,
    setGeminiKeysForTest,
  },
  { geminiProvider },
  {
    MODEL_REGISTRY,
    getOrchestratedCandidates,
    getRegisteredModel,
    isModelAllowedByPolicy,
  },
  { openRouterProvider },
  {
    AllModelsUnavailableError,
    clearTransientCooldownsForTest,
    orchestrateAiRequest,
  },
  {
    clearMemoryUsageForTest,
    getRecentMemoryUsage,
    recordAiUsageEntry,
  },
  {
    LANGUAGE_INTERPRETATION_SCHEMA_VERSION,
    interpretationToResolvedIntent,
    languageInterpretationSchema,
  },
  { resolvedIntentSchema },
  { registerPlaygroundRoutes },
  { handleConversationMessage },
  { config },
] = await Promise.all([
  import("../src/ai/ai-provider.js"),
  import("../src/ai/gemini-keys.js"),
  import("../src/ai/gemini-provider.js"),
  import("../src/ai/model-registry.js"),
  import("../src/ai/openrouter-provider.js"),
  import("../src/ai/orchestrator.js"),
  import("../src/ai/usage-ledger.js"),
  import("../src/ai/language-understanding.js"),
  import("../src/intelligence/interaction/intent-contract.js"),
  import("../src/playground/playground-routes.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/config.js"),
]);

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  console.log(`PASS ${name}`);
  passed += 1;
}

function restoreFetch() {
  fetchTrap.reinstall();
}

async function run() {
  await check("Model registry includes Gemini 3.5/3.6/3.8, Hydrogen, Helium, and OpenRouter tiers", () => {
    const ids = new Set(MODEL_REGISTRY.map((m) => m.id));
    for (const expected of [
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3.5-flash",
      "gemini-helium",
      "gemini-3.6-flash",
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
      "google/gemma-4-31b-it:free",
      "openrouter/free",
      "openai/gpt-4o-mini",
    ]) {
      assert.ok(ids.has(expected), `missing model ${expected}`);
    }
    assert.equal(getRegisteredModel("gemini-3.1-flash-lite")?.lifecycle, "deprecated");
    assert.equal(getRegisteredModel("gemini-4-hydrogen")?.costTier, "free");
    assert.equal(getRegisteredModel("gemini-helium")?.costTier, "free");
    assert.equal(getRegisteredModel("openai/gpt-4o-mini")?.costTier, "paid");

    const paidBlocked = isModelAllowedByPolicy(getRegisteredModel("openai/gpt-4o-mini")!, {
      allowPaid: false,
    });
    assert.equal(paidBlocked.allowed, false);

    // Fail closed: request allowPaid=true cannot override AI_ALLOW_PAID_MODELS=false
    const paidBlockedWhenEnvOff = isModelAllowedByPolicy(getRegisteredModel("openai/gpt-4o-mini")!, {
      allowPaid: true,
    });
    assert.equal(paidBlockedWhenEnvOff.allowed, false);

    const prevAllowPaid = config.AI_ALLOW_PAID_MODELS;
    const prevCap = config.AI_MAX_DAILY_COST_USD;
    (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
    (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 100;
    try {
      const paidStillBlocked = isModelAllowedByPolicy(getRegisteredModel("openai/gpt-4o-mini")!, {
        allowPaid: true,
      });
      assert.equal(paidStillBlocked.allowed, false, "OpenRouter paid models must NEVER be allowed");
      assert.match(paidStillBlocked.reason ?? "", /free-only|prohibit/i);
    } finally {
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllowPaid;
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = prevCap;
    }

    const unknownModel: RegisteredModel = {
      ...getRegisteredModel("gemini-3.5-flash")!,
      id: "vendor/unknown-price-model",
      costTier: "unknown",
    };
    assert.equal(isModelAllowedByPolicy(unknownModel, { allowPaid: false }).allowed, false);

    assert.deepEqual(config.AI_ALLOWED_PROVIDERS_LIST, ["gemini", "openrouter"]);
    for (const model of MODEL_REGISTRY) {
      if (model.provider === "openrouter" && model.costTier === "paid") {
        assert.ok(
          !config.AI_ALLOWED_MODELS_LIST.includes(model.id.toLowerCase()),
          `paid OpenRouter model ${model.id} must NOT appear in src/ai/ai-policy.ts`
        );
      } else {
        assert.ok(
          config.AI_ALLOWED_MODELS_LIST.includes(model.id.toLowerCase()),
          `free model ${model.id} missing from src/ai/ai-policy.ts`
        );
      }
    }

    const freeOrder = getOrchestratedCandidates({ tier: "routine", allowPaid: false });
    assert.ok(freeOrder.candidates.every((m) => m.costTier === "free"));
  });

  await check("Retry-After header parser handles delta seconds, HTTP dates, and clamps absurd values", () => {
    const now = Date.UTC(2026, 11, 28, 12, 0, 0);
    assert.equal(parseRetryAfterMs("30", now), 30_000);
    assert.equal(parseRetryAfterMs("0", now), null);
    assert.equal(parseRetryAfterMs("999999", now), 24 * 60 * 60 * 1000);
    const futureDate = new Date(now + 12_000).toUTCString();
    assert.equal(parseRetryAfterMs(futureDate, now), 12_000);
    assert.equal(parseRetryAfterMs("invalid", now), null);
  });

  await check("Gemini 4-key slot manager handles quota pools, Retry-After cooldowns, and auth quarantine", () => {
    clearGeminiKeyHealthForTest();
    const t0 = 1_000_000;
    const keys: GeminiKeySlot[] = [
      { slot: "gemini-key-1", envName: "GEMINI_API_KEY_1", apiKey: "AIzaFAKEKEYONE111111111", quotaPool: "pool-a", configured: true },
      { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "AIzaFAKEKEYTWO222222222", quotaPool: "pool-a", configured: true },
      { slot: "gemini-key-3", envName: "GEMINI_API_KEY_3", apiKey: "AIzaFAKEKEYTHREE3333333", quotaPool: "pool-b", configured: true },
      { slot: "gemini-key-4", envName: "GEMINI_API_KEY_4", apiKey: "AIzaFAKEKEYFOUR44444444", quotaPool: "pool-c", configured: true },
    ];
    setGeminiKeysForTest(keys);
    try {
      // Quarantine key 1 with auth error — must NEVER reappear even after short cooldown
      recordGeminiKeyAuthError("gemini-key-1", "invalid key AIzaFAKEKEYONE111111111", t0);
      const afterAuth = getEligibleGeminiKeys({ modelId: "gemini-4-hydrogen", nowMs: t0 + 60_000 });
      assert.deepEqual(afterAuth.map((k) => k.slot), ["gemini-key-2", "gemini-key-3", "gemini-key-4"]);

      // Rate limit key 2 with Retry-After 15s
      recordGeminiKeyRateLimit({
        slot: "gemini-key-2",
        modelId: "gemini-4-hydrogen",
        isQuotaExhausted: false,
        retryAfterMs: 15_000,
        nowMs: t0,
      });
      const duringCooldown = getEligibleGeminiKeys({ modelId: "gemini-4-hydrogen", nowMs: t0 + 5_000 });
      assert.deepEqual(duringCooldown.map((k) => k.slot), ["gemini-key-3", "gemini-key-4"]);

      const afterCooldown = getEligibleGeminiKeys({ modelId: "gemini-4-hydrogen", nowMs: t0 + 20_000 });
      assert.deepEqual(afterCooldown.map((k) => k.slot), ["gemini-key-2", "gemini-key-3", "gemini-key-4"]);

      // Ensure raw API key values never appear in health snapshots
      recordGeminiKeySuccess("gemini-key-3", "gemini-4-hydrogen", t0);
      const snapJson = JSON.stringify(getGeminiKeyHealthSnapshots(t0));
      assert.ok(!snapJson.includes("AIzaFAKEKEY"), "raw API key leaked in health snapshot");
    } finally {
      setGeminiKeysForTest(null);
      clearGeminiKeyHealthForTest();
    }
  });

  await check("Gemini adapter omits deprecated temperature/top_p, classifies auth/quota/rate errors, and redacts secrets", async () => {
    try {
      const secret = "AIzaSECRET_TEST_TOKEN_987654";
      let capturedUrl = "";
      let capturedBody = "";
      globalThis.fetch = async (input, init) => {
        capturedUrl = String(input);
        capturedBody = String(init?.body ?? "");
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "ok-hydrogen" }] }, finishReason: "STOP" }],
            usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4, totalTokenCount: 16 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      };
      const ok = await geminiProvider.generate(
        "gemini-4-hydrogen",
        { tier: "heavy", prompt: "Ping", expectJson: true, timeoutMs: 5000 },
        { apiKey: secret, keySlot: "gemini-key-1" }
      );
      assert.equal(ok.text, "ok-hydrogen");
      assert.ok(capturedUrl.includes("/models/gemini-4-hydrogen:generateContent"));
      assert.ok(!capturedBody.includes("temperature"), "must not send deprecated temperature");
      assert.ok(!capturedBody.includes("top_p"), "must not send deprecated top_p");
      assert.ok(!capturedBody.includes("topP"), "must not send deprecated topP");
      assert.equal(ok.inputTokens, 12);
      assert.equal(ok.outputTokens, 4);

      // 400 API_KEY_INVALID -> ModelAuthError with secret redacted
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ error: { status: "INVALID_ARGUMENT", message: `API key ${secret} not valid. API_KEY_INVALID` } }),
          { status: 400 }
        );
      await assert.rejects(
        () => geminiProvider.generate("gemini-helium", { tier: "routine", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelAuthError && !err.message.includes(secret)
      );

      // 429 daily quota -> ModelQuotaExhaustedError with Retry-After
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ error: { message: "PerDay quota exceeded for billing plan" } }),
          { status: 429, headers: { "Retry-After": "45" } }
        );
      await assert.rejects(
        () => geminiProvider.generate("gemini-3.6-flash", { tier: "heavy", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelQuotaExhaustedError && err.retryAfterMs === 45_000
      );

      // 429 transient RPM -> ModelRateLimitedError (not quota exhausted)
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ error: { message: "Too many requests per minute" } }),
          { status: 429, headers: { "Retry-After": "10" } }
        );
      await assert.rejects(
        () => geminiProvider.generate("gemini-3.5-flash", { tier: "routine", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelRateLimitedError && !(err instanceof ModelQuotaExhaustedError) && err.retryAfterMs === 10_000
      );

      // Timeout -> single fetch call, fast-failover ModelUnavailableError(timedOut=true)
      let timeoutCalls = 0;
      globalThis.fetch = async (_url, init) => {
        timeoutCalls += 1;
        return new Promise((_resolve, reject) => {
          const timer = setTimeout(() => {
            reject(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
          }, 500);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        });
      };
      await assert.rejects(
        () => geminiProvider.generate("gemini-3.8-flash", { tier: "heavy", prompt: "slow", timeoutMs: 25 }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelUnavailableError && err.timedOut === true && err.temporary === true
      );
      assert.equal(timeoutCalls, 1, "timeout must not retry the same model");
    } finally {
      restoreFetch();
    }
  });

  await check("OpenRouter adapter enforces $0 max_price backup failover, metadata.raw diagnostics, rate headers, and error mapping", async () => {
    try {
      const secret = "sk-or-v1-FAKE_OPENROUTER_KEY_XYZ";
      let capturedBody: Record<string, unknown> = {};
      globalThis.fetch = async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            model: "google/gemma-4-31b-it:free",
            choices: [{ message: { content: "{\"ok\":true}" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25, cost: 0 },
          }),
          { status: 200 }
        );
      };
      const reply = await openRouterProvider.generate(
        "google/gemma-4-31b-it:free",
        { tier: "routine", prompt: "JSON please", expectJson: true, allowPaid: false, timeoutMs: 5000 },
        { apiKey: secret }
      );
      assert.equal(reply.actualModelId, "google/gemma-4-31b-it:free");
      assert.equal(reply.estimatedCostUsd, 0);
      assert.deepEqual(capturedBody.provider, {
        allow_fallbacks: true,
        max_price: { prompt: 0, completion: 0 },
        require_parameters: true,
      });
      assert.deepEqual(capturedBody.response_format, { type: "json_object" });

      // Dynamic openrouter/free omits require_parameters when no jsonSchema is given so free hosts aren't starved
      await openRouterProvider.generate(
        "openrouter/free",
        { tier: "routine", prompt: "JSON please", expectJson: true, allowPaid: false, timeoutMs: 5000 },
        { apiKey: secret }
      );
      assert.deepEqual(capturedBody.provider, {
        allow_fallbacks: true,
        max_price: { prompt: 0, completion: 0 },
      });

      // 429 "Provider returned error" extracts metadata.provider_name + metadata.raw + x-ratelimit-reset
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 429,
              message: "Provider returned error",
              metadata: {
                provider_name: "Google AI Studio",
                raw: JSON.stringify({ error: { message: `Upstream busy for ${secret}` } }),
              },
            },
          }),
          { status: 429, headers: { "x-ratelimit-reset": "12" } }
        );
      await assert.rejects(
        () => openRouterProvider.generate("google/gemma-4-31b-it:free", { tier: "routine", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) =>
          err instanceof ModelRateLimitedError &&
          !(err instanceof ModelQuotaExhaustedError) &&
          err.retryAfterMs === 12_000 &&
          err.message.includes("Google AI Studio") &&
          err.message.includes("Upstream busy") &&
          !err.message.includes(secret)
      );

      // 429 with free-models-per-day hidden inside metadata.raw -> ModelQuotaExhaustedError
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 429,
              message: "Provider returned error",
              metadata: { raw: "Rate limit exceeded: free-models-per-day" },
            },
          }),
          { status: 429 }
        );
      await assert.rejects(
        () => openRouterProvider.generate("z-ai/glm-5.3:free", { tier: "routine", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelQuotaExhaustedError
      );

      // 400 on specific model maps to ModelUnavailableError so orchestrator fails over cleanly
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: { message: "json_object not supported here" } }), { status: 400 });
      await assert.rejects(
        () => openRouterProvider.generate("z-ai/glm-5.3:free", { tier: "routine", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelUnavailableError && err.statusCode === 400
      );

      // 402 on a verified-free OpenRouter model -> ModelQuotaExhaustedError;
      // paid OpenRouter model remains unconditionally rejected even with paid env flags enabled.
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: { message: "Insufficient credits" } }), { status: 402 });
      await assert.rejects(
        () => openRouterProvider.generate("z-ai/glm-5.3:free", { tier: "routine", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelQuotaExhaustedError
      );
      const prevAllowPaid402 = config.AI_ALLOW_PAID_MODELS;
      const prevCap402 = config.AI_MAX_DAILY_COST_USD;
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 100;
      try {
        await assert.rejects(
          () => openRouterProvider.generate("openai/gpt-4o-mini", { tier: "routine", prompt: "hi", allowPaid: true }, { apiKey: secret }),
          (err: unknown) => err instanceof Error && err.name === "PaidModelBlockedError"
        );
      } finally {
        (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllowPaid402;
        (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = prevCap402;
      }

      // 401 -> ModelAuthError with secret redacted
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: { message: `Bad auth ${secret}` } }), { status: 401 });
      await assert.rejects(
        () => openRouterProvider.generate("openrouter/free", { tier: "routine", prompt: "hi" }, { apiKey: secret }),
        (err: unknown) => err instanceof ModelAuthError && !err.message.includes(secret)
      );
    } finally {
      restoreFetch();
    }
  });

  await check("Orchestrator cools down rate-limited OpenRouter models in memory and short-circuits account-level free quota/auth", async () => {
    clearGeminiKeyHealthForTest();
    clearTransientCooldownsForTest();
    clearMemoryUsageForTest();

    const freeA = getRegisteredModel("z-ai/glm-5.3:free")!;
    const freeB = getRegisteredModel("google/gemma-4-31b-it:free")!;
    const paidModel = getRegisteredModel("openai/gpt-4o-mini")!;

    // 1. Upstream 429 on freeA cools down freeA in memory and immediately succeeds on freeB; next call prefers freeB!
    const callOrder: string[] = [];
    const upstreamRateLimitProvider: AiProvider = {
      name: "openrouter",
      async generate(modelId) {
        callOrder.push(modelId);
        if (modelId === freeA.id && callOrder.filter((m) => m === freeA.id).length === 1) {
          throw new ModelRateLimitedError("z-ai/glm-5.3:free: Provider returned error", 15_000);
        }
        return { text: `ok-from-${modelId}`, actualModelId: modelId, estimatedCostUsd: 0 };
      },
    };
    const r1 = await orchestrateAiRequest(
      { tier: "routine", task: "conversation", prompt: "hi" },
      { registeredModels: [freeA, freeB], providers: { openrouter: upstreamRateLimitProvider }, usage: [], recordUsage: false }
    );
    assert.equal(r1.modelId, freeB.id);
    const r2 = await orchestrateAiRequest(
      { tier: "routine", task: "conversation", prompt: "hi again" },
      { registeredModels: [freeA, freeB], providers: { openrouter: upstreamRateLimitProvider }, usage: [], recordUsage: false }
    );
    assert.equal(r2.modelId, freeB.id);
    assert.deepEqual(callOrder, [freeA.id, freeB.id, freeB.id]);

    // 2. Account-wide free-models-per-day short-circuits remaining free OpenRouter models and NEVER falls back to paid OpenRouter
    clearTransientCooldownsForTest();
    const quotaCalls: string[] = [];
    const freeQuotaProvider: AiProvider = {
      name: "openrouter",
      async generate(modelId) {
        quotaCalls.push(modelId);
        if (modelId.endsWith(":free")) {
          throw new ModelQuotaExhaustedError(`${modelId}: Rate limit exceeded: free-models-per-day`);
        }
        return { text: "paid-must-not-run", actualModelId: modelId, estimatedCostUsd: 0.0001 };
      },
    };
    const prevAllowPaidQuota = config.AI_ALLOW_PAID_MODELS;
    const prevCap = config.AI_MAX_DAILY_COST_USD;
    (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
    (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 100;
    try {
      await assert.rejects(
        () =>
          orchestrateAiRequest(
            { tier: "routine", task: "conversation", prompt: "hi", allowPaid: true },
            { registeredModels: [freeA, freeB, paidModel], providers: { openrouter: freeQuotaProvider }, usage: [], recordUsage: false }
          ),
        (err: unknown) => err instanceof AllModelsUnavailableError
      );
      assert.deepEqual(quotaCalls, [freeA.id], "must short-circuit remaining free models and NEVER call paid OpenRouter");
    } finally {
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllowPaidQuota;
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = prevCap;
      clearTransientCooldownsForTest();
    }
  });

  await check("Orchestrator deduplicates exhausted quota pools and blocks paid fallback unless explicitly allowed", async () => {
    clearGeminiKeyHealthForTest();
    clearTransientCooldownsForTest();
    clearMemoryUsageForTest();

    const freeModel = getRegisteredModel("gemini-3.5-flash-lite")!;
    const paidModel = getRegisteredModel("openai/gpt-4o-mini")!;
    const sharedKeys: GeminiKeySlot[] = [
      { slot: "gemini-key-1", envName: "GEMINI_API_KEY_1", apiKey: "AIzaPOOLKEY1111111111", quotaPool: "shared-proj", configured: true },
      { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "AIzaPOOLKEY2222222222", quotaPool: "shared-proj", configured: true },
      { slot: "gemini-key-3", envName: "GEMINI_API_KEY_3", apiKey: "AIzaPOOLKEY3333333333", quotaPool: "other-proj", configured: true },
    ];

    const calledSlots: string[] = [];
    const geminiMock: AiProvider = {
      name: "gemini",
      async generate(_modelId, _req, ctx) {
        calledSlots.push(ctx?.keySlot ?? "none");
        if (ctx?.keySlot === "gemini-key-1") {
          throw new ModelQuotaExhaustedError("daily quota exhausted", 60_000);
        }
        return { text: "from-key-3", actualModelId: "gemini-3.5-flash-lite", inputTokens: 10, outputTokens: 2 };
      },
    };
    const res = await orchestrateAiRequest(
      { tier: "routine", task: "conversation", prompt: "hello" },
      { registeredModels: [freeModel], geminiKeys: sharedKeys, providers: { gemini: geminiMock } }
    );
    // Key 2 shares 'shared-proj' with key 1, so orchestrator MUST skip key 2 and jump directly to key 3!
    assert.deepEqual(calledSlots, ["gemini-key-1", "gemini-key-3"]);
    assert.equal(res.keySlot, "gemini-key-3");
    assert.equal(res.text, "from-key-3");
    assert.ok(getRecentMemoryUsage(5).some((e) => e.status === "ok" && e.keySlot === "gemini-key-3"));

    // Paid fallback blocked when allowPaid=false
    clearGeminiKeyHealthForTest();
    const alwaysExhaustedGemini: AiProvider = {
      name: "gemini",
      async generate() {
        throw new ModelQuotaExhaustedError("daily quota exhausted", 60_000);
      },
    };
    let paidCalled = false;
    const paidOpenRouter: AiProvider = {
      name: "openrouter",
      async generate() {
        paidCalled = true;
        return { text: "paid-answer", actualModelId: "openai/gpt-4o-mini", inputTokens: 100, outputTokens: 50, estimatedCostUsd: 0.0005 };
      },
    };
    await assert.rejects(
      () =>
        orchestrateAiRequest(
          { tier: "routine", task: "conversation", prompt: "hello", allowPaid: false },
          {
            registeredModels: [freeModel, paidModel],
            geminiKeys: [sharedKeys[0]],
            providers: { gemini: alwaysExhaustedGemini, openrouter: paidOpenRouter },
          }
        ),
      (err: unknown) => err instanceof AllModelsUnavailableError
    );
    assert.equal(paidCalled, false, "must NEVER silently route to paid model");

    // Paid OpenRouter fallback remains unconditionally blocked even when AI_ALLOW_PAID_MODELS=true & AI_MAX_DAILY_COST_USD > 0
    clearGeminiKeyHealthForTest();
    const prevAllowPaid = config.AI_ALLOW_PAID_MODELS;
    const prevCap = config.AI_MAX_DAILY_COST_USD;
    (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
    (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 100;
    try {
      await assert.rejects(
        () =>
          orchestrateAiRequest(
            { tier: "routine", task: "conversation", prompt: "hello", allowPaid: true },
            {
              registeredModels: [freeModel, paidModel],
              geminiKeys: [sharedKeys[0]],
              providers: { gemini: alwaysExhaustedGemini, openrouter: paidOpenRouter },
            }
          ),
        (err: unknown) => err instanceof AllModelsUnavailableError
      );
      assert.equal(paidCalled, false, "paid OpenRouter model must NEVER be invoked regardless of env flags or spend cap");

      // Record spend entry to confirm helper still operates cleanly in memory
      await recordAiUsageEntry({
        provider: "openrouter",
        requestedModelId: "openai/gpt-4o-mini",
        actualModelId: null,
        keySlot: "openrouter-key-1",
        quotaPool: "openrouter-default",
        task: "conversation",
        costTier: "paid",
        status: "blocked_paid",
        latencyMs: 0,
        estimatedCostUsd: 0,
      });
    } finally {
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllowPaid;
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = prevCap;
      clearGeminiKeyHealthForTest();
      clearTransientCooldownsForTest();
      clearMemoryUsageForTest();
    }
  });

  await check("AI-first v2 schema handles all 8 user examples safely (negation, explanatory, preservation, overlap, multi-target)", () => {
    assert.equal(LANGUAGE_INTERPRETATION_SCHEMA_VERSION, "language-interpretation-v2");
    const base = {
      interpretedText: "test",
      normalizedText: "test",
      communicativePurpose: "request_action" as const,
      confidence: 0.95,
      requiresClarification: false,
      entities: {},
      parameters: {},
      contextReferences: [],
      ambiguities: [],
      reasoningSummary: "test",
    };

    // 1. Keep reminder 1. Cancel reminder 2.
    const ex1 = languageInterpretationSchema.parse({
      ...base,
      originalText: "Keep reminder 1. Cancel reminder 2.",
      intent: "CANCEL_REMINDER",
      requestedAction: "cancel_reminder",
      targets: [{ kind: "reminder", position: 2 }],
      excludedTargets: [{ kind: "reminder", position: 1 }],
      preservationNotes: ["keep reminder 1"],
      parameters: { reminderPosition: 2 },
    });
    const r1 = interpretationToResolvedIntent(ex1, "test");
    assert.equal(r1.intent, "CANCEL_REMINDER");
    assert.equal(r1.needsClarification, false);
    assert.equal(r1.reminderReference?.position, 2);

    // 2. Don't touch the first reminder, but remove the second. (fails closed to clarification by deterministic safety guard)
    const ex2 = languageInterpretationSchema.parse({
      ...base,
      originalText: "Don't touch the first reminder, but remove the second.",
      intent: "CANCEL_REMINDER",
      requestedAction: "cancel_reminder",
      targets: [{ kind: "reminder", position: 2 }],
      excludedTargets: [{ kind: "reminder", position: 1 }],
      parameters: { reminderPosition: 2 },
    });
    const r2 = interpretationToResolvedIntent(ex2, "test");
    assert.equal(r2.intent, "GENERAL_CONVERSATION");
    assert.equal(r2.needsClarification, true);

    // 3. Keep reminders 1 and 3, cancel reminder 2.
    const ex3 = languageInterpretationSchema.parse({
      ...base,
      originalText: "Keep reminders 1 and 3, cancel reminder 2.",
      intent: "CANCEL_REMINDER",
      requestedAction: "cancel_reminder",
      targets: [{ kind: "reminder", position: 2 }],
      excludedTargets: [
        { kind: "reminder", position: 1 },
        { kind: "reminder", position: 3 },
      ],
      parameters: { reminderPosition: 2 },
    });
    const r3 = interpretationToResolvedIntent(ex3, "test");
    assert.equal(r3.intent, "CANCEL_REMINDER");
    assert.equal(r3.reminderReference?.position, 2);

    // 4. Leave the other reminders alone. Only cancel the one about my meeting. (fails closed to clarification by deterministic safety guard)
    const ex4 = languageInterpretationSchema.parse({
      ...base,
      originalText: "Leave the other reminders alone. Only cancel the one about my meeting.",
      intent: "CANCEL_REMINDER",
      requestedAction: "cancel_reminder",
      targets: [{ kind: "reminder", query: "meeting" }],
      excludedTargets: [{ kind: "reminder", label: "other reminders" }],
      parameters: { reminderQuery: "meeting" },
    });
    const r4 = interpretationToResolvedIntent(ex4, "test");
    assert.equal(r4.intent, "GENERAL_CONVERSATION");
    assert.equal(r4.needsClarification, true);

    // 5. I changed my mind. Don't cancel that reminder.
    const ex5 = languageInterpretationSchema.parse({
      ...base,
      originalText: "I changed my mind. Don't cancel that reminder.",
      intent: "CANCEL_REMINDER",
      isNegated: true,
      negatedAction: "cancel_reminder",
    });
    const r5 = interpretationToResolvedIntent(ex5, "test");
    assert.equal(r5.intent, "GENERAL_CONVERSATION");

    // 6. What does cancelling a reminder do?
    const ex6 = languageInterpretationSchema.parse({
      ...base,
      originalText: "What does cancelling a reminder do?",
      intent: "CANCEL_REMINDER",
      communicativePurpose: "ask_question",
      isExplanatoryQuestion: true,
    });
    const r6 = interpretationToResolvedIntent(ex6, "test");
    assert.equal(r6.intent, "GENERAL_CONVERSATION");

    // 7. Explain how deleting documents works.
    const ex7 = languageInterpretationSchema.parse({
      ...base,
      originalText: "Explain how deleting documents works.",
      intent: "DELETE_DOCUMENT",
      communicativePurpose: "ask_question",
      isExplanatoryQuestion: true,
    });
    const r7 = interpretationToResolvedIntent(ex7, "test");
    assert.equal(r7.intent, "GENERAL_CONVERSATION");

    // 8. Cancel the reminder we discussed earlier.
    const ex8 = languageInterpretationSchema.parse({
      ...base,
      originalText: "Cancel the reminder we discussed earlier.",
      intent: "CANCEL_REMINDER",
      targets: [{ kind: "reminder", refersToPrevious: true }],
      contextReferences: [{ kind: "reminder", position: null, refersToPrevious: true }],
    });
    const r8 = interpretationToResolvedIntent(ex8, "test");
    assert.equal(r8.intent, "CANCEL_REMINDER");
    assert.equal(r8.reminderReference?.refersToPrevious, true);

    // Extra safety: overlapping target + excludedTarget fails closed
    const overlap = languageInterpretationSchema.parse({
      ...base,
      originalText: "Wait about reminder 2",
      intent: "CANCEL_REMINDER",
      targets: [{ kind: "reminder", position: 2 }],
      excludedTargets: [{ kind: "reminder", position: 2 }],
      parameters: { reminderPosition: 2 },
    });
    const rOverlap = interpretationToResolvedIntent(overlap, "test");
    assert.equal(rOverlap.needsClarification, true);

    // Extra safety: multiple destructive targets fails closed to clarification
    const multi = languageInterpretationSchema.parse({
      ...base,
      originalText: "Cancel reminder 1 and reminder 2",
      intent: "CANCEL_REMINDER",
      targets: [
        { kind: "reminder", position: 1 },
        { kind: "reminder", position: 2 },
      ],
      parameters: { reminderPosition: 1 },
    });
    const rMulti = interpretationToResolvedIntent(multi, "test");
    assert.equal(rMulti.needsClarification, true);
  });

  await check("Internal playground Fastify plugin enforces fail-closed auth and serves UI, catalogue, and usage when authorized", async () => {
    const app = Fastify();
    await registerPlaygroundRoutes(app);
    const prevToken = config.PLAYGROUND_ACCESS_TOKEN;

    try {
      // Unset token MUST fail closed with 503 (never publicly accessible)
      (config as { PLAYGROUND_ACCESS_TOKEN: string }).PLAYGROUND_ACCESS_TOKEN = "";
      const unconfiguredRes = await app.inject({ method: "GET", url: "/playground" });
      assert.equal(unconfiguredRes.statusCode, 503);

      // Configure dummy token for authorized test checks
      const dummyToken = "dummy-playground-token-12345";
      (config as { PLAYGROUND_ACCESS_TOKEN: string }).PLAYGROUND_ACCESS_TOKEN = dummyToken;

      const missingAuth = await app.inject({ method: "GET", url: "/api/playground/catalogue" });
      assert.equal(missingAuth.statusCode, 401);

      const wrongAuth = await app.inject({
        method: "GET",
        url: "/api/playground/catalogue",
        headers: { authorization: "Bearer wrong-token" },
      });
      assert.equal(wrongAuth.statusCode, 401);

      const authHeaders = { authorization: `Bearer ${dummyToken}` };

      const htmlRes = await app.inject({ method: "GET", url: "/playground", headers: authHeaders });
      assert.equal(htmlRes.statusCode, 200);
      assert.match(htmlRes.headers["content-type"] ?? "", /text\/html/);
      assert.match(htmlRes.body, /PIOS Internal AI Playground/i);
      assert.ok(!htmlRes.body.includes(dummyToken), "token must never appear in HTML response");

      const catRes = await app.inject({ method: "GET", url: "/api/playground/catalogue", headers: authHeaders });
      assert.equal(catRes.statusCode, 200);
      const cat = catRes.json();
      assert.ok(cat.models.some((m: { id: string }) => m.id === "gemini-4-hydrogen"));
      assert.ok(cat.models.some((m: { id: string }) => m.id === "gemini-helium"));
      assert.ok(cat.models.some((m: { id: string }) => m.id === "gemini-3.6-flash"));
      assert.ok(cat.models.some((m: { id: string }) => m.id === "gemini-3.8-flash"));
      assert.ok(cat.models.some((m: { id: string }) => m.id === "openrouter/free"));
      assert.equal(cat.policy.defaultTimeoutMs, 30_000);
      assert.match(htmlRes.body, /value="30000"/);
      assert.ok(!catRes.body.includes("AIza"), "no raw Gemini key in catalogue");
      assert.ok(!catRes.body.includes("sk-or-"), "no raw OpenRouter key in catalogue");
      assert.ok(!catRes.body.includes(dummyToken), "token must never appear in catalogue");

      const usageRes = await app.inject({ method: "GET", url: "/api/playground/usage?limit=5", headers: authHeaders });
      assert.equal(usageRes.statusCode, 200);
      assert.ok(Array.isArray(usageRes.json().entries));

      const badRes = await app.inject({
        method: "POST",
        url: "/api/playground/run",
        headers: authHeaders,
        payload: { prompt: "" },
      });
      assert.equal(badRes.statusCode, 400);

      const blockedPaid = await app.inject({
        method: "POST",
        url: "/api/playground/run",
        headers: authHeaders,
        payload: {
          mode: "prompt",
          provider: "openrouter",
          modelId: "openai/gpt-4o-mini",
          allowFallback: false,
          allowPaid: true,
          prompt: "Hello",
        },
      });
      assert.equal(blockedPaid.statusCode, 503);
      assert.match(blockedPaid.json().error ?? "", /paid/i);
    } finally {
      (config as { PLAYGROUND_ACCESS_TOKEN: string }).PLAYGROUND_ACCESS_TOKEN = prevToken;
      await app.close();
    }
  });

  await check("conversation-service prevents duplicate LLM calls after AI-first interpretation ran", async () => {
    let interpretCalls = 0;
    const resolveAllowLlmValues: Array<boolean | undefined> = [];
    await handleConversationMessage(
      { chatId: 4242, messageId: 9001, text: "Hello my friend" },
      {
        contextStore: {
          async get() { return null; },
          async upsert(chatId, patch) {
            return {
              chatId,
              lastBriefId: null,
              lastBriefMessageId: null,
              lastStoryPosition: null,
              lastStoryNewsItemId: null,
              lastStoryTitle: null,
              lastStoryUrl: null,
              lastDocumentId: null,
              lastDocumentFilename: null,
              lastReminderId: null,
              lastReminderTitle: null,
              lastIntent: patch.lastIntent ?? null,
              lastPlaybookId: patch.lastPlaybookId ?? null,
              lastExecutionId: patch.lastExecutionId ?? null,
              lastTopic: patch.lastTopic ?? null,
              lastCategory: null,
              lastUserMessage: patch.lastUserMessage ?? null,
              lastAssistantMessage: patch.lastAssistantMessage ?? null,
              updatedAt: new Date(),
            };
          },
          async loadBriefItems() { return []; },
          async findLatestBriefId() { return null; },
        },
        aiEnabled: true,
        interpretLanguageUnderstanding: async ({ text }) => {
          interpretCalls += 1;
          return {
            interpretation: {
              originalText: text,
              interpretedText: "casual greeting",
              normalizedText: text,
              intent: "GENERAL_CONVERSATION",
              requestedAction: null,
              isNegated: false,
              negatedAction: null,
              isExplanatoryQuestion: false,
              targets: [],
              excludedTargets: [],
              preservationNotes: [],
              entities: {},
              parameters: {},
              contextReferences: [],
              communicativePurpose: "casual_conversation",
              tone: "casual",
              languageStyle: "standard",
              ambiguities: [],
              confidence: 0.95,
              requiresClarification: false,
              suggestedCapability: null,
              suggestedPlaybook: "general-conversation",
              reasoningSummary: "greeting",
            },
            modelId: "gemini-3.5-flash-lite",
            promptVersion: 2,
          };
        },
        resolveIntent: async (_text, options) => {
          resolveAllowLlmValues.push(options?.allowLlm);
          return resolvedIntentSchema.parse({
            intent: "GENERAL_CONVERSATION",
            confidence: 0.95,
            needsClarification: false,
            recommendedPlaybookId: "general-conversation",
            reason: "mock",
            source: "deterministic",
          });
        },
        askAi: async () => ({ text: "Hey there!", modelId: "gemini-3.5-flash-lite", latencyMs: 5 }),
      }
    );
    assert.equal(interpretCalls, 1);
    assert.ok(
      resolveAllowLlmValues.every((v) => v === false),
      `expected resolveIntent allowLlm=false when AI-first already ran, got ${JSON.stringify(resolveAllowLlmValues)}`
    );
  });

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log(`\n${passed} AI infrastructure tests passed (0 outbound HTTP requests)`);
}

run()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    fetchTrap.restore();
  });
