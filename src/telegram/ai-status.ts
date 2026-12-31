import { config, isGeminiConfigured, isOpenRouterConfigured } from "../config.js";
import { getDispatcherHealthSnapshot } from "../ai/dispatcher.js";
import { getGeminiKeyHealthSnapshots, getSharedQuotaPoolSummary } from "../ai/gemini-keys.js";
import {
  isOpenRouterVerifiedFree,
  MODEL_REGISTRY,
  UNVERIFIED_MODEL_CANDIDATES,
} from "../ai/model-registry.js";
import { getRecentMemoryUsage } from "../ai/usage-ledger.js";

/**
 * Formats the Telegram `/ai` status report covering all 12 required operational sections.
 * Never exposes API keys or credentials. Explicitly distinguishes PIOS-observed counts
 * and estimated availability from provider-reported quota (which is not exposed by APIs).
 */
export function formatAiStatusReport(nowMs = Date.now()): string {
  const keys = getGeminiKeyHealthSnapshots(nowMs);
  const poolSummary = getSharedQuotaPoolSummary();
  const dispatcher = getDispatcherHealthSnapshot();
  const recent = getRecentMemoryUsage(20);

  const geminiModels = MODEL_REGISTRY.filter((m) => m.provider === "gemini");
  const openRouterFreeModels = MODEL_REGISTRY.filter(
    (m) => m.provider === "openrouter" && isOpenRouterVerifiedFree(m)
  );
  const openRouterBlockedPaid = MODEL_REGISTRY.filter(
    (m) => m.provider === "openrouter" && !isOpenRouterVerifiedFree(m)
  );

  const dispatchEntries = recent.filter((e) => e.task === "dispatch");
  const executionEntries = recent.filter((e) => e.task !== "dispatch");
  const recentFailures = recent.filter((e) => e.status !== "ok");
  const recentFallbacks = recent.filter((e) => e.fallbackOccurred);

  const lines: string[] = [];
  lines.push("PIOS AI Provider & Model Status Report");
  lines.push("(Note: Request counts & cooldowns are PIOS-observed estimates, NOT exact provider remaining quotas.)");
  lines.push("");

  // 1. Gemini provider status
  lines.push(`1. Gemini Provider: ${isGeminiConfigured ? "configured" : "not configured"} (primary)`);

  // 2. Configured Gemini model inventory
  lines.push(
    `2. Gemini Models (${geminiModels.length} registered): ` +
      geminiModels
        .map((m) => `${m.id}${m.catalogOnly ? " [catalogue-only]" : m.lifecycle === "deprecated" ? " [deprecated]" : ""}`)
        .join(", ")
  );

  // 3. Four project/key slots (no secrets!)
  lines.push(
    `3. Gemini Key Slots (${poolSummary.configuredCount}/4 configured, ${poolSummary.uniqueKeyCount} unique, ${poolSummary.distinctPoolCount} distinct pool(s)` +
      `${poolSummary.duplicateKeyCount > 0 ? `, ${poolSummary.duplicateKeyCount} duplicate` : ""}):`
  );
  for (const k of keys) {
    const status = !k.configured
      ? "missing"
      : k.authInvalid
        ? "auth_invalid (quarantined)"
        : k.duplicateOfSlot
          ? `duplicate of ${k.duplicateOfSlot}`
          : k.quotaPoolCooldownUntil
            ? `cooling (PIOS estimate until ${k.quotaPoolCooldownUntil.slice(11, 19)}Z)`
            : "ready (PIOS estimate)";
    lines.push(`   - ${k.slot} [${k.envName}] pool=${k.quotaPool}: ${status} | ok=${k.requestsSucceeded} fail=${k.requestsFailed}`);
  }

  // 4 & 5. Model availability, cooldowns & quota notes
  const coolingNotes: string[] = [];
  for (const k of keys) {
    for (const [mId, until] of Object.entries(k.modelCooldowns)) {
      coolingNotes.push(`${mId} on ${k.slot} until ${until.slice(11, 19)}Z`);
    }
  }
  lines.push(`4. Model Availability: Estimated from PIOS health tracking; live provider quota percentage is unverified.`);
  lines.push(
    `5. Active Cooldowns (PIOS-observed): ${coolingNotes.length > 0 ? coolingNotes.join("; ") : "none active"}`
  );

  // 6, 7, 8. OpenRouter status, verified free models, absolute paid ban
  lines.push(`6. OpenRouter Provider: ${isOpenRouterConfigured ? "configured" : "not configured"} (secondary, free-only)`);
  lines.push(
    `7. Eligible Free OpenRouter Models (${openRouterFreeModels.length} verified $0/$0): ` +
      openRouterFreeModels.map((m) => m.id).join(", ")
  );
  lines.push(
    `8. OpenRouter Paid Policy: UNCONDITIONALLY PROHIBITED (cannot be enabled by config or flags; ${openRouterBlockedPaid.length} paid catalogue reference(s) permanently blocked; ${UNVERIFIED_MODEL_CANDIDATES.length} unverified candidate(s) excluded).`
  );

  // 9 & 10. Dispatcher & deterministic fallback status
  lines.push(
    `9. Dispatcher: active | primary=${dispatcher.primaryModels.join(", ")} | total=${dispatcher.totalDispatches} ai_ok=${dispatcher.aiDispatchSuccesses} det_fallback=${dispatcher.deterministicFallbacks}`
  );
  lines.push(
    `10. Deterministic Fallback: ${dispatcher.deterministicFallbackAvailable ? "ready" : "unavailable"} | last_source=${dispatcher.lastSelectionSource ?? "none"} | timeout_default=${config.AI_REQUEST_TIMEOUT_MS}ms`
  );

  // 11 & 12. Recent usage (separated dispatcher vs execution) and failures/fallbacks
  lines.push(
    `11. Recent Usage (in-memory window): execution=${executionEntries.length} call(s), dispatch=${dispatchEntries.length} call(s)`
  );
  lines.push(
    `12. Recent Failures/Fallbacks: failures=${recentFailures.length}, fallbacks=${recentFallbacks.length}`
  );
  if (recentFailures.length > 0) {
    for (const f of recentFailures.slice(0, 3)) {
      lines.push(`    - ${f.provider}/${f.requestedModelId} [${f.status}]: ${f.errorSummary ?? "error"}`);
    }
  }

  return lines.join("\n").slice(0, 3900);
}
