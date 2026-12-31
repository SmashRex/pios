import { config } from "../config.js";
import { redactSensitiveText } from "../security/redact-error.js";
import {
  ModelAuthError,
  ModelQuotaExhaustedError,
  ModelRateLimitedError,
  ModelUnavailableError,
  PaidModelBlockedError,
  type AiAnswer,
  type AiAttemptStatus,
  type AiAttemptTrace,
  type AiFailureCategory,
  type AiProvider,
  type AiProviderId,
  type AiRequest,
} from "./ai-provider.js";
import { type GeminiModel } from "./available-gemini-models.js";
import {
  filterModelsWithRoom,
  getPoolDailyCount,
  getUsageForToday,
  isPoolWithinRpm,
  markModelRateLimited,
  recordModelRequest,
  recordPoolRequest,
  type UsageRow,
} from "./count-model-requests.js";
import {
  getEligibleGeminiKeys,
  recordGeminiKeyAuthError,
  recordGeminiKeyRateLimit,
  recordGeminiKeySuccess,
  recordGeminiKeyTransientError,
  type GeminiKeySlot,
} from "./gemini-keys.js";
import { geminiProvider } from "./gemini-provider.js";
import {
  estimateCostUsd,
  getOrchestratedCandidates,
  getRegisteredModel,
  isModelAllowedByPolicy,
  isOpenRouterVerifiedFree,
  isPrivacyEligible,
  isProviderConfigured,
  satisfiesRequiredCapabilities,
  type RegisteredModel,
} from "./model-registry.js";
import { openRouterProvider } from "./openrouter-provider.js";
import { getDailySpendUsd, recordAiUsageEntry } from "./usage-ledger.js";

export class AllModelsUnavailableError extends Error {
  attempts: AiAttemptTrace[];
  constructor(message: string, attempts: AiAttemptTrace[] = []) {
    super(message);
    this.name = "AllModelsUnavailableError";
    this.attempts = attempts;
  }
}

export const TRANSIENT_COOLDOWN_MS = 60_000;
export const DEFAULT_TOTAL_REQUEST_TIMEOUT_MS = 60_000;
export const OPENROUTER_AUTH_QUARANTINE_MS = 30 * 60_000;
export const OPENROUTER_CREDITS_COOLDOWN_MS = 15 * 60_000;
export const OPENROUTER_FREE_QUOTA_COOLDOWN_MS = 15 * 60_000;

const transientCooldownUntil = new Map<string, number>();

type OpenRouterHealthState = {
  authInvalidUntilMs: number;
  creditsExhaustedUntilMs: number;
  freeQuotaExhaustedUntilMs: number;
};

const openRouterHealthBySlot = new Map<string, OpenRouterHealthState>();

function getOpenRouterHealth(slot: string): OpenRouterHealthState {
  let state = openRouterHealthBySlot.get(slot);
  if (!state) {
    state = { authInvalidUntilMs: 0, creditsExhaustedUntilMs: 0, freeQuotaExhaustedUntilMs: 0 };
    openRouterHealthBySlot.set(slot, state);
  }
  return state;
}

export function clearTransientCooldownsForTest(): void {
  transientCooldownUntil.clear();
  openRouterHealthBySlot.clear();
}

export function clearOpenRouterHealthForTest(): void {
  openRouterHealthBySlot.clear();
}

function orderByTransientHealth<T extends { id: string }>(models: T[], nowMs: number): T[] {
  const healthy: T[] = [];
  const cooling: Array<{ model: T; until: number }> = [];

  for (const model of models) {
    const until = transientCooldownUntil.get(model.id) ?? 0;
    if (until > nowMs) {
      cooling.push({ model, until });
    } else {
      if (until > 0) transientCooldownUntil.delete(model.id);
      healthy.push(model);
    }
  }

  cooling.sort((a, b) => a.until - b.until);
  return [...healthy, ...cooling.map((entry) => entry.model)];
}

async function readUsageSafely() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await getUsageForToday();
    } catch (e) {
      const cause = (e as { cause?: { code?: string; message?: string } }).cause;
      console.warn(
        `[db] usage lookup failed (attempt ${attempt}): ${cause?.code ?? ""} ${redactSensitiveText(cause?.message ?? e)}`
      );
    }
  }
  return [];
}

function resolveProvider(
  providerId: AiProviderId,
  overrideProviders?: Partial<Record<AiProviderId, AiProvider>>
): AiProvider {
  if (overrideProviders?.[providerId]) return overrideProviders[providerId]!;
  return providerId === "openrouter" ? openRouterProvider : geminiProvider;
}

export type OrchestrateOptions = {
  provider?: AiProvider; // legacy single fake-provider test override
  providers?: Partial<Record<AiProviderId, AiProvider>>;
  models?: GeminiModel[]; // legacy fake-models test override
  registeredModels?: RegisteredModel[];
  geminiKeys?: GeminiKeySlot[];
  usage?: UsageRow[];
  now?: () => number;
  strictSingleModel?: boolean; // when true (e.g. playground explicit test), do NOT fail over
  recordUsage?: boolean; // defaults to true
};

/**
 * Central AI orchestration layer managing:
 * - Provider & model selection (Gemini 3.5/3.6/3.8, Hydrogen, Helium, OpenRouter free/paid)
 * - Fail-closed free-vs-paid cost gating and daily USD spend cap (0 = no paid spend)
 * - 4-key Gemini rotation with distinct quota-pool awareness, auth quarantine, and Retry-After cooldowns
 * - Cross-request OpenRouter health tracking with TTL expiry and recovery
 * - Timeout fast-failover, bounded overall request deadline & transient health deprioritization
 * - Full attempt traces (never containing secrets) and DB usage ledger recording
 */
export async function orchestrateAiRequest(
  request: AiRequest,
  options: OrchestrateOptions = {}
): Promise<AiAnswer> {
  const nowFn = options.now ?? Date.now;
  const nowMs = nowFn();
  const shouldRecord = options.recordUsage !== false;
  const attempts: AiAttemptTrace[] = [];
  const perCallTimeoutMs = request.timeoutMs ?? config.AI_REQUEST_TIMEOUT_MS;
  const totalBudgetMs =
    typeof request.totalTimeoutMs === "number" && Number.isFinite(request.totalTimeoutMs) && request.totalTimeoutMs > 0
      ? Math.floor(request.totalTimeoutMs)
      : Math.max(perCallTimeoutMs * 2, DEFAULT_TOTAL_REQUEST_TIMEOUT_MS);
  const deadlineMs = nowMs + totalBudgetMs;

  // Legacy single-provider / custom-models mode (keeps existing unit tests intact)
  if (options.provider || options.models) {
    const provider = options.provider ?? geminiProvider;
    const rawModels: Array<GeminiModel & { provider?: AiProviderId }> =
      options.models ??
      getOrchestratedCandidates({
        tier: request.tier,
        task: request.task,
        expectJson: request.expectJson,
        requireStructuredOutput: Boolean(request.jsonSchema),
        allowPaid: request.allowPaid,
        preferredProvider: request.preferredProvider,
        preferredModelId: request.preferredModelId,
      }).candidates;

    const usage = options.usage ?? (await readUsageSafely());
    const available = orderByTransientHealth(
      filterModelsWithRoom(rawModels, usage, new Date(nowMs)),
      nowMs
    );

    if (available.length === 0) {
      throw new AllModelsUnavailableError("Every model is used up or cooling down.", attempts);
    }

    const failures: string[] = [];
    for (const model of available) {
      const remainingMs = deadlineMs - nowFn();
      if (remainingMs <= 0) {
        failures.push(`${model.id}: overall request deadline (${totalBudgetMs}ms) reached`);
        break;
      }
      const started = nowFn();
      try {
        const reply = await provider.generate(model.id, {
          ...request,
          timeoutMs: Math.max(1, Math.min(perCallTimeoutMs, remainingMs)),
        });
        transientCooldownUntil.delete(model.id);
        await recordModelRequest(model.id).catch((e) =>
          console.error("could not record request count:", redactSensitiveText(e))
        );
        const latencyMs = Math.max(0, nowFn() - started);
        const actualModelId = reply.actualModelId ?? model.id;
        attempts.push({
          provider: provider.name,
          requestedModelId: model.id,
          actualModelId,
          keySlot: null,
          quotaPool: null,
          costTier: getRegisteredModel(model.id)?.costTier ?? "free",
          status: "ok",
          latencyMs,
          inputTokens: reply.inputTokens,
          outputTokens: reply.outputTokens,
          estimatedCostUsd: reply.estimatedCostUsd ?? 0,
        });
        return {
          ...reply,
          provider: provider.name,
          requestedModelId: model.id,
          modelId: actualModelId,
          keySlot: null,
          quotaPool: null,
          costTier: getRegisteredModel(model.id)?.costTier ?? "free",
          latencyMs,
          attempts,
        };
      } catch (err) {
        if (err instanceof ModelRateLimitedError || err instanceof ModelUnavailableError) {
          const message = redactSensitiveText(err);
          console.warn(`[ai] ${model.id} failed: ${message}`);
          const isShortHiccup = err instanceof ModelUnavailableError && err.temporary;
          if (isShortHiccup) {
            transientCooldownUntil.set(model.id, nowFn() + TRANSIENT_COOLDOWN_MS);
          } else {
            await markModelRateLimited(model.id).catch((e) =>
              console.error("could not save cooldown:", redactSensitiveText(e))
            );
          }
          attempts.push({
            provider: provider.name,
            requestedModelId: model.id,
            actualModelId: null,
            keySlot: null,
            quotaPool: null,
            costTier: getRegisteredModel(model.id)?.costTier ?? "free",
            status:
              err instanceof ModelQuotaExhaustedError
                ? "quota_exhausted"
                : err instanceof ModelRateLimitedError
                  ? "rate_limited"
                  : err.timedOut
                    ? "timeout"
                    : "unavailable",
            latencyMs: Math.max(0, nowFn() - started),
            error: message.slice(0, 300),
          });
          failures.push(message);
          continue;
        }
        throw err;
      }
    }

    throw new AllModelsUnavailableError(`No model could answer. ${failures.join(" | ")}`, attempts);
  }

  // Full central multi-provider, multi-key orchestration path
  const requireStructuredOutput = Boolean(request.jsonSchema);
  const sensitivity = request.sensitivity ?? "standard";
  const requiredCapabilities = request.requiredCapabilities ?? [];
  let candidates: RegisteredModel[];
  if (options.registeredModels) {
    candidates = options.registeredModels.filter((m) => {
      // Unconditionally reject any paid or unverified OpenRouter model — even when injected directly.
      if (m.provider === "openrouter" && !isOpenRouterVerifiedFree(m)) return false;
      if (requireStructuredOutput && !m.capabilities.structuredOutput) return false;
      if (!isPrivacyEligible(m, sensitivity).eligible) return false;
      if (requiredCapabilities.length > 0 && !satisfiesRequiredCapabilities(m, requiredCapabilities).ok) {
        return false;
      }
      return true;
    });
    if (candidates.length === 0) {
      const hasPaidOrUnverifiedOpenRouter = options.registeredModels.some(
        (m) => m.provider === "openrouter" && !isOpenRouterVerifiedFree(m)
      );
      throw new AllModelsUnavailableError(
        hasPaidOrUnverifiedOpenRouter
          ? "OpenRouter paid or unverified models are unconditionally prohibited by PIOS free-only policy."
          : requireStructuredOutput
            ? "No supplied model supports the required structured_outputs format."
            : "No supplied model satisfies policy, privacy, and capability requirements.",
        attempts
      );
    }
  } else if (options.strictSingleModel && request.preferredModelId) {
    const model = getRegisteredModel(request.preferredModelId);
    if (!model) {
      throw new AllModelsUnavailableError(`Unknown model "${request.preferredModelId}".`, attempts);
    }
    const policy = isModelAllowedByPolicy(model, {
      allowPaid: request.allowPaid,
      requireJson: request.expectJson,
      requireStructuredOutput,
      requiredCapabilities,
      sensitivity,
    });
    if (!policy.allowed) {
      throw new AllModelsUnavailableError(policy.reason ?? `Model "${model.id}" is blocked by policy.`, attempts);
    }
    if (!options.providers?.[model.provider] && !isProviderConfigured(model.provider)) {
      throw new AllModelsUnavailableError(
        `Provider "${model.provider}" is not configured (missing API key).`,
        attempts
      );
    }
    candidates = [model];
  } else {
    const selected = getOrchestratedCandidates({
      tier: request.tier,
      task: request.task,
      expectJson: request.expectJson,
      requireStructuredOutput,
      requiredCapabilities,
      sensitivity,
      allowPaid: request.allowPaid,
      preferredProvider: request.preferredProvider,
      preferredModelId: request.preferredModelId,
    });
    candidates = selected.candidates;
  }

  // Filter by daily quota counts (when available) while keeping paid-after-free order intact.
  // For multi-pool Gemini keys, DB model-level cooldowns must not block unrelated pools.
  const usage = options.usage ?? (await readUsageSafely());
  const nonGeminiRoom = filterModelsWithRoom(
    candidates.filter((m) => m.provider !== "gemini"),
    usage,
    new Date(nowMs)
  );
  const geminiRoom = candidates.filter((m) => m.provider === "gemini");
  const roomChecked = [...geminiRoom, ...nonGeminiRoom];
  // Re-apply original candidate priority ordering after room check
  const roomSet = new Set(roomChecked.map((m) => m.id));
  const orderedRoomChecked = candidates.filter((m) => roomSet.has(m.id));
  const freeModels = orderByTransientHealth(
    orderedRoomChecked.filter((m) => m.costTier === "free"),
    nowMs
  );
  const nonFreeModels = orderByTransientHealth(
    orderedRoomChecked.filter((m) => m.costTier !== "free"),
    nowMs
  );
  // ABSOLUTE FREE-ONLY POLICY: OpenRouter paid or unverified models can NEVER run.
  const paidAllowed =
    config.AI_ALLOW_PAID_MODELS === true && request.allowPaid !== false;
  const eligibleNonFree = nonFreeModels.filter((m) => m.provider !== "openrouter");
  const ordered = paidAllowed ? [...freeModels, ...eligibleNonFree] : freeModels;

  if (ordered.length === 0) {
    const msg = paidAllowed
      ? "Every eligible model is used up, unconfigured, or cooling down (paid OpenRouter models are unconditionally prohibited)."
      : "No eligible free model is currently available (paid fallback is disabled; paid OpenRouter models are unconditionally prohibited).";
    throw new AllModelsUnavailableError(msg, attempts);
  }

  const dailySpendCap = config.AI_MAX_DAILY_COST_USD;
  let currentDailySpend: number | null = null;
  const failures: string[] = [];
  const attemptedKeysPerPool = new Set<string>();
  const disabledOpenRouterScopes = new Set<string>();

  outerLoop: for (const model of ordered) {
    if (nowFn() >= deadlineMs) {
      failures.push(`${model.id}: overall request deadline (${totalBudgetMs}ms) reached`);
      attempts.push({
        provider: model.provider,
        requestedModelId: model.id,
        actualModelId: null,
        keySlot: null,
        quotaPool: null,
        costTier: model.costTier,
        status: "timeout",
        latencyMs: 0,
        error: `Overall request deadline (${totalBudgetMs}ms) exceeded before attempt`,
      });
      break;
    }

    if (model.provider === "openrouter" && !isOpenRouterVerifiedFree(model)) {
      attempts.push({
        provider: model.provider,
        requestedModelId: model.id,
        actualModelId: null,
        keySlot: null,
        quotaPool: null,
        costTier: model.costTier,
        status: "blocked_paid",
        failureCategory: "policy_blocked",
        latencyMs: 0,
        error: "Paid or unverified OpenRouter model unconditionally blocked by PIOS free-only policy",
      });
      continue;
    }

    if (model.costTier !== "free") {
      if (!paidAllowed) {
        attempts.push({
          provider: model.provider,
          requestedModelId: model.id,
          actualModelId: null,
          keySlot: null,
          quotaPool: null,
          costTier: model.costTier,
          status: "blocked_paid",
          latencyMs: 0,
          error: "Paid fallback disabled by central policy (AI_ALLOW_PAID_MODELS=false)",
        });
        continue;
      }
      // Fail closed: AI_MAX_DAILY_COST_USD <= 0 forbids paid spend rather than allowing unlimited spend.
      if (!(dailySpendCap > 0)) {
        attempts.push({
          provider: model.provider,
          requestedModelId: model.id,
          actualModelId: null,
          keySlot: null,
          quotaPool: null,
          costTier: model.costTier,
          status: "blocked_paid",
          latencyMs: 0,
          error: `Paid spend blocked: AI_MAX_DAILY_COST_USD=${dailySpendCap} (no paid spend permitted)`,
        });
        failures.push(`${model.id}: daily spend cap is 0 (paid spend disabled)`);
        continue;
      }
      if (currentDailySpend === null) {
        currentDailySpend = await getDailySpendUsd();
      }
      if (currentDailySpend >= dailySpendCap) {
        attempts.push({
          provider: model.provider,
          requestedModelId: model.id,
          actualModelId: null,
          keySlot: null,
          quotaPool: null,
          costTier: model.costTier,
          status: "blocked_paid",
          latencyMs: 0,
          error: `Daily spend cap $${dailySpendCap.toFixed(4)} reached ($${currentDailySpend.toFixed(4)})`,
        });
        failures.push(`${model.id}: daily spend cap reached`);
        continue;
      }
    }

    const provider = resolveProvider(model.provider, options.providers);
    let keySlots: Array<{ slot: string | null; apiKey?: string; quotaPool: string | null }>;
    if (model.provider === "gemini") {
      if (options.geminiKeys) {
        const seenApiKeys = new Set<string>();
        keySlots = options.geminiKeys
          .filter((k) => {
            if (!k.configured || !k.apiKey.trim()) return false;
            const trimmed = k.apiKey.trim();
            if (seenApiKeys.has(trimmed)) return false;
            seenApiKeys.add(trimmed);
            return true;
          })
          .map((k) => ({ slot: k.slot, apiKey: k.apiKey, quotaPool: k.quotaPool }));
      } else {
        keySlots = getEligibleGeminiKeys({
          modelId: model.id,
          preferredKeySlot: request.preferredKeySlot,
          nowMs: nowFn(),
        }).map((k) => ({ slot: k.slot, apiKey: k.apiKey, quotaPool: k.quotaPool }));
      }
    } else {
      keySlots = [{ slot: "openrouter-key-1", apiKey: config.OPENROUTER_API_KEY, quotaPool: "openrouter-default" }];
    }

    if (keySlots.length === 0) {
      failures.push(`${model.id}: no eligible ${model.provider} API key`);
      attempts.push({
        provider: model.provider,
        requestedModelId: model.id,
        actualModelId: null,
        keySlot: null,
        quotaPool: null,
        costTier: model.costTier,
        status: "not_configured",
        latencyMs: 0,
        error: `No eligible ${model.provider} API key configured or all keys failed auth`,
      });
      continue;
    }

    for (const key of keySlots) {
      const attemptNow = nowFn();
      const remainingMs = deadlineMs - attemptNow;
      if (remainingMs <= 0) {
        failures.push(`${model.id}: overall request deadline (${totalBudgetMs}ms) reached`);
        attempts.push({
          provider: model.provider,
          requestedModelId: model.id,
          actualModelId: null,
          keySlot: key.slot,
          quotaPool: key.quotaPool,
          costTier: model.costTier,
          status: "timeout",
          latencyMs: 0,
          error: `Overall request deadline (${totalBudgetMs}ms) exceeded before attempt`,
        });
        break outerLoop;
      }

      // If a quota pool already returned quota_exhausted for this exact model during this request,
      // do not waste another duplicate call on a sibling key sharing the same pool.
      const exhaustedPoolKey = key.quotaPool ? `${key.quotaPool}:${model.id}:exhausted` : null;
      if (exhaustedPoolKey && attemptedKeysPerPool.has(exhaustedPoolKey)) {
        continue;
      }

      // Enforce per-pool RPM and daily RPD limits in memory so one independent pool never blocks another.
      if (key.quotaPool) {
        const dailyUsedInPool = getPoolDailyCount(model.provider, model.id, key.quotaPool, attemptNow);
        if (dailyUsedInPool >= model.requestsPerDay) {
          failures.push(`${model.id}[${key.quotaPool}]: pool daily limit (${model.requestsPerDay}) reached`);
          continue;
        }
        if (!isPoolWithinRpm(model.provider, model.id, key.quotaPool, model.requestsPerMinute, attemptNow)) {
          failures.push(`${model.id}[${key.quotaPool}]: pool RPM limit (${model.requestsPerMinute}) reached`);
          attempts.push({
            provider: model.provider,
            requestedModelId: model.id,
            actualModelId: null,
            keySlot: key.slot,
            quotaPool: key.quotaPool,
            costTier: model.costTier,
            status: "rate_limited",
            latencyMs: 0,
            error: `Per-pool RPM limit (${model.requestsPerMinute}/min) reached for ${key.quotaPool}`,
          });
          continue;
        }
      }

      if (model.provider === "openrouter" && key.slot) {
        const health = getOpenRouterHealth(key.slot);
        if (health.authInvalidUntilMs > attemptNow || disabledOpenRouterScopes.has(`${key.slot}:auth`)) {
          failures.push(`${model.id}[${key.slot}]: OpenRouter auth quarantined`);
          continue;
        }
        if (health.creditsExhaustedUntilMs > attemptNow || disabledOpenRouterScopes.has(`${key.slot}:credits`)) {
          failures.push(`${model.id}[${key.slot}]: OpenRouter credits cooling down`);
          continue;
        }
        if (
          model.costTier === "free" &&
          (health.freeQuotaExhaustedUntilMs > attemptNow || disabledOpenRouterScopes.has(`${key.slot}:free_quota`))
        ) {
          failures.push(`${model.id}[${key.slot}]: OpenRouter free daily quota cooling down`);
          continue;
        }
      }

      const started = nowFn();
      const attemptTimeoutMs = Math.max(1, Math.min(perCallTimeoutMs, remainingMs));
      try {
        const reply = await provider.generate(model.id, {
          ...request,
          timeoutMs: attemptTimeoutMs,
        }, {
          apiKey: key.apiKey,
          keySlot: key.slot ?? undefined,
          quotaPool: key.quotaPool ?? undefined,
        });

        const finishedAt = nowFn();
        const latencyMs = Math.max(0, finishedAt - started);
        const actualModelId = reply.actualModelId || model.id;
        const costUsd =
          typeof reply.estimatedCostUsd === "number" && Number.isFinite(reply.estimatedCostUsd)
            ? reply.estimatedCostUsd
            : estimateCostUsd(model, reply.inputTokens, reply.outputTokens);

        transientCooldownUntil.delete(model.id);
        if (key.quotaPool) {
          recordPoolRequest(model.provider, model.id, key.quotaPool, finishedAt);
        }
        if (model.provider === "gemini" && key.slot) {
          recordGeminiKeySuccess(key.slot, model.id, finishedAt);
        } else if (model.provider === "openrouter" && key.slot) {
          const health = getOpenRouterHealth(key.slot);
          health.authInvalidUntilMs = 0;
        }

        await recordModelRequest(model.id).catch((e) =>
          console.error("could not record request count:", redactSensitiveText(e))
        );

        const trace: AiAttemptTrace = {
          provider: model.provider,
          requestedModelId: model.id,
          actualModelId,
          keySlot: key.slot,
          quotaPool: key.quotaPool,
          costTier: model.costTier,
          status: "ok",
          latencyMs,
          inputTokens: reply.inputTokens,
          outputTokens: reply.outputTokens,
          estimatedCostUsd: costUsd,
        };
        attempts.push(trace);

        if (shouldRecord) {
          await recordAiUsageEntry({
            provider: model.provider,
            requestedModelId: model.id,
            actualModelId,
            keySlot: key.slot,
            quotaPool: key.quotaPool,
            task: request.task ?? "conversation",
            costTier: model.costTier,
            status: "ok",
            latencyMs,
            inputTokens: reply.inputTokens ?? null,
            outputTokens: reply.outputTokens ?? null,
            estimatedCostUsd: costUsd,
            fallbackCount: attempts.length - 1,
            taskId: request.taskId,
            selectionSource: request.selectionSource ?? "legacy",
            dispatcherProvider: request.dispatcherProvider ?? null,
            dispatcherModelId: request.dispatcherModelId ?? null,
            fallbackOccurred: attempts.length > 1 || Boolean(request.fallbackReason),
            fallbackReason:
              request.fallbackReason ??
              (attempts.length > 1 ? attempts[0]?.error ?? attempts[0]?.status ?? null : null),
            validationOutcome: "skipped",
            retryCount: Math.max(0, attempts.length - 1),
          });
        }

        return {
          ...reply,
          provider: model.provider,
          requestedModelId: model.id,
          modelId: actualModelId,
          keySlot: key.slot,
          quotaPool: key.quotaPool,
          costTier: model.costTier,
          latencyMs,
          taskId: request.taskId,
          selectionSource: request.selectionSource ?? "legacy",
          dispatcherProvider: request.dispatcherProvider ?? null,
          dispatcherModelId: request.dispatcherModelId ?? null,
          fallbackOccurred: attempts.length > 1 || Boolean(request.fallbackReason),
          fallbackReason:
            request.fallbackReason ??
            (attempts.length > 1 ? attempts[0]?.error ?? attempts[0]?.status ?? null : null),
          validationOutcome: "skipped",
          retryCount: Math.max(0, attempts.length - 1),
          attempts,
        };
      } catch (err) {
        const latencyMs = Math.max(0, nowFn() - started);
        const message = err instanceof Error ? redactSensitiveText(err, { maxLength: 300 }) : "unknown AI error";
        let status: AiAttemptStatus = "unavailable";
        let failureCategory: AiFailureCategory = "provider_failure";
        let retryAfterMs: number | null = null;
        let stopModelRetries = false;

        if (err instanceof PaidModelBlockedError) {
          status = "blocked_paid";
          failureCategory = "policy_blocked";
          stopModelRetries = true;
          console.warn(`[ai] ${model.provider}/${model.id} blocked by free-only policy: ${message}`);
        } else if (err instanceof ModelAuthError) {
          status = "auth_error";
          if (model.provider === "gemini" && key.slot) {
            recordGeminiKeyAuthError(key.slot, message, nowFn());
          } else if (model.provider === "openrouter" && key.slot) {
            disabledOpenRouterScopes.add(`${key.slot}:auth`);
            getOpenRouterHealth(key.slot).authInvalidUntilMs = nowFn() + OPENROUTER_AUTH_QUARANTINE_MS;
          }
          console.warn(`[ai] ${model.provider}/${model.id} (${key.slot ?? "default"}) auth error: ${message}`);
        } else if (err instanceof ModelQuotaExhaustedError) {
          status = "quota_exhausted";
          retryAfterMs = err.retryAfterMs;
          if (exhaustedPoolKey) attemptedKeysPerPool.add(exhaustedPoolKey);
          if (model.provider === "gemini" && key.slot) {
            recordGeminiKeyRateLimit({
              slot: key.slot,
              modelId: model.id,
              isQuotaExhausted: true,
              retryAfterMs,
              nowMs: nowFn(),
            });
          } else {
            const cooldownMs = Math.min(60 * 60_000, Math.max(1000, retryAfterMs ?? OPENROUTER_FREE_QUOTA_COOLDOWN_MS));
            transientCooldownUntil.set(model.id, nowFn() + cooldownMs);
            await markModelRateLimited(model.id).catch(() => {});
            if (model.provider === "openrouter" && key.slot) {
              const health = getOpenRouterHealth(key.slot);
              if (/insufficient\s+credits|payment\s+required|\b402\b/i.test(message)) {
                disabledOpenRouterScopes.add(`${key.slot}:credits`);
                health.creditsExhaustedUntilMs = nowFn() + Math.min(60 * 60_000, Math.max(1000, retryAfterMs ?? OPENROUTER_CREDITS_COOLDOWN_MS));
              } else if (/free-models-per-day|per\s*day|daily/i.test(message)) {
                disabledOpenRouterScopes.add(`${key.slot}:free_quota`);
                health.freeQuotaExhaustedUntilMs = nowFn() + cooldownMs;
              }
            }
          }
          console.warn(`[ai] ${model.provider}/${model.id} (${key.slot ?? "default"}) quota exhausted: ${message}`);
        } else if (err instanceof ModelRateLimitedError) {
          status = "rate_limited";
          retryAfterMs = err.retryAfterMs;
          if (model.provider === "gemini" && key.slot) {
            recordGeminiKeyRateLimit({
              slot: key.slot,
              modelId: model.id,
              isQuotaExhausted: false,
              retryAfterMs,
              nowMs: nowFn(),
            });
          } else {
            const cooldownMs = Math.min(15 * 60_000, Math.max(1000, retryAfterMs ?? TRANSIENT_COOLDOWN_MS));
            transientCooldownUntil.set(model.id, nowFn() + cooldownMs);
            // Avoid a 5-minute DB lockout when OpenRouter only requested a brief Retry-After burst cooldown.
            if (!retryAfterMs || retryAfterMs >= 60_000) {
              await markModelRateLimited(model.id).catch(() => {});
            }
          }
          console.warn(`[ai] ${model.provider}/${model.id} (${key.slot ?? "default"}) rate limited: ${message}`);
        } else if (err instanceof ModelUnavailableError) {
          status = err.timedOut ? "timeout" : err.statusCode === 404 ? "not_found" : "unavailable";
          const isModelLevelOutage =
            typeof err.statusCode === "number" &&
            (err.statusCode === 400 || err.statusCode === 404 || err.statusCode >= 500);
          if (err.temporary) {
            transientCooldownUntil.set(model.id, nowFn() + TRANSIENT_COOLDOWN_MS);
            if (model.provider === "gemini" && key.slot && !isModelLevelOutage) {
              recordGeminiKeyTransientError({ slot: key.slot, modelId: model.id, errorKind: status, nowMs: nowFn() });
            }
          } else if (model.provider !== "gemini") {
            await markModelRateLimited(model.id).catch(() => {});
          }
          stopModelRetries = isModelLevelOutage || err.timedOut;
          console.warn(`[ai] ${model.provider}/${model.id} (${key.slot ?? "default"}) failed: ${message}`);
        } else {
          // Non-recoverable bad request error — still record attempt and rethrow on strict mode.
          status = "unavailable";
          attempts.push({
            provider: model.provider,
            requestedModelId: model.id,
            actualModelId: null,
            keySlot: key.slot,
            quotaPool: key.quotaPool,
            costTier: model.costTier,
            status,
            latencyMs,
            error: message.slice(0, 300),
          });
          if (shouldRecord) {
            await recordAiUsageEntry({
              provider: model.provider,
              requestedModelId: model.id,
              actualModelId: null,
              keySlot: key.slot,
              quotaPool: key.quotaPool,
              task: request.task ?? "conversation",
              costTier: model.costTier,
              status,
              latencyMs,
              fallbackCount: attempts.length - 1,
              errorSummary: message.slice(0, 300),
            });
          }
          throw err;
        }

        const trace: AiAttemptTrace = {
          provider: model.provider,
          requestedModelId: model.id,
          actualModelId: null,
          keySlot: key.slot,
          quotaPool: key.quotaPool,
          costTier: model.costTier,
          status,
          failureCategory,
          latencyMs,
          retryAfterMs,
          error: message.slice(0, 300),
        };
        attempts.push(trace);
        failures.push(`${model.provider}/${model.id}[${key.slot ?? "default"}]: ${message}`);

        if (shouldRecord) {
          await recordAiUsageEntry({
            provider: model.provider,
            requestedModelId: model.id,
            actualModelId: null,
            keySlot: key.slot,
            quotaPool: key.quotaPool,
            task: request.task ?? "conversation",
            costTier: model.costTier,
            status,
            latencyMs,
            fallbackCount: attempts.length - 1,
            errorSummary: message.slice(0, 300),
            taskId: request.taskId,
            selectionSource: request.selectionSource ?? "legacy",
            dispatcherProvider: request.dispatcherProvider ?? null,
            dispatcherModelId: request.dispatcherModelId ?? null,
            fallbackOccurred: attempts.length > 1,
            fallbackReason: message.slice(0, 200),
            failureCategory,
            retryCount: Math.max(0, attempts.length - 1),
          });
        }

        if (stopModelRetries) break;
      }
    }
  }

  const exhaustedMessage = paidAllowed
    ? `No eligible model could answer. ${failures.join(" | ")}`
    : `No eligible free model is currently available (paid fallback is disabled). ${failures.join(" | ")}`;
  throw new AllModelsUnavailableError(exhaustedMessage, attempts);
}
