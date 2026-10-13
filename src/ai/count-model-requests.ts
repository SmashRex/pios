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
export function filterModelsWithRoom(
  models: GeminiModel[],
  usage: UsageRow[],
  now: Date = new Date()
): GeminiModel[] {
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