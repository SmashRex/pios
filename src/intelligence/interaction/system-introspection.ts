import { desc } from "drizzle-orm";
import {
  currentQuotaDay,
} from "../../ai/available-gemini-models.js";
import {
  getOrchestratedCandidates,
  MODEL_REGISTRY,
  type RegisteredModel,
} from "../../ai/model-registry.js";
import { getUsageForToday, type UsageRow } from "../../ai/count-model-requests.js";
import { config, isDatabaseConfigured, isEmailConfigured, isGeminiConfigured, isOpenRouterConfigured } from "../../config.js";
import { getSharedQuotaPoolSummary } from "../../ai/gemini-keys.js";
import { db } from "../../db/client.js";
import { briefs, newsSources } from "../../db/schema.js";
import { PLAYBOOK_REGISTRY } from "../playbooks/registry.js";

export type NewsSourceSummary = {
  name: string;
  trustTier: number;
  enabled: boolean;
  consecutiveFailures: number;
  lastSuccessAt: Date | null;
};

export type SystemIntrospectionSnapshot = {
  aiConfigured: boolean;
  databaseConfigured: boolean;
  telegramMode: string;
  documentsEnabled: boolean;
  emailConfigured: boolean;
  timeZone: string;
  quotaDay: string;
  configuredModels: RegisteredModel[];
  taskSelectionOrder: {
    conversationRoutine: string[];
    classificationRoutine: string[];
    briefSelectionHeavy: string[];
    articleExplanationHeavy: string[];
    documentAnalysisHeavy: string[];
  };
  recordedUsageToday: UsageRow[] | null;
  latestBriefModelId: string | null;
  activePlaybooks: Array<{ id: string; name: string }>;
  plannedPlaybooks: Array<{ id: string; name: string }>;
  newsSources: NewsSourceSummary[] | null;
};

export type SystemIntrospectionDependencies = {
  getUsageForToday: () => Promise<UsageRow[]>;
  getLatestBriefModelId: () => Promise<string | null>;
  listNewsSources: () => Promise<NewsSourceSummary[]>;
  isDatabaseConfigured: boolean;
  isGeminiConfigured: boolean;
  isOpenRouterConfigured: boolean;
  isEmailConfigured: boolean;
};

const defaultDeps: SystemIntrospectionDependencies = {
  getUsageForToday: async () => (isDatabaseConfigured ? getUsageForToday() : []),
  getLatestBriefModelId: async () => {
    if (!isDatabaseConfigured) return null;
    const rows = await db
      .select({ modelId: briefs.modelId })
      .from(briefs)
      .orderBy(desc(briefs.createdAt))
      .limit(1);
    return rows[0]?.modelId ?? null;
  },
  listNewsSources: async () => {
    if (!isDatabaseConfigured) return [];
    return db
      .select({
        name: newsSources.name,
        trustTier: newsSources.trustTier,
        enabled: newsSources.enabled,
        consecutiveFailures: newsSources.consecutiveFailures,
        lastSuccessAt: newsSources.lastSuccessAt,
      })
      .from(newsSources)
      .orderBy(newsSources.trustTier, newsSources.name);
  },
  isDatabaseConfigured,
  isGeminiConfigured,
  isOpenRouterConfigured,
  isEmailConfigured,
};

function trustTierLabel(tier: number): string {
  if (tier === 1) return "official";
  if (tier === 2) return "reputable press";
  if (tier === 3) return "community";
  return "other";
}

export async function gatherSystemIntrospection(
  overrides: Partial<SystemIntrospectionDependencies> = {}
): Promise<SystemIntrospectionSnapshot> {
  const deps: SystemIntrospectionDependencies = { ...defaultDeps, ...overrides };

  let recordedUsageToday: UsageRow[] | null = null;
  let latestBriefModelId: string | null = null;
  let sources: NewsSourceSummary[] | null = null;

  if (deps.isDatabaseConfigured) {
    try {
      const [usage, briefModel, sourceRows] = await Promise.all([
        deps.getUsageForToday(),
        deps.getLatestBriefModelId(),
        deps.listNewsSources(),
      ]);
      recordedUsageToday = usage;
      latestBriefModelId = briefModel;
      sources = sourceRows;
    } catch {
      // Fall back gracefully without fabricating DB telemetry
    }
  }

  return {
    aiConfigured: deps.isGeminiConfigured || deps.isOpenRouterConfigured,
    databaseConfigured: deps.isDatabaseConfigured,
    telegramMode: config.TELEGRAM_MODE,
    documentsEnabled: config.DOCUMENTS_ENABLED,
    emailConfigured: deps.isEmailConfigured,
    timeZone: config.OWNER_TIME_ZONE || "Africa/Lagos",
    quotaDay: currentQuotaDay(),
    configuredModels: [...MODEL_REGISTRY],
    taskSelectionOrder: {
      conversationRoutine: getOrchestratedCandidates({ tier: "routine", task: "conversation" }).candidates.map((m) => m.id),
      classificationRoutine: getOrchestratedCandidates({ tier: "routine", task: "classification" }).candidates.map((m) => m.id),
      briefSelectionHeavy: getOrchestratedCandidates({ tier: "heavy", task: "brief_selection" }).candidates.map((m) => m.id),
      articleExplanationHeavy: getOrchestratedCandidates({ tier: "heavy", task: "article_explanation" }).candidates.map((m) => m.id),
      documentAnalysisHeavy: getOrchestratedCandidates({ tier: "heavy", task: "document_analysis" }).candidates.map((m) => m.id),
    },
    recordedUsageToday,
    latestBriefModelId,
    activePlaybooks: PLAYBOOK_REGISTRY.filter((p) => p.status === "active").map((p) => ({
      id: p.id,
      name: p.name,
    })),
    plannedPlaybooks: PLAYBOOK_REGISTRY.filter((p) => p.status === "planned").map((p) => ({
      id: p.id,
      name: p.name,
    })),
    newsSources: sources,
  };
}

export function formatSystemIntrospectionResponse(
  snapshot: SystemIntrospectionSnapshot,
  question: string
): string {
  const lower = question.toLowerCase();
  const asksModel = /\b(ai\s+model|models?|gemini|llm|which\s+ai|what\s+engine)\b/.test(lower);
  const asksFeeds = /\b(feeds?|sources?|sites?|rss|atom|monitor(?:ing)?\s+sources?)\b/.test(lower);

  const lines: string[] = [];

  if (asksModel) {
    const poolSummary = getSharedQuotaPoolSummary();
    lines.push("**🧠 PIOS AI Model Configuration & Runtime Routing**", "");
    lines.push(
      `• **Providers:** Gemini API (${isGeminiConfigured ? "configured" : "not configured"}, ${poolSummary.configuredCount} slot(s), ${poolSummary.distinctPoolCount} distinct pool(s)${poolSummary.duplicateKeyCount > 0 ? `, ${poolSummary.duplicateKeyCount} duplicate key(s)` : ""}), OpenRouter (${isOpenRouterConfigured ? "configured" : "not configured"}, free-only) | Paid OpenRouter models: unconditionally prohibited`
    );
    lines.push(
      `• **Configured catalog:** ${snapshot.configuredModels.length} model(s) — ${snapshot.configuredModels
        .map((m) => `${m.id} (${m.provider}, ${m.costTier}${m.catalogOnly ? ", catalogue-only" : ""}, ${m.tier}, ${m.requestsPerDay}/day)`)
        .join("; ")}`
    );
    const fmtOrder = (ids: string[]) => (ids.length > 0 ? ids.join(" → ") : "none (no eligible provider configured)");
    lines.push("", "**Task-selected order:**");
    lines.push(
      `• Routine conversation & intent: ${fmtOrder(snapshot.taskSelectionOrder.conversationRoutine)}`
    );
    lines.push(
      `• Story explanation: ${fmtOrder(snapshot.taskSelectionOrder.articleExplanationHeavy)}`
    );
    lines.push(
      `• Daily brief selection: ${fmtOrder(snapshot.taskSelectionOrder.briefSelectionHeavy)}`
    );
    lines.push(
      `• Heavy document analysis (strict): ${fmtOrder(snapshot.taskSelectionOrder.documentAnalysisHeavy)}`
    );
    lines.push("", `**Recorded usage (quota day ${snapshot.quotaDay}):**`);
    if (snapshot.recordedUsageToday === null) {
      lines.push("• No database usage telemetry is available in this runtime.");
    } else if (snapshot.recordedUsageToday.length === 0) {
      lines.push("• 0 model requests recorded so far today.");
    } else {
      for (const row of snapshot.recordedUsageToday) {
        const cooldownNote = row.lastRateLimitedAt
          ? ` (last rate-limit: ${row.lastRateLimitedAt.toISOString().slice(0, 16)}Z)`
          : "";
        lines.push(`• ${row.modelId}: ${row.requestCount} request(s)${cooldownNote}`);
      }
    }
    if (snapshot.latestBriefModelId) {
      lines.push(`• Latest brief generation recorded model: ${snapshot.latestBriefModelId}`);
    }
    return lines.join("\n");
  }

  if (asksFeeds) {
    lines.push("**📰 Configured News Sources**", "");
    if (!snapshot.newsSources) {
      lines.push("• Database source list is unavailable in this runtime.");
    } else if (snapshot.newsSources.length === 0) {
      lines.push("• No news sources are currently configured.");
    } else {
      const enabled = snapshot.newsSources.filter((s) => s.enabled);
      const failing = enabled.filter((s) => s.consecutiveFailures > 0);
      lines.push(
        `Tracking ${enabled.length} enabled source(s) (${failing.length} currently reporting fetch errors):`,
        ""
      );
      for (const src of snapshot.newsSources) {
        const status = !src.enabled
          ? "disabled"
          : src.consecutiveFailures > 0
            ? `failing (${src.consecutiveFailures} error(s))`
            : "healthy";
        lines.push(`• **${src.name}** (${trustTierLabel(src.trustTier)}) — ${status}`);
      }
    }
    return lines.join("\n");
  }

  lines.push("**⚙️ PIOS Runtime Overview**", "");
  lines.push(
    `• **Telegram mode:** ${snapshot.telegramMode} | **Time zone:** ${snapshot.timeZone}`
  );
  lines.push(
    `• **AI routine primary:** ${snapshot.taskSelectionOrder.conversationRoutine[0] ?? "unconfigured"} (${snapshot.aiConfigured ? "configured" : "unconfigured"})`
  );
  lines.push(
    `• **Active playbooks (${snapshot.activePlaybooks.length}):** ${snapshot.activePlaybooks
      .map((p) => p.name)
      .join(", ")}`
  );
  lines.push(
    `• **Planned playbooks (${snapshot.plannedPlaybooks.length}, not yet active):** ${snapshot.plannedPlaybooks
      .map((p) => p.name)
      .join(", ")}`
  );
  if (snapshot.newsSources) {
    const enabledCount = snapshot.newsSources.filter((s) => s.enabled).length;
    lines.push(`• **Stored news sources:** ${enabledCount} enabled`);
  }
  lines.push(
    `• **Documents upload/search:** ${snapshot.documentsEnabled ? "enabled" : "disabled"} | **Brief email:** ${snapshot.emailConfigured ? "configured" : "not configured"}`
  );
  lines.push(
    "",
    "ℹ️ Ask \"what AI model are you using?\" for routing details, or \"which feeds do you track?\" for feed health."
  );

  return lines.join("\n");
}
