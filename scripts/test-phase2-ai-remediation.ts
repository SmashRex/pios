import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import Fastify from "fastify";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";
import type { AiProvider } from "../src/ai/ai-provider.js";
import type { GeminiKeySlot } from "../src/ai/gemini-keys.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase2-ai-remediation");

const [
  {
    ModelAuthError,
    ModelQuotaExhaustedError,
    ModelRateLimitedError,
    ModelUnavailableError,
    PaidModelBlockedError,
  },
  {
    clearGeminiKeyHealthForTest,
    getEligibleGeminiKeys,
    getFirstConfiguredGeminiKey,
    getGeminiKeyHealthSnapshots,
    getSharedQuotaPoolSummary,
    recordGeminiKeyAuthError,
    recordGeminiKeyRateLimit,
    setGeminiKeysForTest,
  },
  { geminiProvider },
  { openRouterProvider },
  {
    MODEL_REGISTRY,
    getOrchestratedCandidates,
    getRegisteredModel,
    isModelAllowedByPolicy,
  },
  {
    AllModelsUnavailableError,
    OPENROUTER_AUTH_QUARANTINE_MS,
    clearOpenRouterHealthForTest,
    clearTransientCooldownsForTest,
    orchestrateAiRequest,
  },
  { clearPoolUsageForTest, isPoolWithinRpm, recordPoolRequest },
  { clearMemoryUsageForTest, recordAiUsageEntry },
  { gatherSystemIntrospection, formatSystemIntrospectionResponse },
  { registerPlaygroundRoutes },
  { config },
] = await Promise.all([
  import("../src/ai/ai-provider.js"),
  import("../src/ai/gemini-keys.js"),
  import("../src/ai/gemini-provider.js"),
  import("../src/ai/openrouter-provider.js"),
  import("../src/ai/model-registry.js"),
  import("../src/ai/orchestrator.js"),
  import("../src/ai/count-model-requests.js"),
  import("../src/ai/usage-ledger.js"),
  import("../src/intelligence/interaction/system-introspection.js"),
  import("../src/playground/playground-routes.js"),
  import("../src/config.js"),
]);

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  console.log(`PASS ${name}`);
  passed += 1;
}

function runConfigSubprocess(extraEnv: Record<string, string>) {
  const code = `
    const cfg = await import("./src/config.ts");
    const keys = await import("./src/ai/gemini-keys.ts");
    console.log(JSON.stringify({
      isGeminiConfigured: cfg.isGeminiConfigured,
      isOpenRouterConfigured: cfg.isOpenRouterConfigured,
      isAnyAiConfigured: cfg.isAnyAiConfigured,
      hasGenericProp: "GEMINI_API_KEY" in cfg.config,
      timeoutMs: cfg.config.AI_REQUEST_TIMEOUT_MS,
      allowPaid: cfg.config.AI_ALLOW_PAID_MODELS,
      maxDailyCostUsd: cfg.config.AI_MAX_DAILY_COST_USD,
      slots: keys.getGeminiKeySlots().map((s) => ({
        slot: s.slot,
        envName: s.envName,
        configured: s.configured,
        quotaPool: s.quotaPool,
        keyTag: s.apiKey ? s.apiKey : null,
      })),
      summary: keys.getSharedQuotaPoolSummary(),
      snapshots: keys.getGeminiKeyHealthSnapshots().map((s) => ({
        slot: s.slot,
        envName: s.envName,
        configured: s.configured,
        duplicateOfSlot: s.duplicateOfSlot,
      })),
    }));
  `;
  const res = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "test",
      PIOS_DISABLE_ENV_FILE: "true",
      PIOS_DISABLE_DB_PERSISTENCE: "true",
      DATABASE_URL: "",
      ...extraEnv,
    },
  });
  assert.equal(res.status, 0, `subprocess failed: ${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

async function run() {
  await check("Subprocess proves exact 4-key Gemini mapping, distinct default pools, and ignored generic GEMINI_API_KEY", () => {
    const allFour = runConfigSubprocess({
      GEMINI_API_KEY1: "dummy-k1",
      GEMINI_API_KEY_2: "dummy-k2",
      GEMINI_API_KEY_1: "dummy-k3",
      GEMINI_API_KEY_3: "dummy-k4",
      GEMINI_API_KEY: "dummy-generic-ignored",
    });
    assert.equal(allFour.isGeminiConfigured, true);
    assert.equal(allFour.hasGenericProp, false);
    assert.equal(allFour.timeoutMs, 30_000);
    assert.equal(allFour.allowPaid, false);
    assert.equal(allFour.maxDailyCostUsd, 0);
    assert.deepEqual(
      allFour.slots.map((s: { slot: string; envName: string; quotaPool: string; keyTag: string; configured: boolean }) => ({
        slot: s.slot,
        envName: s.envName,
        quotaPool: s.quotaPool,
        keyTag: s.keyTag,
        configured: s.configured,
      })),
      [
        { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", quotaPool: "gemini-pool-1", keyTag: "dummy-k1", configured: true },
        { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", quotaPool: "gemini-pool-2", keyTag: "dummy-k2", configured: true },
        { slot: "gemini-key-3", envName: "GEMINI_API_KEY_1", quotaPool: "gemini-pool-3", keyTag: "dummy-k3", configured: true },
        { slot: "gemini-key-4", envName: "GEMINI_API_KEY_3", quotaPool: "gemini-pool-4", keyTag: "dummy-k4", configured: true },
      ]
    );
    assert.deepEqual(allFour.summary, {
      configuredCount: 4,
      uniqueKeyCount: 4,
      duplicateKeyCount: 0,
      distinctPoolCount: 4,
      sharesQuotaPool: false,
    });

    // Generic GEMINI_API_KEY alone must NOT enable Gemini
    const genericOnly = runConfigSubprocess({ GEMINI_API_KEY: "dummy-only-generic" });
    assert.equal(genericOnly.isGeminiConfigured, false);
    assert.equal(genericOnly.summary.configuredCount, 0);

    // Individual slot isolation (each env var lights up exactly its assigned slot)
    const cases: Array<[string, string]> = [
      ["GEMINI_API_KEY1", "gemini-key-1"],
      ["GEMINI_API_KEY_2", "gemini-key-2"],
      ["GEMINI_API_KEY_1", "gemini-key-3"],
      ["GEMINI_API_KEY_3", "gemini-key-4"],
    ];
    for (const [envVar, expectedSlot] of cases) {
      const one = runConfigSubprocess({ [envVar]: `dummy-${expectedSlot}` });
      assert.equal(one.isGeminiConfigured, true);
      const configured = one.slots.filter((s: { configured: boolean }) => s.configured);
      assert.equal(configured.length, 1);
      assert.equal(configured[0].slot, expectedSlot);
      assert.equal(configured[0].envName, envVar);
    }

    // Explicit shared pool overrides are preserved
    const shared = runConfigSubprocess({
      GEMINI_API_KEY1: "dummy-a",
      GEMINI_API_KEY_2: "dummy-b",
      GEMINI_KEY_1_QUOTA_POOL: "shared-team-pool",
      GEMINI_KEY_2_QUOTA_POOL: "shared-team-pool",
    });
    assert.equal(shared.summary.sharesQuotaPool, true);
    assert.equal(shared.summary.distinctPoolCount, 1);

    // Duplicate key values are flagged safely without exposing secrets
    const dup = runConfigSubprocess({
      GEMINI_API_KEY1: "dummy-same",
      GEMINI_API_KEY_2: "dummy-same",
      GEMINI_API_KEY_1: "dummy-other",
    });
    assert.equal(dup.summary.configuredCount, 3);
    assert.equal(dup.summary.uniqueKeyCount, 2);
    assert.equal(dup.summary.duplicateKeyCount, 1);
    const snap2 = dup.snapshots.find((s: { slot: string }) => s.slot === "gemini-key-2");
    assert.equal(snap2.duplicateOfSlot, "gemini-key-1");
    assert.ok(!JSON.stringify(dup.snapshots).includes("dummy-same"));
  });

  await check("Distinct quota pools rotate independently; shared pools coordinate; cooling pools deduplicate; duplicate auth propagates", async () => {
    clearGeminiKeyHealthForTest();
    clearTransientCooldownsForTest();
    clearPoolUsageForTest();

    const keys: GeminiKeySlot[] = [
      { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", apiKey: "AIzaDUPKEY1111111111", quotaPool: "gemini-pool-1", configured: true },
      { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "AIzaDUPKEY1111111111", quotaPool: "gemini-pool-2", configured: true },
      { slot: "gemini-key-3", envName: "GEMINI_API_KEY_1", apiKey: "AIzaUNIQKEY333333333", quotaPool: "shared-pool", configured: true },
      { slot: "gemini-key-4", envName: "GEMINI_API_KEY_3", apiKey: "AIzaUNIQKEY444444444", quotaPool: "shared-pool", configured: true },
    ];
    setGeminiKeysForTest(keys);
    try {
      const t0 = 1_700_000_000_000;
      // Duplicate key-2 must be skipped
      assert.deepEqual(
        getEligibleGeminiKeys({ modelId: "gemini-3.5-flash-lite", nowMs: t0 }).map((k) => k.slot),
        ["gemini-key-1", "gemini-key-3", "gemini-key-4"]
      );
      assert.equal(getSharedQuotaPoolSummary().duplicateKeyCount, 1);

      // Cool down pool-1 (15s) and shared-pool via key-3 (45s) -> all cooling must deduplicate shared-pool!
      recordGeminiKeyRateLimit({ slot: "gemini-key-1", modelId: "gemini-3.5-flash-lite", isQuotaExhausted: false, retryAfterMs: 15_000, nowMs: t0 });
      recordGeminiKeyRateLimit({ slot: "gemini-key-3", modelId: "gemini-3.5-flash-lite", isQuotaExhausted: false, retryAfterMs: 45_000, nowMs: t0 });
      assert.deepEqual(
        getEligibleGeminiKeys({ modelId: "gemini-3.5-flash-lite", nowMs: t0 + 5_000 }).map((k) => k.slot),
        ["gemini-key-1", "gemini-key-3"],
        "cooling list must deduplicate shared-pool keys"
      );

      // Recovery at t0+20s brings back pool-1 only
      assert.deepEqual(
        getEligibleGeminiKeys({ modelId: "gemini-3.5-flash-lite", nowMs: t0 + 20_000 }).map((k) => k.slot),
        ["gemini-key-1"]
      );

      // Auth error on key-1 propagates to duplicate key-2 and never recovers via clock advance
      recordGeminiKeyAuthError("gemini-key-1", "invalid AIzaOTHERSECRET999999", t0 + 25_000);
      assert.deepEqual(
        getEligibleGeminiKeys({ modelId: "gemini-3.5-flash-lite", nowMs: t0 + 999_999_999 }).map((k) => k.slot),
        ["gemini-key-3", "gemini-key-4"]
      );
      const snap1 = getGeminiKeyHealthSnapshots(t0 + 25_000).find((s) => s.slot === "gemini-key-1");
      assert.ok(!snap1?.authErrorMessage?.includes("AIzaOTHERSECRET"));

      // First configured key picks healthy slot 3 instead of auth-quarantined slot 1
      assert.equal(getFirstConfiguredGeminiKey({ modelId: "gemini-3.5-flash-lite", nowMs: t0 + 999_999_999 })?.slot, "gemini-key-3");
    } finally {
      setGeminiKeysForTest(null);
      clearGeminiKeyHealthForTest();
    }
  });

  await check("Fail-closed paid gating blocks omitted allowPaid, request overrides, unregistered :free, and zero spend cap", async () => {
    clearTransientCooldownsForTest();
    clearMemoryUsageForTest();
    const prevAllow = config.AI_ALLOW_PAID_MODELS;
    const prevCap = config.AI_MAX_DAILY_COST_USD;
    (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = false;
    (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 0;

    try {
      // 1. Direct OpenRouter call omitting allowPaid -> PaidModelBlockedError
      await assert.rejects(
        () => openRouterProvider.generate("openai/gpt-4o-mini", { tier: "heavy", prompt: "x" }, { apiKey: "sk-or-dummy" }),
        (err: unknown) => err instanceof PaidModelBlockedError
      );
      // 2. Direct OpenRouter call with allowPaid: true when central config disabled -> PaidModelBlockedError
      await assert.rejects(
        () => openRouterProvider.generate("openai/gpt-4o-mini", { tier: "heavy", prompt: "x", allowPaid: true }, { apiKey: "sk-or-dummy" }),
        (err: unknown) => err instanceof PaidModelBlockedError
      );
      // 3. Unregistered model ending in ":free" -> PaidModelBlockedError
      await assert.rejects(
        () => openRouterProvider.generate("vendor/sneaky-fake:free", { tier: "routine", prompt: "x", allowPaid: false }, { apiKey: "sk-or-dummy" }),
        (err: unknown) => err instanceof PaidModelBlockedError
      );
      // 4. Central AI_ALLOW_PAID_MODELS=true with AI_MAX_DAILY_COST_USD=0 -> STILL UNCONDITIONALLY BLOCKED
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 0;
      await assert.rejects(
        () => openRouterProvider.generate("openai/gpt-4o-mini", { tier: "heavy", prompt: "x", allowPaid: true }, { apiKey: "sk-or-dummy" }),
        (err: unknown) => err instanceof PaidModelBlockedError && /free-only policy/i.test(err.message)
      );
      let paidCalled = false;
      await assert.rejects(
        () =>
          orchestrateAiRequest(
            { tier: "heavy", task: "conversation", prompt: "x", allowPaid: true },
            {
              registeredModels: [getRegisteredModel("openai/gpt-4o-mini")!],
              usage: [],
              recordUsage: false,
              providers: {
                openrouter: {
                  name: "openrouter",
                  async generate() {
                    paidCalled = true;
                    return { text: "bad" };
                  },
                },
              },
            }
          ),
        (err: unknown) => err instanceof AllModelsUnavailableError
      );
      assert.equal(paidCalled, false);

      // 5. Positive cap ($100) + AI_ALLOW_PAID_MODELS=true + allowPaid=true -> STILL UNCONDITIONALLY BLOCKED
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 100;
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
      await assert.rejects(
        () => openRouterProvider.generate("openai/gpt-4o-mini", { tier: "heavy", prompt: "x", allowPaid: true }, { apiKey: "sk-or-dummy" }),
        (err: unknown) => err instanceof PaidModelBlockedError && /free-only policy/i.test(err.message)
      );
      assert.equal(isModelAllowedByPolicy(getRegisteredModel("openai/gpt-4o-mini")!, { allowPaid: true }).allowed, false);

      // 6. Central false + allowPaid true rejected by isModelAllowedByPolicy
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = false;
      assert.equal(isModelAllowedByPolicy(getRegisteredModel("openai/gpt-4o-mini")!, { allowPaid: true }).allowed, false);
    } finally {
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllow;
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = prevCap;
      clearMemoryUsageForTest();
    }
  });

  await check("Gemini HTTP 400 non-auth falls back cleanly to OpenRouter; regex redacts keys; whitespace replies rejected", async () => {
    clearGeminiKeyHealthForTest();
    clearTransientCooldownsForTest();
    clearPoolUsageForTest();
    setGeminiKeysForTest([
      { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", apiKey: "AIzaKEYSLOT11111111111", quotaPool: "gemini-pool-1", configured: true },
      { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "AIzaKEYSLOT22222222222", quotaPool: "gemini-pool-2", configured: true },
    ]);
    try {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT", message: "Unsupported schema with AIzaSyLEAKEDOTHER99999" } }),
          { status: 400, headers: { "content-type": "application/json" } }
        );
      await assert.rejects(
        () => geminiProvider.generate("gemini-3.5-flash-lite", { tier: "routine", prompt: "x" }, { apiKey: "different-key" }),
        (err: unknown) =>
          err instanceof ModelUnavailableError &&
          err.statusCode === 400 &&
          err.temporary === false &&
          !err.message.includes("AIzaSyLEAKEDOTHER99999")
      );

      // End-to-end orchestrator fallback from Gemini 400 -> OpenRouter free
      const seq: string[] = [];
      const res = await orchestrateAiRequest(
        { tier: "routine", task: "conversation", prompt: "hi" },
        {
          registeredModels: [getRegisteredModel("gemini-3.5-flash-lite")!, getRegisteredModel("z-ai/glm-5.3:free")!],
          usage: [],
          recordUsage: false,
          providers: {
            gemini: {
              name: "gemini",
              async generate(modelId, req, ctx) {
                seq.push(`gemini/${modelId}:${ctx?.keySlot}`);
                return geminiProvider.generate(modelId, req, ctx);
              },
            },
            openrouter: {
              name: "openrouter",
              async generate(modelId, _req, ctx) {
                seq.push(`openrouter/${modelId}:${ctx?.keySlot}`);
                return { text: "recovered-on-openrouter", estimatedCostUsd: null, inputTokens: 10, outputTokens: 5 };
              },
            },
          },
        }
      );
      assert.equal(res.provider, "openrouter");
      assert.equal(res.text, "recovered-on-openrouter");
      assert.deepEqual(seq, [
        "gemini/gemini-3.5-flash-lite:gemini-key-1",
        "openrouter/z-ai/glm-5.3:free:openrouter-key-1",
      ]);

      // Whitespace-only reply rejected on both Gemini and OpenRouter
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "   \n\t " }] } }] }), { status: 200 });
      await assert.rejects(
        () => geminiProvider.generate("gemini-3.5-flash-lite", { tier: "routine", prompt: "x" }, { apiKey: "AIzaDUMMY" }),
        (err: unknown) => err instanceof ModelUnavailableError && err.temporary === true
      );
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: "   " } }] }), { status: 200 });
      await assert.rejects(
        () => openRouterProvider.generate("z-ai/glm-5.3:free", { tier: "heavy", prompt: "x" }, { apiKey: "sk-or-dummy" }),
        (err: unknown) => err instanceof ModelUnavailableError && err.temporary === true
      );
    } finally {
      fetchTrap.reinstall();
      setGeminiKeysForTest(null);
      clearGeminiKeyHealthForTest();
    }
  });

  await check("Structured-output requirement excludes Gemma models without structured_outputs across fallback", async () => {
    clearGeminiKeyHealthForTest();
    clearTransientCooldownsForTest();
    clearPoolUsageForTest();

    const gemma31 = getRegisteredModel("google/gemma-4-31b-it:free")!;
    const gemma26 = getRegisteredModel("google/gemma-4-26b-a4b-it:free")!;
    const glm = getRegisteredModel("z-ai/glm-5.3:free")!;
    assert.equal(gemma31.capabilities.structuredOutput, false);
    assert.equal(gemma26.capabilities.structuredOutput, false);

    // Via orchestrator with registeredModels
    const called: string[] = [];
    const res = await orchestrateAiRequest(
      {
        tier: "routine",
        task: "classification",
        prompt: "extract",
        expectJson: true,
        jsonSchema: { type: "object", properties: { ok: { type: "boolean" } } },
      },
      {
        registeredModels: [gemma26, gemma31, glm],
        usage: [],
        recordUsage: false,
        providers: {
          openrouter: {
            name: "openrouter",
            async generate(modelId) {
              called.push(modelId);
              return { text: '{"ok":true}' };
            },
          },
        },
      }
    );
    assert.equal(res.modelId, glm.id);
    assert.deepEqual(called, [glm.id]);

    // If only unsupported models exist, fail closed without downgrading
    await assert.rejects(
      () =>
        orchestrateAiRequest(
          {
            tier: "routine",
            task: "classification",
            prompt: "extract",
            expectJson: true,
            jsonSchema: { type: "object" },
          },
          {
            registeredModels: [gemma26, gemma31],
            usage: [],
            recordUsage: false,
            providers: {
              openrouter: {
                name: "openrouter",
                async generate() {
                  throw new Error("should never be called");
                },
              },
            },
          }
        ),
      (err: unknown) => err instanceof AllModelsUnavailableError
    );

    // Via getOrchestratedCandidates with OpenRouter configured temporarily
    const prevOr = config.OPENROUTER_API_KEY;
    const candidateCheck = getOrchestratedCandidates({
      tier: "routine",
      task: "classification",
      expectJson: true,
      requireStructuredOutput: true,
      allowPaid: false,
    });
    assert.ok(!candidateCheck.candidates.some((m) => m.id === gemma26.id || m.id === gemma31.id));
    assert.equal(config.OPENROUTER_API_KEY, prevOr);
  });

  await check("OpenRouter cross-request auth quarantine expires cleanly; pool RPM enforced; overall deadline bounds total time", async () => {
    clearGeminiKeyHealthForTest();
    clearTransientCooldownsForTest();
    clearOpenRouterHealthForTest();
    clearPoolUsageForTest();

    let fakeNow = 2_000_000_000;
    const calls: string[] = [];
    const glm = getRegisteredModel("z-ai/glm-5.3:free")!;
    const nemotron = getRegisteredModel("nvidia/nemotron-3.5-super-vl:free")!;

    // 1. Auth error quarantines OpenRouter across requests, then recovers after TTL
    let failAuth = true;
    const orProvider: AiProvider = {
      name: "openrouter",
      async generate(modelId) {
        calls.push(modelId);
        if (failAuth) throw new ModelAuthError("401 bad key", 401);
        return { text: "recovered" };
      },
    };
    await assert.rejects(() =>
      orchestrateAiRequest(
        { tier: "heavy", task: "conversation", prompt: "1" },
        { registeredModels: [glm, nemotron], usage: [], recordUsage: false, now: () => fakeNow, providers: { openrouter: orProvider } }
      )
    );
    assert.deepEqual(calls, [glm.id], "first request must short-circuit remaining OpenRouter models after 401");

    // Second request inside quarantine window must NOT call OpenRouter again
    calls.length = 0;
    await assert.rejects(() =>
      orchestrateAiRequest(
        { tier: "heavy", task: "conversation", prompt: "2" },
        { registeredModels: [glm, nemotron], usage: [], recordUsage: false, now: () => fakeNow + 60_000, providers: { openrouter: orProvider } }
      )
    );
    assert.deepEqual(calls, [], "second request inside TTL must skip quarantined OpenRouter key");

    // After TTL expiry, OpenRouter is retried and recovers
    failAuth = false;
    fakeNow += OPENROUTER_AUTH_QUARANTINE_MS + 1;
    const recovered = await orchestrateAiRequest(
      { tier: "heavy", task: "conversation", prompt: "3" },
      { registeredModels: [glm, nemotron], usage: [], recordUsage: false, now: () => fakeNow, providers: { openrouter: orProvider } }
    );
    assert.equal(recovered.text, "recovered");

    // 2. Per-pool RPM enforcement isolates pools
    clearPoolUsageForTest();
    for (let i = 0; i < 5; i++) recordPoolRequest("gemini", "gemini-3.8-flash", "gemini-pool-1", fakeNow);
    assert.equal(isPoolWithinRpm("gemini", "gemini-3.8-flash", "gemini-pool-1", 5, fakeNow), false);
    assert.equal(isPoolWithinRpm("gemini", "gemini-3.8-flash", "gemini-pool-2", 5, fakeNow), true);
    assert.equal(isPoolWithinRpm("gemini", "gemini-3.8-flash", "gemini-pool-1", 5, fakeNow + 61_000), true);

    // 3. Overall request deadline stops further fallback attempts
    clearTransientCooldownsForTest();
    let deadlineClock = 5_000_000;
    const seenTimeouts: Array<number | undefined> = [];
    await assert.rejects(
      () =>
        orchestrateAiRequest(
          { tier: "routine", task: "conversation", prompt: "slow", timeoutMs: 30_000, totalTimeoutMs: 5_000 },
          {
            registeredModels: [
              getRegisteredModel("gemini-3.5-flash-lite")!,
              getRegisteredModel("gemini-3.1-flash-lite")!,
              glm,
            ],
            geminiKeys: [
              { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", apiKey: "AIzaDEADLINE111111", quotaPool: "gemini-pool-1", configured: true },
            ],
            usage: [],
            recordUsage: false,
            now: () => deadlineClock,
            providers: {
              gemini: {
                name: "gemini",
                async generate(_m, req) {
                  seenTimeouts.push(req.timeoutMs);
                  deadlineClock += 6_000;
                  throw new ModelUnavailableError("slow", true, { timedOut: true });
                },
              },
              openrouter: {
                name: "openrouter",
                async generate() {
                  throw new Error("must not be called after deadline");
                },
              },
            },
          }
        ),
      (err: unknown) => err instanceof AllModelsUnavailableError && /deadline/i.test(err.message)
    );
    assert.deepEqual(seenTimeouts, [5_000], "first attempt timeout must be clamped to totalTimeoutMs and subsequent attempts skipped");
  });

  await check("Registry normalization, catalogOnly gemini-3.5-flash, and multi-provider system introspection", async () => {
    assert.equal(MODEL_REGISTRY.length, 17);
    assert.equal(getRegisteredModel("OPENAI/GPT-4O-MINI")?.id, "openai/gpt-4o-mini");
    assert.equal(getRegisteredModel("  Gemini-Helium  ")?.id, "gemini-helium");
    assert.equal(getRegisteredModel("gemini-3.5-flash")?.catalogOnly, true);

    const snapshot = await gatherSystemIntrospection({
      isDatabaseConfigured: false,
      isGeminiConfigured: false,
      isOpenRouterConfigured: true,
    });
    assert.equal(snapshot.aiConfigured, true);
    assert.equal(snapshot.configuredModels.length, 17);
    const report = formatSystemIntrospectionResponse(snapshot, "what AI model are you using?");
    assert.match(report, /Configured catalog:/);
    assert.match(report, /17 model\(s\)/);
    assert.match(report, /catalogue-only/i);
    assert.match(report, /openrouter/i);
  });

  await check("Playground auth matrix: 503 unset, 401 missing/wrong, 200 valid, paid blocked", async () => {
    const app = Fastify();
    registerPlaygroundRoutes(app);
    const prevToken = config.PLAYGROUND_ACCESS_TOKEN;
    const prevAllowPaid = config.AI_ALLOW_PAID_MODELS;
    try {
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = false;
      (config as { PLAYGROUND_ACCESS_TOKEN: string }).PLAYGROUND_ACCESS_TOKEN = "";
      assert.equal((await app.inject({ method: "POST", url: "/api/playground/run", payload: { prompt: "hi", allowPaid: true } })).statusCode, 503);

      const tok = "secret-pg-token-987654";
      (config as { PLAYGROUND_ACCESS_TOKEN: string }).PLAYGROUND_ACCESS_TOKEN = tok;
      assert.equal((await app.inject({ method: "POST", url: "/api/playground/run", payload: { prompt: "hi", allowPaid: true } })).statusCode, 401);
      assert.equal(
        (await app.inject({
          method: "POST",
          url: "/api/playground/run",
          headers: { authorization: "Bearer wrong-pg-token" },
          payload: { prompt: "hi", allowPaid: true },
        })).statusCode,
        401
      );
      const validPaidAttempt = await app.inject({
        method: "POST",
        url: "/api/playground/run",
        headers: { authorization: `Bearer ${tok}` },
        payload: { provider: "openrouter", modelId: "openai/gpt-4o-mini", allowFallback: false, allowPaid: true, prompt: "hi" },
      });
      assert.equal(validPaidAttempt.statusCode, 503);
      assert.match(validPaidAttempt.json().error ?? "", /paid/i);
      assert.ok(!validPaidAttempt.body.includes(tok));
    } finally {
      (config as { PLAYGROUND_ACCESS_TOKEN: string }).PLAYGROUND_ACCESS_TOKEN = prevToken;
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllowPaid;
      await app.close();
    }
  });

  // Unused import guard check
  assert.ok(typeof ModelRateLimitedError === "function" && typeof ModelQuotaExhaustedError === "function");

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log(`\n${passed} Phase 2 AI remediation regression tests passed (0 outbound HTTP requests)`);
}

run()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    fetchTrap.restore();
  });
