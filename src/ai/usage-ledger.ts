import { eq, sql, desc } from "drizzle-orm";
import { isDatabaseConfigured } from "../config.js";
import { db } from "../db/client.js";
import { aiRequestUsage } from "../db/schema.js";
import { currentQuotaDay } from "./available-gemini-models.js";
import type {
  AiAttemptStatus,
  AiCostTier,
  AiFailureCategory,
  AiSelectionSource,
} from "./ai-provider.js";

export type AiUsageEntry = {
  provider: string;
  requestedModelId: string;
  actualModelId: string | null;
  keySlot: string | null;
  quotaPool: string | null;
  task: string;
  costTier: AiCostTier;
  status: AiAttemptStatus;
  latencyMs: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  estimatedCostUsd?: number | null;
  fallbackCount?: number;
  errorSummary?: string | null;
  quotaDay?: string;
  createdAt?: Date;
  // Additive in-memory observability metadata (no DB schema change required):
  taskId?: string | null;
  selectionSource?: AiSelectionSource | null;
  dispatcherProvider?: string | null;
  dispatcherModelId?: string | null;
  fallbackOccurred?: boolean;
  fallbackReason?: string | null;
  validationOutcome?: "passed" | "failed" | "skipped" | null;
  failureCategory?: AiFailureCategory | null;
  retryCount?: number;
};

const MAX_MEMORY_ENTRIES = 200;
const recentMemoryEntries: AiUsageEntry[] = [];

export function clearMemoryUsageForTest(): void {
  recentMemoryEntries.length = 0;
}

export function getRecentMemoryUsage(limit = 50): AiUsageEntry[] {
  return recentMemoryEntries.slice(0, Math.max(1, Math.min(200, limit)));
}

function redactErrorSummary(summary: string | null | undefined): string | null {
  if (!summary) return null;
  return summary
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED]")
    .replace(/sk-or-[0-9A-Za-z._-]+/g, "[REDACTED]")
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, "Bearer [REDACTED]")
    .slice(0, 300);
}

/**
 * Records a single AI provider attempt in memory and (when DATABASE_URL is configured)
 * in the persistent `ai_request_usage` ledger. Never stores prompt text or secrets.
 */
export async function recordAiUsageEntry(entry: AiUsageEntry): Promise<void> {
  const quotaDay = entry.quotaDay ?? currentQuotaDay();
  const normalized: AiUsageEntry = {
    ...entry,
    quotaDay,
    createdAt: entry.createdAt ?? new Date(),
    errorSummary: redactErrorSummary(entry.errorSummary),
    fallbackReason: redactErrorSummary(entry.fallbackReason),
  };

  recentMemoryEntries.unshift(normalized);
  if (recentMemoryEntries.length > MAX_MEMORY_ENTRIES) {
    recentMemoryEntries.length = MAX_MEMORY_ENTRIES;
  }

  if (!isDatabaseConfigured) return;

  try {
    await db.insert(aiRequestUsage).values({
      provider: normalized.provider,
      requestedModelId: normalized.requestedModelId,
      actualModelId: normalized.actualModelId,
      keySlot: normalized.keySlot,
      quotaPool: normalized.quotaPool,
      task: normalized.task,
      costTier: normalized.costTier,
      status: normalized.status,
      latencyMs: Math.max(0, Math.round(normalized.latencyMs)),
      inputTokens: typeof normalized.inputTokens === "number" ? normalized.inputTokens : null,
      outputTokens: typeof normalized.outputTokens === "number" ? normalized.outputTokens : null,
      estimatedCostUsd:
        typeof normalized.estimatedCostUsd === "number" && Number.isFinite(normalized.estimatedCostUsd)
          ? String(normalized.estimatedCostUsd)
          : null,
      fallbackCount: Math.max(0, normalized.fallbackCount ?? 0),
      errorSummary: normalized.errorSummary,
      quotaDay,
      createdAt: normalized.createdAt,
    });
  } catch (err) {
    // Telemetry must never break an otherwise valid user request.
    console.warn("[ai-usage] could not persist ai_request_usage:", (err as Error).message);
  }
}

export async function getDailySpendUsd(quotaDay = currentQuotaDay()): Promise<number> {
  const memorySpend = recentMemoryEntries
    .filter((e) => e.quotaDay === quotaDay && typeof e.estimatedCostUsd === "number")
    .reduce((sum, e) => sum + (e.estimatedCostUsd ?? 0), 0);

  if (!isDatabaseConfigured) return memorySpend;

  try {
    const rows = await db
      .select({
        total: sql<string>`COALESCE(SUM(CAST(${aiRequestUsage.estimatedCostUsd} AS numeric)), 0)`,
      })
      .from(aiRequestUsage)
      .where(eq(aiRequestUsage.quotaDay, quotaDay));
    const dbSpend = Number(rows[0]?.total ?? 0);
    return Number.isFinite(dbSpend) ? Math.max(dbSpend, memorySpend) : memorySpend;
  } catch {
    return memorySpend;
  }
}

export async function getRecentAiUsage(limit = 50): Promise<{
  source: "database" | "memory";
  quotaDay: string;
  dailySpendUsd: number;
  entries: AiUsageEntry[];
}> {
  const safeLimit = Math.max(1, Math.min(200, limit));
  const quotaDay = currentQuotaDay();
  const dailySpendUsd = await getDailySpendUsd(quotaDay);

  if (!isDatabaseConfigured) {
    return {
      source: "memory",
      quotaDay,
      dailySpendUsd,
      entries: getRecentMemoryUsage(safeLimit),
    };
  }

  try {
    const rows = await db
      .select()
      .from(aiRequestUsage)
      .orderBy(desc(aiRequestUsage.createdAt))
      .limit(safeLimit);

    return {
      source: "database",
      quotaDay,
      dailySpendUsd,
      entries: rows.map((r) => ({
        provider: r.provider,
        requestedModelId: r.requestedModelId,
        actualModelId: r.actualModelId,
        keySlot: r.keySlot,
        quotaPool: r.quotaPool,
        task: r.task,
        costTier: r.costTier as AiCostTier,
        status: r.status as AiAttemptStatus,
        latencyMs: r.latencyMs,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        estimatedCostUsd: r.estimatedCostUsd !== null ? Number(r.estimatedCostUsd) : null,
        fallbackCount: r.fallbackCount,
        errorSummary: r.errorSummary,
        quotaDay: r.quotaDay,
        createdAt: r.createdAt,
      })),
    };
  } catch {
    return {
      source: "memory",
      quotaDay,
      dailySpendUsd,
      entries: getRecentMemoryUsage(safeLimit),
    };
  }
}
