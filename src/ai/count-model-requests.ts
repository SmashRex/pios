import { eq, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { geminiModelDailyUsage } from "../db/schema.js";
import { currentQuotaDay, type GeminiModel } from "./available-gemini-models.js";

export const RATE_LIMIT_COOLDOWN_MINUTES = 5;

export type UsageRow = {
  modelId: string;
  requestCount: number;
  lastRateLimitedAt: Date | null;
};

// Adds 1 to this model's request count for today's quota day.
export async function recordModelRequest(modelId: string) {
  await db
    .insert(geminiModelDailyUsage)
    .values({ modelId, quotaDay: currentQuotaDay(), requestCount: 1 })
    .onConflictDoUpdate({
      target: [geminiModelDailyUsage.modelId, geminiModelDailyUsage.quotaDay],
      set: {
        requestCount: sql`${geminiModelDailyUsage.requestCount} + 1`,
        updatedAt: new Date(),
      },
    });
}

// Remembers that Google refused a request for this model (a 429 error).
export async function markModelRateLimited(modelId: string) {
  const now = new Date();
  await db
    .insert(geminiModelDailyUsage)
    .values({
      modelId,
      quotaDay: currentQuotaDay(),
      requestCount: 0,
      lastRateLimitedAt: now,
    })
    .onConflictDoUpdate({
      target: [geminiModelDailyUsage.modelId, geminiModelDailyUsage.quotaDay],
      set: { lastRateLimitedAt: now, updatedAt: now },
    });
}

export async function getUsageForToday(): Promise<UsageRow[]> {
  return db
    .select({
      modelId: geminiModelDailyUsage.modelId,
      requestCount: geminiModelDailyUsage.requestCount,
      lastRateLimitedAt: geminiModelDailyUsage.lastRateLimitedAt,
    })
    .from(geminiModelDailyUsage)
    .where(eq(geminiModelDailyUsage.quotaDay, currentQuotaDay()));
}

// Keeps only the models that still look usable right now.
export function filterModelsWithRoom<T extends { id: string; requestsPerDay: number }>(
  models: T[],
  usage: UsageRow[],
  now: Date = new Date()
): T[] {
  return models.filter((model) => {
    const row = usage.find((u) => u.modelId === model.id);
    if (!row) return true;
    if (row.requestCount >= model.requestsPerDay) return false;
    if (row.lastRateLimitedAt) {
      const minutesSince = (now.getTime() - row.lastRateLimitedAt.getTime()) / 60_000;
      if (minutesSince < RATE_LIMIT_COOLDOWN_MINUTES) return false;
    }
    return true;
  });
}

// In-memory quota-pool-aware RPM and daily counters (avoids DB schema migration
// while preventing one independent quota pool from blocking unrelated pools).
const poolMinuteBuckets = new Map<string, number[]>();
const poolDailyCounts = new Map<string, { quotaDay: string; count: number }>();
const RPM_WINDOW_MS = 60_000;

export function clearPoolUsageForTest(): void {
  poolMinuteBuckets.clear();
  poolDailyCounts.clear();
}

function poolScopeKey(provider: string, modelId: string, quotaPool: string): string {
  return `${provider}:${modelId}:${quotaPool}`;
}

export function recordPoolRequest(
  provider: string,
  modelId: string,
  quotaPool: string,
  nowMs = Date.now()
): void {
  const key = poolScopeKey(provider, modelId, quotaPool);
  const cutoff = nowMs - RPM_WINDOW_MS;
  const bucket = (poolMinuteBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
  bucket.push(nowMs);
  poolMinuteBuckets.set(key, bucket);

  const day = currentQuotaDay(new Date(nowMs));
  const current = poolDailyCounts.get(key);
  if (!current || current.quotaDay !== day) {
    poolDailyCounts.set(key, { quotaDay: day, count: 1 });
  } else {
    current.count += 1;
  }
}

export function isPoolWithinRpm(
  provider: string,
  modelId: string,
  quotaPool: string,
  requestsPerMinute: number,
  nowMs = Date.now()
): boolean {
  if (!Number.isFinite(requestsPerMinute) || requestsPerMinute <= 0) return true;
  const key = poolScopeKey(provider, modelId, quotaPool);
  const cutoff = nowMs - RPM_WINDOW_MS;
  const active = (poolMinuteBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
  poolMinuteBuckets.set(key, active);
  return active.length < requestsPerMinute;
}

export function getPoolDailyCount(
  provider: string,
  modelId: string,
  quotaPool: string,
  nowMs = Date.now()
): number {
  const key = poolScopeKey(provider, modelId, quotaPool);
  const day = currentQuotaDay(new Date(nowMs));
  const current = poolDailyCounts.get(key);
  if (!current || current.quotaDay !== day) return 0;
  return current.count;
}