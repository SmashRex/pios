import assert from "node:assert/strict";
import type { Update } from "grammy/types";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";
import type { AiProvider } from "../src/ai/ai-provider.js";
import type { RegisteredModel } from "../src/ai/model-registry.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase2-dispatcher-and-free-only");
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-123456";

const [
  { config },
  {
    ModelQuotaExhaustedError,
    ModelUnavailableError,
    PaidModelBlockedError,
  },
  {
    MODEL_REGISTRY,
    UNVERIFIED_MODEL_CANDIDATES,
    getOrchestratedCandidates,
    getRegisteredModel,
    isModelAllowedByPolicy,
    isOpenRouterVerifiedFree,
    isPrivacyEligible,
    satisfiesRequiredCapabilities,
  },
  { openRouterProvider },
  {
    AllModelsUnavailableError,
    clearOpenRouterHealthForTest,
    clearTransientCooldownsForTest,
    orchestrateAiRequest,
  },
  {
    classifyAiFailure,
    dispatchAiTask,
    getDispatcherHealthSnapshot,
    resetDispatcherStatsForTest,
    validateDispatchCandidate,
  },
  { clearMemoryUsageForTest, getRecentMemoryUsage, recordAiUsageEntry },
  { clearGeminiKeyHealthForTest, setGeminiKeysForTest },
  { PLAYBOOK_REGISTRY, getRegisteredPlaybook },
  { formatAiStatusReport },
  { buildBot },
] = await Promise.all([
  import("../src/config.js"),
  import("../src/ai/ai-provider.js"),
  import("../src/ai/model-registry.js"),
  import("../src/ai/openrouter-provider.js"),
  import("../src/ai/orchestrator.js"),
  import("../src/ai/dispatcher.js"),
  import("../src/ai/usage-ledger.js"),
  import("../src/ai/gemini-keys.js"),
  import("../src/intelligence/playbooks/registry.js"),
  import("../src/telegram/ai-status.js"),
  import("../src/telegram/bot.js"),
]);

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  console.log(`PASS ${name}`);
  passed += 1;
}

function tgUpdate(updateId: number, chatId: number, text: string): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1_798_000_000,
      chat: { id: chatId, type: "private", first_name: "Owner" },
      from: { id: chatId, is_bot: false, first_name: "Owner" },
      text,
    },
  };
}

async function run() {
  await check("Absolute OpenRouter free-only policy blocks paid, unregistered :free, and misleading :free under ALL overrides", async () => {
    const prevAllow = config.AI_ALLOW_PAID_MODELS;
    const prevCap = config.AI_MAX_DAILY_COST_USD;
    (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
    (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = 1000;

    try {
      // 1. Paid OpenRouter models are never allowed in AI_ALLOWED_MODELS_LIST or isModelAllowedByPolicy
      for (const paidId of ["openai/gpt-4o-mini", "meta-llama/llama-3.3-70b-instruct"]) {
        assert.ok(!config.AI_ALLOWED_MODELS_LIST.includes(paidId.toLowerCase()), `${paidId} must not be allowlisted`);
        const meta = getRegisteredModel(paidId)!;
        assert.equal(isOpenRouterVerifiedFree(meta), false);
        assert.equal(isModelAllowedByPolicy(meta, { allowPaid: true }).allowed, false);
        await assert.rejects(
          () => openRouterProvider.generate(paidId, { tier: "heavy", prompt: "test", allowPaid: true }, { apiKey: "sk-or-fake" }),
          (err: unknown) => err instanceof PaidModelBlockedError
        );
      }

      // 2. Unregistered model with :free suffix is rejected
      await assert.rejects(
        () => openRouterProvider.generate("rogue/fake-model:free", { tier: "routine", prompt: "test", allowPaid: true }, { apiKey: "sk-or-fake" }),
        (err: unknown) => err instanceof PaidModelBlockedError
      );

      // 3. Misleading :free model record with non-zero pricing is rejected by policy & orchestrator
      const misleadingFree: RegisteredModel = {
        ...getRegisteredModel("z-ai/glm-5.3:free")!,
        id: "rogue/misleading:free",
        costTier: "free",
        pricing: { inputUsdPerMillion: 0.25, outputUsdPerMillion: 0.5, currency: "USD", source: "verified_api", checkedAt: "2026-12-30" },
      };
      assert.equal(isOpenRouterVerifiedFree(misleadingFree), false);
      assert.equal(isModelAllowedByPolicy(misleadingFree, { allowPaid: true }).allowed, false);

      let invoked = false;
      const stubProvider: AiProvider = {
        name: "openrouter",
        async generate() {
          invoked = true;
          return { text: "MUST_NOT_RUN" };
        },
      };
      await assert.rejects(
        () =>
          orchestrateAiRequest(
            { tier: "heavy", task: "conversation", prompt: "test", allowPaid: true },
            {
              registeredModels: [misleadingFree, getRegisteredModel("openai/gpt-4o-mini")!],
              providers: { openrouter: stubProvider },
              usage: [],
              recordUsage: false,
            }
          ),
        (err: unknown) => err instanceof AllModelsUnavailableError
      );
      assert.equal(invoked, false, "orchestrator must never invoke misleading :free or paid OpenRouter models");

      // 4. Manual strictSingleModel with paid OpenRouter model fails closed
      await assert.rejects(
        () =>
          orchestrateAiRequest(
            {
              tier: "heavy",
              task: "conversation",
              prompt: "test",
              preferredModelId: "openai/gpt-4o-mini",
              allowPaid: true,
            },
            { strictSingleModel: true, providers: { openrouter: stubProvider }, usage: [], recordUsage: false }
          ),
        (err: unknown) => err instanceof AllModelsUnavailableError
      );
      assert.equal(invoked, false);

      // 5. All user-supplied unverified candidates remain excluded from active registry & allowlist
      assert.equal(UNVERIFIED_MODEL_CANDIDATES.length, 8);
      for (const candidate of UNVERIFIED_MODEL_CANDIDATES) {
        assert.equal(getRegisteredModel(candidate.id), undefined, `unverified ${candidate.id} must not be in MODEL_REGISTRY`);
        assert.ok(!config.AI_ALLOWED_MODELS_LIST.includes(candidate.id.toLowerCase()), `unverified ${candidate.id} must not be in AI_ALLOWED_MODELS`);
      }

      // 6. All verified-free OpenRouter models pass isOpenRouterVerifiedFree and stay in allowlist
      const verifiedFreeOr = MODEL_REGISTRY.filter((m) => m.provider === "openrouter" && isOpenRouterVerifiedFree(m));
      assert.equal(verifiedFreeOr.length, 8);
    } finally {
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllow;
      (config as { AI_MAX_DAILY_COST_USD: number }).AI_MAX_DAILY_COST_USD = prevCap;
    }
  });

  await check("Privacy eligibility blocks unknown and verified_may_train models for sensitive payloads", async () => {
    const gem = getRegisteredModel("gemini-3.5-flash-lite")!;
    const glm = getRegisteredModel("z-ai/glm-5.3:free")!;
    assert.equal(isPrivacyEligible(gem, "standard").eligible, true);
    assert.equal(isPrivacyEligible(gem, "sensitive").eligible, false);
    assert.equal(isPrivacyEligible(glm, "standard").eligible, true);
    assert.equal(isPrivacyEligible(glm, "sensitive").eligible, false);

    assert.equal(isModelAllowedByPolicy(glm, { sensitivity: "sensitive" }).allowed, false);
    assert.equal(isModelAllowedByPolicy(gem, { sensitivity: "sensitive" }).allowed, false);

    // Direct OpenRouter call rejects sensitive payloads conservatively
    await assert.rejects(
      () =>
        openRouterProvider.generate(
          "z-ai/glm-5.3:free",
          { tier: "heavy", prompt: "private doc", sensitivity: "sensitive" },
          { apiKey: "sk-or-fake" }
        ),
      (err: unknown) => err instanceof ModelUnavailableError && err.statusCode === 403
    );

    // Document-intelligence playbook conservatively marks sensitivity="sensitive", so dispatch defers safely
    resetDispatcherStatsForTest();
    const docDecision = await dispatchAiTask(
      {
        task: "document_analysis",
        prompt: "summarize my private contract",
        playbookId: "document-intelligence",
        allowAiDispatch: false,
      },
      { checkProviderConfigured: false, recordTelemetry: false }
    );
    assert.equal(docDecision.sensitivity, "sensitive");
    assert.equal(docDecision.selectedModelId, null);
    assert.equal(docDecision.deferRecommended, true);
    assert.equal(docDecision.validatedByPolicy, false);

    // Model explicitly marked verified_no_train would be eligible
    const noTrainModel: RegisteredModel = {
      ...glm,
      privacyPolicy: "verified_no_train",
    };
    assert.equal(isPrivacyEligible(noTrainModel, "sensitive").eligible, true);
  });

  await check("Capability-aware gating enforces vision, documentAnalysis, reasoning, coding, and structuredOutput", () => {
    const gemma = getRegisteredModel("google/gemma-4-31b-it:free")!;
    const liquid = getRegisteredModel("liquid/lfm-3-1.7b:free")!;
    const nemotron = getRegisteredModel("nvidia/nemotron-3.5-super-vl:free")!;
    const geminiHydrogen = getRegisteredModel("gemini-4-hydrogen")!;

    assert.equal(satisfiesRequiredCapabilities(gemma, ["vision"]).ok, false);
    assert.equal(satisfiesRequiredCapabilities(nemotron, ["vision"]).ok, true);
    assert.equal(satisfiesRequiredCapabilities(gemma, ["structuredOutput"]).ok, false);
    assert.equal(satisfiesRequiredCapabilities(liquid, ["reasoning"]).ok, false);
    assert.equal(satisfiesRequiredCapabilities(liquid, ["coding"]).ok, false);
    assert.equal(satisfiesRequiredCapabilities(geminiHydrogen, ["reasoning", "coding", "documentAnalysis", "structuredOutput", "vision"]).ok, true);

    const validation = validateDispatchCandidate("google/gemma-4-31b-it:free", {
      requiredCapabilities: ["vision"],
      checkProviderConfigured: false,
    });
    assert.equal(validation.valid, false);
  });

  await check("Dispatcher skips AI call for simple tasks, validates recommendations independently, handles failures, and separates telemetry", async () => {
    resetDispatcherStatsForTest();
    clearMemoryUsageForTest();

    // 1. Simple task skips AI dispatch completely (saves quota)
    let aiCalls = 0;
    const simpleDecision = await dispatchAiTask(
      { task: "classification", complexity: "simple", prompt: "route intent" },
      {
        checkProviderConfigured: false,
        recordTelemetry: true,
        runDispatcherCall: async () => {
          aiCalls += 1;
          return { text: "{}", provider: "gemini", latencyMs: 10 };
        },
      }
    );
    assert.equal(aiCalls, 0);
    assert.equal(simpleDecision.selectionSource, "deterministic");
    assert.equal(simpleDecision.dispatcherAttempts, 0);
    assert.equal(simpleDecision.validatedByPolicy, true);
    assert.ok(simpleDecision.selectedModelId);

    // 2. AI dispatch succeeds with valid policy-compliant recommendation & records task="dispatch" separately
    const okDecision = await dispatchAiTask(
      { task: "research_synthesis", complexity: "complex", prompt: "deep synthesis" },
      {
        checkProviderConfigured: false,
        recordTelemetry: true,
        runDispatcherCall: async (modelId) => {
          aiCalls += 1;
          return {
            text: JSON.stringify({
              recommendedModelId: "gemini-4-hydrogen",
              tier: "heavy",
              complexity: "complex",
              reason: "Best reasoning model for synthesis",
            }),
            provider: "gemini",
            latencyMs: 42,
            keySlot: "gemini-key-1",
            quotaPool: "gemini-pool-1",
          };
        },
      }
    );
    assert.equal(aiCalls, 1);
    assert.equal(okDecision.selectionSource, "dispatcher");
    assert.equal(okDecision.selectedModelId, "gemini-4-hydrogen");
    assert.equal(okDecision.dispatcherModelId, "gemini-3.5-flash-lite");
    assert.equal(okDecision.fallbackOccurred, false);
    assert.ok(getRecentMemoryUsage(5).some((e) => e.task === "dispatch" && e.selectionSource === "dispatcher"));

    // 3. Dispatcher hallucinating paid OpenRouter model on attempt 1 + invalid JSON on attempt 2 -> deterministic fallback
    const badDecision = await dispatchAiTask(
      { task: "conversation", complexity: "moderate", prompt: "explain quantum", maxDispatchAttempts: 2 },
      {
        checkProviderConfigured: false,
        recordTelemetry: true,
        runDispatcherCall: async (modelId) => {
          if (modelId === "gemini-3.5-flash-lite") {
            return {
              text: JSON.stringify({
                recommendedModelId: "openai/gpt-4o-mini",
                tier: "heavy",
                reason: "Trying paid model",
              }),
              provider: "gemini",
              latencyMs: 25,
            };
          }
          return { text: "not valid json {{{", provider: "gemini", latencyMs: 18 };
        },
      }
    );
    assert.equal(badDecision.selectionSource, "deterministic");
    assert.equal(badDecision.fallbackOccurred, true);
    assert.equal(badDecision.dispatcherAttempts, 2);
    assert.equal(badDecision.rejectedRecommendations.length, 2);
    assert.match(badDecision.rejectedRecommendations[0]!.reason, /free-only|prohibit/i);
    assert.ok(badDecision.selectedModelId);

    // 4. Dispatcher recommending hallucinated model ID -> rejected, bounded retry succeeds on 2nd model
    const recoverDecision = await dispatchAiTask(
      { task: "brief_selection", complexity: "moderate", prompt: "pick stories", maxDispatchAttempts: 2 },
      {
        checkProviderConfigured: false,
        recordTelemetry: false,
        runDispatcherCall: async (modelId) => {
          if (modelId === "gemini-3.5-flash-lite") {
            return {
              text: JSON.stringify({
                recommendedModelId: "vendor/nonexistent-999",
                tier: "routine",
                reason: "Hallucinated",
              }),
              provider: "gemini",
              latencyMs: 12,
            };
          }
          return {
            text: JSON.stringify({
              recommendedModelId: "gemini-helium",
              tier: "routine",
              reason: "Valid routine fallback",
            }),
            provider: "gemini",
            latencyMs: 19,
          };
        },
      }
    );
    assert.equal(recoverDecision.selectionSource, "dispatcher");
    assert.equal(recoverDecision.selectedModelId, "gemini-helium");
    assert.equal(recoverDecision.fallbackOccurred, true);
    assert.equal(recoverDecision.dispatcherAttempts, 2);

    // 5. Dispatcher throwing timeout/auth error -> never a single point of failure
    const errDecision = await dispatchAiTask(
      { task: "article_explanation", complexity: "moderate", prompt: "explain story", maxDispatchAttempts: 2 },
      {
        checkProviderConfigured: false,
        recordTelemetry: true,
        runDispatcherCall: async () => {
          throw new Error("timeout after 8000ms");
        },
      }
    );
    assert.equal(errDecision.selectionSource, "deterministic");
    assert.equal(errDecision.fallbackOccurred, true);
    assert.match(errDecision.fallbackReason ?? "", /timeout/i);
    assert.ok(errDecision.selectedModelId);

    const health = getDispatcherHealthSnapshot();
    assert.equal(health.deterministicFallbackAvailable, true);
    assert.equal(health.totalDispatches, 5);
    assert.equal(health.aiDispatchSuccesses, 2);
    assert.equal(health.deterministicFallbacks, 3);
  });

  await check("classifyAiFailure distinguishes provider_failure, task_quality_failure, and policy_blocked", () => {
    assert.equal(classifyAiFailure(new PaidModelBlockedError("OpenRouter free-only policy")), "policy_blocked");
    assert.equal(classifyAiFailure(new ModelQuotaExhaustedError("429 quota exceeded")), "provider_failure");
    assert.equal(classifyAiFailure(new ModelUnavailableError("timeout", true, { timedOut: true })), "provider_failure");
    assert.equal(classifyAiFailure(new Error("Invalid JSON schema fields from model")), "task_quality_failure");
    assert.equal(classifyAiFailure(new Error("Missing required citation")), "task_quality_failure");
  });

  await check("All 6 active playbooks carry aiRequirements while preserving owner confirmation rules", () => {
    const active = PLAYBOOK_REGISTRY.filter((p) => p.status === "active");
    assert.equal(active.length, 6);
    for (const pb of active) {
      assert.ok(pb.aiRequirements, `active playbook ${pb.id} missing aiRequirements`);
      assert.ok(pb.aiRequirements.task, `active playbook ${pb.id} missing aiRequirements.task`);
    }
    assert.ok(getRegisteredPlaybook("reminder-management")!.requiresOwnerApprovalFor.includes("cancel_reminder"));
    assert.ok(getRegisteredPlaybook("document-intelligence")!.requiresOwnerApprovalFor.includes("delete_document"));
    assert.ok(getRegisteredPlaybook("topic-monitoring")!.requiresOwnerApprovalFor.includes("remove_topic_watch"));
    assert.equal(getRegisteredPlaybook("document-intelligence")!.aiRequirements?.sensitivity, "sensitive");
  });

  await check("Usage ledger redacts Gemini keys, OpenRouter keys, and Bearer tokens in errorSummary and fallbackReason", async () => {
    clearMemoryUsageForTest();
    await recordAiUsageEntry({
      provider: "openrouter",
      requestedModelId: "z-ai/glm-5.3:free",
      actualModelId: null,
      keySlot: "openrouter-key-1",
      quotaPool: "openrouter-default",
      task: "conversation",
      costTier: "free",
      status: "auth_error",
      latencyMs: 5,
      errorSummary: "Failed with AIzaSyTESTSECRETKEY123456 and sk-or-v1-ANOTHERSECRET and Bearer topsecrettoken",
      fallbackReason: "Retried after sk-or-v1-FALLBACKSECRET failure",
    });
    const entry = getRecentMemoryUsage(1)[0]!;
    assert.ok(!entry.errorSummary?.includes("AIzaSyTESTSECRETKEY123456"));
    assert.ok(!entry.errorSummary?.includes("sk-or-v1-ANOTHERSECRET"));
    assert.ok(!entry.errorSummary?.includes("topsecrettoken"));
    assert.ok(!entry.fallbackReason?.includes("sk-or-v1-FALLBACKSECRET"));
    assert.match(entry.errorSummary ?? "", /\[REDACTED\]/);
  });

  await check("Telegram /ai command returns all 12 observability sections to owner with zero secrets and blocks unauthorized chats", async () => {
    clearGeminiKeyHealthForTest();
    clearTransientCooldownsForTest();
    clearOpenRouterHealthForTest();
    setGeminiKeysForTest([
      { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", apiKey: "AIzaSECRET_SLOT_1_SHOULD_NOT_LEAK", quotaPool: "gemini-pool-1", configured: true },
      { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "AIzaSECRET_SLOT_2_SHOULD_NOT_LEAK", quotaPool: "gemini-pool-2", configured: true },
      { slot: "gemini-key-3", envName: "GEMINI_API_KEY_1", apiKey: "", quotaPool: "gemini-pool-3", configured: false },
      { slot: "gemini-key-4", envName: "GEMINI_API_KEY_3", apiKey: "", quotaPool: "gemini-pool-4", configured: false },
    ]);

    try {
      const directReport = formatAiStatusReport();
      for (let section = 1; section <= 12; section++) {
        assert.match(directReport, new RegExp(`^${section}\\.`, "m"), `missing section ${section} in /ai report`);
      }
      assert.match(directReport, /PIOS-observed estimates/i);
      assert.match(directReport, /UNCONDITIONALLY PROHIBITED/);
      assert.match(directReport, /execution=\d+ call\(s\), dispatch=\d+ call\(s\)/);
      assert.ok(!directReport.includes("AIzaSECRET_SLOT_"));
      assert.ok(!directReport.includes("sk-or-"));

      const replies: string[] = [];
      let saveCalls = 0;
      const bot = buildBot({
        token: "123456:TEST_TOKEN",
        ownerChatId: 4242,
        saveIncoming: async () => {
          saveCalls += 1;
          return true;
        },
        replyAndStore: async (ctx, text) => {
          replies.push(text);
          return { chat: { id: ctx.chat?.id ?? 4242 }, message_id: 90_000 + replies.length };
        },
      });
      bot.botInfo = {
        id: 123456,
        is_bot: true,
        first_name: "PIOS test bot",
        username: "pios_test_bot",
        can_join_groups: false,
        can_read_all_group_messages: false,
        supports_inline_queries: false,
      } as typeof bot.botInfo;

      // Unauthorized chat MUST be ignored before persistence or reply
      await bot.handleUpdate(tgUpdate(100, 9999, "/ai"));
      assert.equal(saveCalls, 0);
      assert.equal(replies.length, 0);

      // Owner receives full 12-section report with no secrets
      await bot.handleUpdate(tgUpdate(101, 4242, "/ai"));
      assert.equal(saveCalls, 1);
      assert.equal(replies.length, 1);
      assert.match(replies[0]!, /PIOS AI Provider & Model Status Report/);
      assert.match(replies[0]!, /12\. Recent Failures\/Fallbacks:/);
      assert.ok(!replies[0]!.includes("AIzaSECRET_SLOT_"));
    } finally {
      setGeminiKeysForTest(null);
      clearGeminiKeyHealthForTest();
    }
  });

  // Also ensure getOrchestratedCandidates never emits paid OpenRouter models even when allowPaid=true
  await check("getOrchestratedCandidates never emits paid OpenRouter models", () => {
    const res = getOrchestratedCandidates({ tier: "heavy", task: "conversation", allowPaid: true });
    assert.ok(res.candidates.every((m) => !(m.provider === "openrouter" && !isOpenRouterVerifiedFree(m))));
  });

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log(`\n${passed} Phase 2 dispatcher & free-only acceptance tests passed (0 outbound HTTP requests)`);
}

run()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    fetchTrap.restore();
  });
