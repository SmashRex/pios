import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  AiDataSensitivity,
  AiFailureCategory,
  AiProviderId,
  AiRequiredCapability,
  AiSelectionSource,
  AiTask,
} from "./ai-provider.js";
import type { ModelTier } from "./available-gemini-models.js";
import {
  getOrchestratedCandidates,
  getRegisteredModel,
  isModelAllowedByPolicy,
  isOpenRouterVerifiedFree,
  isPrivacyEligible,
  isProviderConfigured,
  satisfiesRequiredCapabilities,
  type RegisteredModel,
} from "./model-registry.js";
import { getEligibleGeminiKeys } from "./gemini-keys.js";
import { getRegisteredPlaybook } from "../intelligence/playbooks/registry.js";
import { orchestrateAiRequest } from "./orchestrator.js";
import { recordAiUsageEntry } from "./usage-ledger.js";
import { redactErrorSummary, redactSensitiveText } from "../security/redact-error.js";

export type TaskComplexity = "simple" | "moderate" | "complex";

export type DispatchRequest = {
  taskId?: string;
  task: AiTask;
  prompt: string;
  playbookId?: string | null;
  complexity?: TaskComplexity;
  sensitivity?: AiDataSensitivity;
  requiredCapabilities?: AiRequiredCapability[];
  expectJson?: boolean;
  requireStructuredOutput?: boolean;
  allowAiDispatch?: boolean;
  maxDispatchAttempts?: number;
  timeoutMs?: number;
};

export type DispatchDecision = {
  taskId: string;
  selectedProvider: AiProviderId | null;
  selectedModelId: string | null;
  tier: ModelTier;
  selectionSource: AiSelectionSource;
  dispatcherProvider: string | null;
  dispatcherModelId: string | null;
  dispatcherAttempts: number;
  requiredCapabilities: AiRequiredCapability[];
  sensitivity: AiDataSensitivity;
  complexity: TaskComplexity;
  reason: string;
  fallbackOccurred: boolean;
  fallbackReason: string | null;
  validatedByPolicy: boolean;
  deferRecommended: boolean;
  rejectedRecommendations: Array<{ modelId: string; reason: string }>;
};

export type DispatcherHealthSnapshot = {
  primaryModels: string[];
  secondaryOpenRouterModels: string[];
  deterministicFallbackAvailable: boolean;
  lastSelectionSource: AiSelectionSource | null;
  lastDispatchAt: string | null;
  lastFallbackReason: string | null;
  totalDispatches: number;
  aiDispatchSuccesses: number;
  deterministicFallbacks: number;
};

const DISPATCHER_PRIMARY_MODELS = ["gemini-3.5-flash-lite", "gemini-helium"] as const;
const DISPATCHER_SECONDARY_OPENROUTER_MODELS = ["liquid/lfm-3-1.7b:free", "z-ai/glm-5.3:free"] as const;
const DEFAULT_DISPATCH_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_DISPATCH_ATTEMPTS = 2;

const dispatcherOutputSchema = z.object({
  recommendedModelId: z.string().min(1).max(120),
  tier: z.enum(["routine", "heavy"]),
  complexity: z.enum(["simple", "moderate", "complex"]).optional(),
  reason: z.string().min(1).max(240),
});

const dispatcherStats = {
  lastSelectionSource: null as AiSelectionSource | null,
  lastDispatchAt: null as string | null,
  lastFallbackReason: null as string | null,
  totalDispatches: 0,
  aiDispatchSuccesses: 0,
  deterministicFallbacks: 0,
};

export function resetDispatcherStatsForTest(): void {
  dispatcherStats.lastSelectionSource = null;
  dispatcherStats.lastDispatchAt = null;
  dispatcherStats.lastFallbackReason = null;
  dispatcherStats.totalDispatches = 0;
  dispatcherStats.aiDispatchSuccesses = 0;
  dispatcherStats.deterministicFallbacks = 0;
}

export function getDispatcherHealthSnapshot(): DispatcherHealthSnapshot {
  return {
    primaryModels: [...DISPATCHER_PRIMARY_MODELS],
    secondaryOpenRouterModels: [...DISPATCHER_SECONDARY_OPENROUTER_MODELS],
    deterministicFallbackAvailable: true,
    ...dispatcherStats,
  };
}

/**
 * Explicitly distinguishes provider failures (worth failing over to another eligible model)
 * from task-quality failures (requiring verification or bounded task-specific retry).
 */
export function classifyAiFailure(errorOrReason: unknown): AiFailureCategory {
  const name = errorOrReason instanceof Error ? errorOrReason.name : "";
  const msg = errorOrReason instanceof Error ? errorOrReason.message : String(errorOrReason ?? "");
  if (name === "PaidModelBlockedError" || /free-only policy|blocked by policy|privacy policy/i.test(msg)) {
    return "policy_blocked";
  }
  if (
    /ModelRateLimitedError|ModelQuotaExhaustedError|ModelAuthError|ModelUnavailableError/.test(name) ||
    /\b(?:429|500|502|503|504|401|403|404|timeout|timed out|empty response|unavailable)\b/i.test(msg)
  ) {
    return "provider_failure";
  }
  return "task_quality_failure";
}

function inferTier(request: DispatchRequest, complexity: TaskComplexity): ModelTier {
  if (
    request.task === "document_analysis" ||
    request.task === "research_synthesis" ||
    complexity === "complex"
  ) {
    return "heavy";
  }
  return "routine";
}

function mergeCapabilities(request: DispatchRequest): {
  capabilities: AiRequiredCapability[];
  sensitivity: AiDataSensitivity;
  tierOverride?: ModelTier;
} {
  const caps = new Set<AiRequiredCapability>(request.requiredCapabilities ?? []);
  let sensitivity: AiDataSensitivity = request.sensitivity ?? "standard";
  let tierOverride: ModelTier | undefined;

  if (request.expectJson) caps.add("jsonMode");
  if (request.requireStructuredOutput) caps.add("structuredOutput");
  if (request.task === "document_analysis") {
    caps.add("documentAnalysis");
    caps.add("longContext");
  }
  if (request.task === "research_synthesis") {
    caps.add("reasoning");
  }

  const playbook = request.playbookId ? getRegisteredPlaybook(request.playbookId) : null;
  if (playbook?.aiRequirements) {
    for (const c of playbook.aiRequirements.requiredCapabilities ?? []) caps.add(c);
    if (playbook.aiRequirements.sensitivity === "sensitive") {
      sensitivity = "sensitive";
    }
    if (playbook.aiRequirements.minimumTier === "heavy") {
      tierOverride = "heavy";
    }
  }

  return { capabilities: [...caps], sensitivity, tierOverride };
}

/**
 * Independently validates any model recommendation (AI-supplied or deterministic)
 * against hard application rules: registry membership, absolute OpenRouter free-only
 * policy, privacy eligibility, required capabilities, and provider configuration.
 */
export function validateDispatchCandidate(
  modelId: string,
  options: {
    expectJson?: boolean;
    requireStructuredOutput?: boolean;
    requiredCapabilities?: readonly AiRequiredCapability[];
    sensitivity?: AiDataSensitivity;
    checkProviderConfigured?: boolean;
  }
): { valid: true; model: RegisteredModel } | { valid: false; reason: string } {
  const model = getRegisteredModel(modelId);
  if (!model) {
    return { valid: false, reason: `Unknown or unverified model "${modelId}"` };
  }
  if (model.provider === "openrouter" && !isOpenRouterVerifiedFree(model)) {
    return {
      valid: false,
      reason: `OpenRouter model "${model.id}" rejected by absolute free-only policy`,
    };
  }
  const policy = isModelAllowedByPolicy(model, {
    requireJson: options.expectJson,
    requireStructuredOutput: options.requireStructuredOutput,
    requiredCapabilities: options.requiredCapabilities,
    sensitivity: options.sensitivity,
  });
  if (!policy.allowed) {
    return { valid: false, reason: policy.reason ?? "Blocked by policy" };
  }
  const privacy = isPrivacyEligible(model, options.sensitivity ?? "standard");
  if (!privacy.eligible) {
    return { valid: false, reason: privacy.reason ?? "Blocked by privacy policy" };
  }
  const capCheck = satisfiesRequiredCapabilities(model, options.requiredCapabilities ?? []);
  if (!capCheck.ok) {
    return { valid: false, reason: `Missing required capability "${capCheck.missing}"` };
  }
  if (options.checkProviderConfigured !== false && !isProviderConfigured(model.provider)) {
    return { valid: false, reason: `Provider "${model.provider}" is not configured` };
  }
  if (
    options.checkProviderConfigured !== false &&
    model.provider === "gemini" &&
    getEligibleGeminiKeys({ modelId: model.id }).length === 0
  ) {
    return { valid: false, reason: `No eligible Gemini key slot available for "${model.id}"` };
  }
  return { valid: true, model };
}

function parseJsonObject(text: string): unknown | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

export type DispatchDependencies = {
  runDispatcherCall?: (
    modelId: string,
    prompt: string,
    timeoutMs: number
  ) => Promise<{ text: string; provider: string; latencyMs: number; keySlot?: string | null; quotaPool?: string | null }>;
  checkProviderConfigured?: boolean;
  recordTelemetry?: boolean;
};

/**
 * Capability-aware AI dispatcher with bounded attempts and deterministic fallback.
 *
 * - Never wastes flagship quota on trivial routing decisions.
 * - Independently validates every AI recommendation (cannot bypass free-only or privacy rules).
 * - Never becomes a single point of failure: deterministically falls back using
 *   the model catalogue, playbook requirements, and provider health/policy checks.
 * - Records dispatcher calls separately from execution calls.
 */
export async function dispatchAiTask(
  request: DispatchRequest,
  deps: DispatchDependencies = {}
): Promise<DispatchDecision> {
  const taskId = request.taskId ?? randomUUID();
  const complexity: TaskComplexity = request.complexity ?? (
    request.task === "document_analysis" || request.task === "research_synthesis"
      ? "complex"
      : request.task === "classification"
        ? "simple"
        : "moderate"
  );
  const { capabilities, sensitivity, tierOverride } = mergeCapabilities(request);
  const tier: ModelTier = tierOverride ?? inferTier(request, complexity);
  const rejectedRecommendations: Array<{ modelId: string; reason: string }> = [];
  const checkConfigured = deps.checkProviderConfigured !== false;
  const shouldRecord = deps.recordTelemetry !== false;

  const deterministicCandidates = getOrchestratedCandidates({
    tier,
    task: request.task,
    expectJson: request.expectJson,
    requireStructuredOutput: request.requireStructuredOutput,
    requiredCapabilities: capabilities,
    sensitivity,
    checkProviderConfigured: checkConfigured,
  }).candidates.filter((m) =>
    validateDispatchCandidate(m.id, {
      expectJson: request.expectJson,
      requireStructuredOutput: request.requireStructuredOutput,
      requiredCapabilities: capabilities,
      sensitivity,
      checkProviderConfigured: checkConfigured,
    }).valid
  );

  // If simple task or AI dispatch disabled, skip unnecessary dispatcher call to save quota.
  const skipAiDispatch = request.allowAiDispatch === false || complexity === "simple";
  let dispatcherProvider: string | null = null;
  let dispatcherModelId: string | null = null;
  let dispatcherAttempts = 0;
  let fallbackReason: string | null = null;

  if (!skipAiDispatch && deterministicCandidates.length > 0) {
    const maxAttempts = Math.max(1, Math.min(3, request.maxDispatchAttempts ?? DEFAULT_MAX_DISPATCH_ATTEMPTS));
    const timeoutMs = Math.max(1_000, Math.min(15_000, request.timeoutMs ?? DEFAULT_DISPATCH_TIMEOUT_MS));

    const eligibleDispatchers = [
      ...DISPATCHER_PRIMARY_MODELS,
      ...DISPATCHER_SECONDARY_OPENROUTER_MODELS,
    ].filter((id) => {
      const m = getRegisteredModel(id);
      if (!m) return false;
      if (m.provider === "openrouter" && !isOpenRouterVerifiedFree(m)) return false;
      if (!isPrivacyEligible(m, sensitivity).eligible) return false;
      if (checkConfigured && !isProviderConfigured(m.provider)) return false;
      return true;
    });

    const candidateSummary = deterministicCandidates
      .slice(0, 8)
      .map((m) => `${m.id} (${m.provider}, tier=${m.tier})`)
      .join(", ");
    const dispatchPrompt = [
      `Select ONE best model ID for task="${request.task}", complexity="${complexity}", sensitivity="${sensitivity}", requiredCapabilities=[${capabilities.join(",")}].`,
      `Eligible candidates: ${candidateSummary}.`,
      `Respond ONLY with JSON: {"recommendedModelId":"...","tier":"routine|heavy","reason":"..."}`,
    ].join("\n");

    const invoke =
      deps.runDispatcherCall ??
      (async (modelId: string, prompt: string, tMs: number) => {
        const res = await orchestrateAiRequest(
          {
            tier: "routine",
            task: "classification",
            taskId: `${taskId}:dispatch`,
            prompt,
            expectJson: true,
            timeoutMs: tMs,
            preferredModelId: modelId,
            sensitivity,
            selectionSource: "dispatcher",
          },
          { strictSingleModel: true, recordUsage: false }
        );
        return {
          text: res.text,
          provider: res.provider ?? "unknown",
          latencyMs: res.latencyMs,
          keySlot: res.keySlot,
          quotaPool: res.quotaPool,
        };
      });

    for (const modelId of eligibleDispatchers.slice(0, maxAttempts)) {
      dispatcherAttempts += 1;
      const meta = getRegisteredModel(modelId)!;
      try {
        const reply = await invoke(modelId, dispatchPrompt, timeoutMs);
        dispatcherProvider = reply.provider;
        dispatcherModelId = modelId;

        if (shouldRecord) {
          await recordAiUsageEntry({
            provider: reply.provider,
            requestedModelId: modelId,
            actualModelId: modelId,
            keySlot: reply.keySlot ?? null,
            quotaPool: reply.quotaPool ?? null,
            task: "dispatch",
            costTier: meta.costTier,
            status: "ok",
            latencyMs: reply.latencyMs,
            taskId: `${taskId}:dispatch`,
            selectionSource: "dispatcher",
            dispatcherProvider: reply.provider,
            dispatcherModelId: modelId,
          });
        }

        const rawJson = parseJsonObject(reply.text);
        const parsed = rawJson ? dispatcherOutputSchema.safeParse(rawJson) : null;
        if (!parsed || !parsed.success) {
          fallbackReason = `Dispatcher "${modelId}" returned invalid routing JSON`;
          rejectedRecommendations.push({ modelId, reason: fallbackReason });
          continue;
        }

        const validation = validateDispatchCandidate(parsed.data.recommendedModelId, {
          expectJson: request.expectJson,
          requireStructuredOutput: request.requireStructuredOutput,
          requiredCapabilities: capabilities,
          sensitivity,
          checkProviderConfigured: checkConfigured,
        });
        if (!validation.valid) {
          fallbackReason = `Dispatcher recommendation "${parsed.data.recommendedModelId}" rejected: ${validation.reason}`;
          rejectedRecommendations.push({
            modelId: parsed.data.recommendedModelId,
            reason: validation.reason,
          });
          continue;
        }

        dispatcherStats.totalDispatches += 1;
        dispatcherStats.aiDispatchSuccesses += 1;
        dispatcherStats.lastSelectionSource = "dispatcher";
        dispatcherStats.lastDispatchAt = new Date().toISOString();
        dispatcherStats.lastFallbackReason = null;

        return {
          taskId,
          selectedProvider: validation.model.provider,
          selectedModelId: validation.model.id,
          tier: parsed.data.tier,
          selectionSource: "dispatcher",
          dispatcherProvider: reply.provider,
          dispatcherModelId: modelId,
          dispatcherAttempts,
          requiredCapabilities: capabilities,
          sensitivity,
          complexity,
          reason: parsed.data.reason,
          fallbackOccurred: dispatcherAttempts > 1,
          fallbackReason: dispatcherAttempts > 1 ? fallbackReason : null,
          validatedByPolicy: true,
          deferRecommended: false,
          rejectedRecommendations,
        };
      } catch (err) {
        const msg = err instanceof Error ? redactSensitiveText(err, { maxLength: 180 }) : "unknown dispatcher error";
        fallbackReason = `Dispatcher "${modelId}" failed: ${msg}`;
        if (shouldRecord) {
          await recordAiUsageEntry({
            provider: meta.provider,
            requestedModelId: modelId,
            actualModelId: null,
            keySlot: null,
            quotaPool: null,
            task: "dispatch",
            costTier: meta.costTier,
            status: /timeout/i.test(msg) ? "timeout" : /auth|401|403/i.test(msg) ? "auth_error" : "unavailable",
            latencyMs: 0,
            errorSummary: redactErrorSummary(msg, { maxLength: 200 }),
            taskId: `${taskId}:dispatch`,
            selectionSource: "dispatcher",
            failureCategory: classifyAiFailure(err),
          });
        }
      }
    }
  }

  // Deterministic fallback (NEVER a single point of failure).
  dispatcherStats.totalDispatches += 1;
  dispatcherStats.deterministicFallbacks += 1;
  dispatcherStats.lastSelectionSource = "deterministic";
  dispatcherStats.lastDispatchAt = new Date().toISOString();
  dispatcherStats.lastFallbackReason = skipAiDispatch ? null : fallbackReason;

  const chosen = deterministicCandidates[0] ?? null;
  if (!chosen) {
    return {
      taskId,
      selectedProvider: null,
      selectedModelId: null,
      tier,
      selectionSource: "deterministic",
      dispatcherProvider,
      dispatcherModelId,
      dispatcherAttempts,
      requiredCapabilities: capabilities,
      sensitivity,
      complexity,
      reason: `No eligible model satisfies task="${request.task}", sensitivity="${sensitivity}", capabilities=[${capabilities.join(",")}]`,
      fallbackOccurred: !skipAiDispatch,
      fallbackReason: skipAiDispatch ? null : fallbackReason,
      validatedByPolicy: false,
      deferRecommended: true,
      rejectedRecommendations,
    };
  }

  return {
    taskId,
    selectedProvider: chosen.provider,
    selectedModelId: chosen.id,
    tier,
    selectionSource: "deterministic",
    dispatcherProvider,
    dispatcherModelId,
    dispatcherAttempts,
    requiredCapabilities: capabilities,
    sensitivity,
    complexity,
    reason: skipAiDispatch
      ? `Deterministic route selected "${chosen.id}" (AI dispatch skipped for ${complexity} task)`
      : `Deterministic fallback selected "${chosen.id}" after dispatcher failure`,
    fallbackOccurred: !skipAiDispatch,
    fallbackReason: skipAiDispatch ? null : fallbackReason,
    validatedByPolicy: true,
    deferRecommended: false,
    rejectedRecommendations,
  };
}
