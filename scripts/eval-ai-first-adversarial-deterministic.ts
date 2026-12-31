import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("eval-ai-first-adversarial-deterministic");

const [{ resolveIntent }, { resolvePlaybookForIntent }] = await Promise.all([
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/playbooks/resolver.js"),
]);

type Example = {
  id: string;
  category: string;
  message: string;
  expectedIntent: string;
  purpose: string;
  clarification: boolean;
  playbook: string | null;
  context?: string;
};

const dataset = JSON.parse(
  await readFile(new URL("../eval/ai-first-adversarial.v1.json", import.meta.url), "utf8")
) as { version: string; examples: Example[] };

assert.ok(dataset.examples.length >= 80);

const detailed: Array<Record<string, unknown>> = [];
const categoryStats: Record<string, { total: number; intentCorrect: number; clarificationCorrect: number; playbookCorrect: number }> = {};

for (const example of dataset.examples) {
  const resolved = await resolveIntent(example.message, {
    now: new Date("2026-12-28T09:45:00.000Z"),
    hasRecentBrief: /story|context|first|second|this|that|it/i.test(example.context ?? ""),
    hasActiveStory: /story|context|first|second|this|that|it/i.test(example.context ?? ""),
    allowLlm: false,
  });
  const resolution = resolved
    ? resolvePlaybookForIntent(resolved.intent, resolved.recommendedPlaybookId)
    : null;
  const predictedIntent = resolved?.intent ?? "INVALID";
  const predictedClarification = resolved?.needsClarification ?? false;
  const predictedPlaybook = resolution?.executable
    ? resolution.playbook?.id ?? null
    : resolution?.playbook?.id ?? null;

  const stats = categoryStats[example.category] ?? {
    total: 0,
    intentCorrect: 0,
    clarificationCorrect: 0,
    playbookCorrect: 0,
  };
  stats.total++;
  if (predictedIntent === example.expectedIntent) stats.intentCorrect++;
  if (predictedClarification === example.clarification) stats.clarificationCorrect++;
  if (predictedPlaybook === example.playbook) stats.playbookCorrect++;
  categoryStats[example.category] = stats;

  detailed.push({
    id: example.id,
    category: example.category,
    message: example.message,
    expectedIntent: example.expectedIntent,
    predictedIntent,
    expectedClarification: example.clarification,
    predictedClarification,
    expectedPlaybook: example.playbook,
    predictedPlaybook,
  });
}

const dryRun = process.argv.includes("--dry-run");
const forceOverwrite = process.argv.includes("--force");
const outIdx = process.argv.indexOf("--out");
const explicitOutPath = outIdx >= 0 ? process.argv[outIdx + 1]?.trim() : undefined;
if (outIdx >= 0 && !explicitOutPath) {
  throw new Error("--out requires a target file path");
}

const invalidPredictions = detailed.filter((row) => row.predictedIntent === "INVALID").length;
const generalConversationFallbackCount = detailed.filter(
  (row) => row.expectedIntent !== "GENERAL_CONVERSATION" && row.predictedIntent === "GENERAL_CONVERSATION"
).length;
const unmatchedFallbackCount = invalidPredictions + generalConversationFallbackCount;

const report = {
  datasetVersion: dataset.version,
  datasetCount: dataset.examples.length,
  method: "independent-adversarial-deterministic-fallback",
  provider: "none",
  metrics: {
    intentAccuracy:
      Object.values(categoryStats).reduce((sum, stats) => sum + stats.intentCorrect, 0) / dataset.examples.length,
    clarificationAccuracy:
      Object.values(categoryStats).reduce((sum, stats) => sum + stats.clarificationCorrect, 0) / dataset.examples.length,
    playbookSelectionAccuracy:
      Object.values(categoryStats).reduce((sum, stats) => sum + stats.playbookCorrect, 0) / dataset.examples.length,
    invalidPredictions,
    invalidPredictionRate: invalidPredictions / dataset.examples.length,
    generalConversationFallbackCount,
    generalConversationFallbackRate: generalConversationFallbackCount / dataset.examples.length,
    unmatchedFallbackCount,
    unmatchedFallbackRate: unmatchedFallbackCount / dataset.examples.length,
  },
  categoryStats,
  detailed,
};

if (!dryRun) {
  const { access } = await import("node:fs/promises");
  const targetUrl = explicitOutPath
    ? explicitOutPath
    : new URL("../eval/reports/ai-first-adversarial-deterministic.v1.json", import.meta.url);
  const exists = await access(targetUrl).then(() => true, () => false);
  if (exists && !forceOverwrite) {
    throw new Error(
      `Refusing to overwrite existing eval report "${String(targetUrl)}". Pass --out <new-path>, --dry-run, or explicit --force.`
    );
  }
  if (!explicitOutPath) {
    await mkdir(new URL("../eval/reports/", import.meta.url), { recursive: true });
  }
  await writeFile(targetUrl, JSON.stringify(report, null, 2));
}

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(JSON.stringify({ dryRun, ...report.metrics }, null, 2));
