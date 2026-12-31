import { config } from "../config.js";

export type GeminiKeySlot = {
  slot: "gemini-key-1" | "gemini-key-2" | "gemini-key-3" | "gemini-key-4";
  envName: string;
  apiKey: string;
  quotaPool: string;
  configured: boolean;
};

export type GeminiKeyHealthSnapshot = {
  slot: string;
  envName: string;
  quotaPool: string;
  configured: boolean;
  duplicateOfSlot: string | null;
  authInvalid: boolean;
  authErrorMessage: string | null;
  cooldownUntil: string | null;
  modelCooldowns: Record<string, string>;
  quotaPoolCooldownUntil: string | null;
  requestsSucceeded: number;
  requestsFailed: number;
  lastUsedAt: string | null;
  lastErrorKind: string | null;
};

type KeyHealthState = {
  authInvalid: boolean;
  authErrorMessage: string | null;
  cooldownUntilMs: number;
  modelCooldownUntilMs: Map<string, number>;
  requestsSucceeded: number;
  requestsFailed: number;
  lastUsedAtMs: number | null;
  lastErrorKind: string | null;
};

const keyHealth = new Map<string, KeyHealthState>();
const quotaPoolCooldownUntilMs = new Map<string, number>();

export const DEFAULT_KEY_RATE_LIMIT_COOLDOWN_MS = 60_000;
export const DEFAULT_KEY_QUOTA_COOLDOWN_MS = 15 * 60_000;
export const DEFAULT_KEY_TRANSIENT_COOLDOWN_MS = 30_000;

let testKeyOverride: GeminiKeySlot[] | null = null;

export function setGeminiKeysForTest(keys: GeminiKeySlot[] | null): void {
  testKeyOverride = keys;
}

export function clearGeminiKeyHealthForTest(): void {
  keyHealth.clear();
  quotaPoolCooldownUntilMs.clear();
}

function getOrCreateState(slot: string): KeyHealthState {
  let state = keyHealth.get(slot);
  if (!state) {
    state = {
      authInvalid: false,
      authErrorMessage: null,
      cooldownUntilMs: 0,
      modelCooldownUntilMs: new Map(),
      requestsSucceeded: 0,
      requestsFailed: 0,
      lastUsedAtMs: null,
      lastErrorKind: null,
    };
    keyHealth.set(slot, state);
  }
  return state;
}

/**
 * Returns the configured Gemini key slots WITHOUT exposing secrets to logs or APIs.
 * Actual runtime mapping:
 *   gemini-key-1 <- GEMINI_API_KEY1
 *   gemini-key-2 <- GEMINI_API_KEY_2
 *   gemini-key-3 <- GEMINI_API_KEY_1
 *   gemini-key-4 <- GEMINI_API_KEY_3
 * Generic GEMINI_API_KEY is intentionally never mapped to any slot.
 */
export function getGeminiKeySlots(): GeminiKeySlot[] {
  if (testKeyOverride) return testKeyOverride;
  return [
    {
      slot: "gemini-key-1",
      envName: "GEMINI_API_KEY1",
      apiKey: config.GEMINI_API_KEY1,
      quotaPool: config.GEMINI_KEY_1_QUOTA_POOL,
      configured: Boolean(config.GEMINI_API_KEY1),
    },
    {
      slot: "gemini-key-2",
      envName: "GEMINI_API_KEY_2",
      apiKey: config.GEMINI_API_KEY_2,
      quotaPool: config.GEMINI_KEY_2_QUOTA_POOL,
      configured: Boolean(config.GEMINI_API_KEY_2),
    },
    {
      slot: "gemini-key-3",
      envName: "GEMINI_API_KEY_1",
      apiKey: config.GEMINI_API_KEY_1,
      quotaPool: config.GEMINI_KEY_3_QUOTA_POOL,
      configured: Boolean(config.GEMINI_API_KEY_1),
    },
    {
      slot: "gemini-key-4",
      envName: "GEMINI_API_KEY_3",
      apiKey: config.GEMINI_API_KEY_3,
      quotaPool: config.GEMINI_KEY_4_QUOTA_POOL,
      configured: Boolean(config.GEMINI_API_KEY_3),
    },
  ];
}

function detectDuplicateKeySlots(slots: GeminiKeySlot[]): Map<string, string> {
  const firstSlotByKey = new Map<string, string>();
  const duplicateOf = new Map<string, string>();
  for (const entry of slots) {
    if (!entry.configured) continue;
    const trimmed = entry.apiKey.trim();
    if (!trimmed) continue;
    const existing = firstSlotByKey.get(trimmed);
    if (existing) {
      duplicateOf.set(entry.slot, existing);
    } else {
      firstSlotByKey.set(trimmed, entry.slot);
    }
  }
  return duplicateOf;
}

export function getFirstConfiguredGeminiKey(params: {
  modelId?: string;
  preferredKeySlot?: string;
  nowMs?: number;
} = {}): GeminiKeySlot | undefined {
  const eligible = getEligibleGeminiKeys(params);
  if (eligible.length > 0) return eligible[0];
  const configured = getGeminiKeySlots().filter((k) => k.configured && k.apiKey.trim().length > 0);
  return configured[0];
}

export function getEligibleGeminiKeys(params: {
  modelId?: string;
  preferredKeySlot?: string;
  nowMs?: number;
} = {}): GeminiKeySlot[] {
  const nowMs = params.nowMs ?? Date.now();
  const allSlots = getGeminiKeySlots();
  const configured = allSlots.filter((k) => k.configured && k.apiKey.trim().length > 0);
  if (configured.length === 0) return [];

  // Identify duplicate raw key values without logging/exposing them.
  // Also propagate auth quarantine across slots that share the exact same invalid credential.
  const duplicateOf = detectDuplicateKeySlots(configured);
  const authInvalidKeys = new Set<string>();
  for (const key of configured) {
    if (getOrCreateState(key.slot).authInvalid) {
      authInvalidKeys.add(key.apiKey.trim());
    }
  }

  const healthy: GeminiKeySlot[] = [];
  const cooling: Array<{ key: GeminiKeySlot; until: number }> = [];

  for (const key of configured) {
    const trimmedKey = key.apiKey.trim();
    const state = getOrCreateState(key.slot);
    if (state.authInvalid || authInvalidKeys.has(trimmedKey)) {
      // Invalid credentials are NEVER retried as temporary quota failures.
      continue;
    }
    if (duplicateOf.has(key.slot)) {
      // Skip duplicate API key values so the same credential is not spammed under another slot label.
      continue;
    }

    const poolKey = params.modelId ? `${key.quotaPool}:${params.modelId}` : key.quotaPool;
    const modelUntil = params.modelId ? state.modelCooldownUntilMs.get(params.modelId) ?? 0 : 0;
    const poolUntil = quotaPoolCooldownUntilMs.get(poolKey) ?? 0;
    const effectiveUntil = Math.max(state.cooldownUntilMs, modelUntil, poolUntil);

    if (effectiveUntil > nowMs) {
      cooling.push({ key, until: effectiveUntil });
    } else {
      if (state.cooldownUntilMs > 0 && state.cooldownUntilMs <= nowMs) state.cooldownUntilMs = 0;
      if (params.modelId && modelUntil > 0 && modelUntil <= nowMs) {
        state.modelCooldownUntilMs.delete(params.modelId);
      }
      if (poolUntil > 0 && poolUntil <= nowMs) {
        quotaPoolCooldownUntilMs.delete(poolKey);
      }
      healthy.push(key);
    }
  }

  const prioritizeSlot = (list: GeminiKeySlot[]): GeminiKeySlot[] => {
    if (!params.preferredKeySlot) return list;
    return [...list].sort((a, b) => {
      if (a.slot === params.preferredKeySlot) return -1;
      if (b.slot === params.preferredKeySlot) return 1;
      return 0;
    });
  };

  if (healthy.length > 0) return prioritizeSlot(healthy);

  // Deduplicate shared quota pools when all keys are cooling so we don't spam the same exhausted pool.
  cooling.sort((a, b) => {
    if (params.preferredKeySlot) {
      if (a.key.slot === params.preferredKeySlot && b.key.slot !== params.preferredKeySlot) return -1;
      if (b.key.slot === params.preferredKeySlot && a.key.slot !== params.preferredKeySlot) return 1;
    }
    return a.until - b.until;
  });
  const seenPools = new Set<string>();
  const dedupedCooling: GeminiKeySlot[] = [];
  for (const entry of cooling) {
    if (seenPools.has(entry.key.quotaPool)) continue;
    seenPools.add(entry.key.quotaPool);
    dedupedCooling.push(entry.key);
  }
  return prioritizeSlot(dedupedCooling);
}

export function recordGeminiKeySuccess(slot: string, modelId: string, nowMs = Date.now()): void {
  const state = getOrCreateState(slot);
  state.requestsSucceeded += 1;
  state.lastUsedAtMs = nowMs;
  state.lastErrorKind = null;
  state.cooldownUntilMs = 0;
  state.modelCooldownUntilMs.delete(modelId);

  const keyInfo = getGeminiKeySlots().find((k) => k.slot === slot);
  if (keyInfo) {
    quotaPoolCooldownUntilMs.delete(`${keyInfo.quotaPool}:${modelId}`);
  }
}

function sanitizeAuthMessage(slot: string, message: string): string {
  let clean = message
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED]")
    .replace(/sk-or-[0-9A-Za-z_-]{6,}/g, "[REDACTED]")
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, "Bearer [REDACTED]");
  const keyInfo = getGeminiKeySlots().find((k) => k.slot === slot);
  if (keyInfo?.apiKey) {
    clean = clean.split(keyInfo.apiKey).join("[REDACTED]");
  }
  return clean.slice(0, 200);
}

export function recordGeminiKeyAuthError(slot: string, message: string, nowMs = Date.now()): void {
  const state = getOrCreateState(slot);
  state.requestsFailed += 1;
  state.lastUsedAtMs = nowMs;
  state.lastErrorKind = "auth_error";
  state.authInvalid = true;
  state.authErrorMessage = sanitizeAuthMessage(slot, message);
}

export function recordGeminiKeyRateLimit(params: {
  slot: string;
  modelId: string;
  isQuotaExhausted: boolean;
  retryAfterMs?: number | null;
  nowMs?: number;
}): void {
  const nowMs = params.nowMs ?? Date.now();
  const state = getOrCreateState(params.slot);
  state.requestsFailed += 1;
  state.lastUsedAtMs = nowMs;
  state.lastErrorKind = params.isQuotaExhausted ? "quota_exhausted" : "rate_limited";

  const duration =
    params.retryAfterMs ??
    (params.isQuotaExhausted ? DEFAULT_KEY_QUOTA_COOLDOWN_MS : DEFAULT_KEY_RATE_LIMIT_COOLDOWN_MS);
  const until = nowMs + duration;
  state.modelCooldownUntilMs.set(params.modelId, until);

  const keyInfo = getGeminiKeySlots().find((k) => k.slot === params.slot);
  if (keyInfo) {
    const poolKey = `${keyInfo.quotaPool}:${params.modelId}`;
    const existing = quotaPoolCooldownUntilMs.get(poolKey) ?? 0;
    if (until > existing) {
      quotaPoolCooldownUntilMs.set(poolKey, until);
    }
  }
}

export function recordGeminiKeyTransientError(params: {
  slot: string;
  modelId: string;
  errorKind: string;
  nowMs?: number;
}): void {
  const nowMs = params.nowMs ?? Date.now();
  const state = getOrCreateState(params.slot);
  state.requestsFailed += 1;
  state.lastUsedAtMs = nowMs;
  state.lastErrorKind = params.errorKind;
  state.modelCooldownUntilMs.set(params.modelId, nowMs + DEFAULT_KEY_TRANSIENT_COOLDOWN_MS);
}

/**
 * Returns safe, redacted diagnostics for all 4 Gemini key slots (NEVER includes key values).
 */
export function getGeminiKeyHealthSnapshots(nowMs = Date.now()): GeminiKeyHealthSnapshot[] {
  const slots = getGeminiKeySlots();
  const duplicateOf = detectDuplicateKeySlots(slots);
  return slots.map((key) => {
    const state = getOrCreateState(key.slot);
    const modelCooldowns: Record<string, string> = {};
    for (const [modelId, until] of state.modelCooldownUntilMs.entries()) {
      if (until > nowMs) modelCooldowns[modelId] = new Date(until).toISOString();
    }
    let poolCooldown: string | null = null;
    for (const [poolKey, until] of quotaPoolCooldownUntilMs.entries()) {
      if (poolKey.startsWith(`${key.quotaPool}:`) && until > nowMs) {
        poolCooldown = new Date(until).toISOString();
        break;
      }
    }
    return {
      slot: key.slot,
      envName: key.envName,
      quotaPool: key.quotaPool,
      configured: key.configured,
      duplicateOfSlot: duplicateOf.get(key.slot) ?? null,
      authInvalid: state.authInvalid,
      authErrorMessage: state.authErrorMessage,
      cooldownUntil: state.cooldownUntilMs > nowMs ? new Date(state.cooldownUntilMs).toISOString() : null,
      modelCooldowns,
      quotaPoolCooldownUntil: poolCooldown,
      requestsSucceeded: state.requestsSucceeded,
      requestsFailed: state.requestsFailed,
      lastUsedAt: state.lastUsedAtMs ? new Date(state.lastUsedAtMs).toISOString() : null,
      lastErrorKind: state.lastErrorKind,
    };
  });
}

export function getSharedQuotaPoolSummary(): {
  configuredCount: number;
  uniqueKeyCount: number;
  duplicateKeyCount: number;
  distinctPoolCount: number;
  sharesQuotaPool: boolean;
} {
  const configured = getGeminiKeySlots().filter((k) => k.configured && k.apiKey.trim().length > 0);
  const duplicateOf = detectDuplicateKeySlots(configured);
  const uniqueConfigured = configured.filter((k) => !duplicateOf.has(k.slot));
  const distinctPools = new Set(uniqueConfigured.map((k) => k.quotaPool));
  return {
    configuredCount: configured.length,
    uniqueKeyCount: uniqueConfigured.length,
    duplicateKeyCount: duplicateOf.size,
    distinctPoolCount: distinctPools.size,
    sharesQuotaPool: uniqueConfigured.length > 1 && distinctPools.size < uniqueConfigured.length,
  };
}
