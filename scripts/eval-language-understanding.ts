import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("eval-language-understanding");
process.env.TELEGRAM_BOT_TOKEN = "";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";

const [{ resolveIntent }, { resolvePlaybookForIntent }] = await Promise.all([
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/playbooks/resolver.js"),
]);

type DatasetExample = {
  id: string;
  message: string;
  expectedIntent: string;
  expectedPlaybook: string;
  difficulty: string;
  split: string;
  needsClarification: boolean;
  context?: {
    lastIntent?: string;
    lastTopic?: string;
    lastReminderTitle?: string;
    hasRecentBrief?: boolean;
    hasActiveStory?: boolean;
  };
  expectedCategory?: string;
  expectedItemNumber?: number;
};

type Dataset = { version: string; createdAt: string; examples: DatasetExample[] };

type Result = {
  id: string;
  split: string;
  difficulty: string;
  correct: boolean;
  playbookCorrect: boolean;
  clarificationCorrect: boolean;
  contextCorrect: boolean;
  expectedIntent: string;
  predictedIntent: string;
  predictedPlaybook: string | null;
};

function metrics(labels: string[], rows: Array<{ actual: string; predicted: string }>) {
  let tpAll = 0;
  let fpAll = 0;
  let fnAll = 0;
  const perClass: Record<string, { precision: number; recall: number; f1: number; support: number }> = {};

  for (const label of labels) {
    const tp = rows.filter((r) => r.actual === label && r.predicted === label).length;
    const fp = rows.filter((r) => r.actual !== label && r.predicted === label).length;
    const fn = rows.filter((r) => r.actual === label && r.predicted !== label).length;
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
    const f1 = precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall);
    perClass[label] = { precision, recall, f1, support: tp + fn };
    tpAll += tp;
    fpAll += fp;
    fnAll += fn;
  }

  const accuracy = rows.length === 0 ? 0 : rows.filter((r) => r.actual === r.predicted).length / rows.length;
  const macroF1 = labels.reduce((sum, label) => sum + perClass[label].f1, 0) / labels.length;
  const microPrecision = tpAll + fpAll === 0 ? 0 : tpAll / (tpAll + fpAll);
  const microRecall = tpAll + fnAll === 0 ? 0 : tpAll / (tpAll + fnAll);
  const microF1 = microPrecision + microRecall === 0 ? 0 : 2 * microPrecision * microRecall / (microPrecision + microRecall);

  const weightedF1 = labels.reduce((sum, label) => {
    const support = perClass[label].support;
    return sum + perClass[label].f1 * support;
  }, 0) / rows.length;

  const confusion: Record<string, Record<string, number>> = {};
  for (const actual of labels) {
    confusion[actual] = {};
    for (const predicted of labels) confusion[actual][predicted] = 0;
  }
  for (const row of rows) {
    if (!confusion[row.actual]) confusion[row.actual] = {};
    if (!(row.predicted in confusion[row.actual])) confusion[row.actual][row.predicted] = 0;
    confusion[row.actual][row.predicted] = (confusion[row.actual][row.predicted] ?? 0) + 1;
  }

  return { accuracy, macroF1, microF1, weightedF1, perClass, confusion };
}

async function main() {
  const runName = process.argv.includes("--after") ? "after" : "baseline";
  const runVersion = process.argv.includes("--after") ? "2" : "1";
  const dryRun = process.argv.includes("--dry-run");
  const forceOverwrite = process.argv.includes("--force");
  const outIdx = process.argv.indexOf("--out");
  const explicitOutPath = outIdx >= 0 ? process.argv[outIdx + 1]?.trim() : undefined;
  if (outIdx >= 0 && !explicitOutPath) {
    throw new Error("--out requires a target file path");
  }
  const datasetPath = new URL("../eval/language-understanding.v1.json", import.meta.url);
  const dataset = JSON.parse(await readFile(datasetPath, "utf8")) as Dataset;
  assert.ok(dataset.examples.length >= 200, `Dataset has ${dataset.examples.length} examples; expected at least 200`);

  const now = new Date("2026-12-26T10:00:00.000Z");
  const rows: Array<{ actual: string; predicted: string }> = [];
  const detailed: Result[] = [];
  const weakest: Array<{ id: string; message: string; expected: string; predicted: string; reason: string }> = [];

  for (const example of dataset.examples) {
    const resolved = await resolveIntent(example.message, {
      now,
      hasRecentBrief: example.context?.hasRecentBrief ?? false,
      hasActiveStory: example.context?.hasActiveStory ?? false,
      lastTopic: example.context?.lastTopic ?? null,
      lastIntent: example.context?.lastIntent as never ?? null,
      allowLlm: false,
    });
    const playbook = resolved ? resolvePlaybookForIntent(resolved.intent, resolved.recommendedPlaybookId) : null;
    const predictedIntent = resolved?.intent ?? "INVALID";
    const predictedPlaybook = playbook?.playbook?.id ?? null;
    const expectedIntent = example.expectedIntent;
    const correct = predictedIntent === expectedIntent;
    const playbookCorrect = predictedPlaybook === example.expectedPlaybook;
    const clarificationCorrect = Boolean(resolved?.needsClarification) === example.needsClarification;
    const itemCorrect =
      example.expectedItemNumber === undefined
        ? true
        : resolved?.storyReference?.itemNumber === example.expectedItemNumber;
    const contextCorrect = itemCorrect;

    rows.push({ actual: expectedIntent, predicted: predictedIntent });
    detailed.push({
      id: example.id,
      split: example.split,
      difficulty: example.difficulty,
      correct,
      playbookCorrect,
      clarificationCorrect,
      contextCorrect,
      expectedIntent,
      predictedIntent,
      predictedPlaybook,
    });
    if (!correct || !playbookCorrect || !clarificationCorrect || !contextCorrect) {
      weakest.push({
        id: example.id,
        message: example.message,
        expected: `${expectedIntent}/${example.expectedPlaybook}/clarify=${example.needsClarification}`,
        predicted: `${predictedIntent}/${predictedPlaybook}/clarify=${Boolean(resolved?.needsClarification)}`,
        reason: !correct ? "intent mismatch" : !playbookCorrect ? "playbook mismatch" : !clarificationCorrect ? "clarification mismatch" : "context/reference mismatch",
      });
    }
  }

  const labels = [...new Set(rows.map((row) => row.actual).concat(rows.map((row) => row.predicted)))].sort();
  const intentMetrics = metrics(labels, rows);
  const playbookCorrect = detailed.filter((row) => row.playbookCorrect).length / detailed.length;
  const clarificationCorrect = detailed.filter((row) => row.clarificationCorrect).length / detailed.length;
  const contextCorrect = detailed.filter((row) => row.contextCorrect).length / detailed.length;
  const invalidPredictions = detailed.filter((row) => row.predictedIntent === "INVALID").length;
  const generalConversationFallbackCount = detailed.filter(
    (row) => row.expectedIntent !== "GENERAL_CONVERSATION" && row.predictedIntent === "GENERAL_CONVERSATION"
  ).length;
  const unmatchedFallbackCount = invalidPredictions + generalConversationFallbackCount;

  const report = {
    runName,
    runVersion,
    datasetVersion: dataset.version,
    datasetCount: dataset.examples.length,
    createdAt: new Date().toISOString(),
    routerVersion: "deterministic-v1",
    promptConfiguration: "none-used",
    modelConfiguration: "deterministic-only",
    metrics: {
      accuracy: intentMetrics.accuracy,
      macroF1: intentMetrics.macroF1,
      microF1: intentMetrics.microF1,
      weightedF1: intentMetrics.weightedF1,
      perClass: intentMetrics.perClass,
      confusionMatrix: intentMetrics.confusion,
      playbookSelectionAccuracy: playbookCorrect,
      clarificationAccuracy: clarificationCorrect,
      contextualReferenceAccuracy: contextCorrect,
      invalidPredictions,
      invalidPredictionRate: detailed.length === 0 ? 0 : invalidPredictions / detailed.length,
      generalConversationFallbackCount,
      generalConversationFallbackRate:
        detailed.length === 0 ? 0 : generalConversationFallbackCount / detailed.length,
      unmatchedFallbackCount,
      unmatchedFallbackRate: detailed.length === 0 ? 0 : unmatchedFallbackCount / detailed.length,
    },
    weakest,
    detailed,
  };

  if (!dryRun) {
    const { access } = await import("node:fs/promises");
    const targetUrl = explicitOutPath
      ? explicitOutPath
      : new URL(`../eval/reports/language-understanding-${runName}.json`, import.meta.url);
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

  console.log(JSON.stringify({
    dryRun,
    datasetVersion: dataset.version,
    examples: dataset.examples.length,
    accuracy: report.metrics.accuracy,
    macroF1: report.metrics.macroF1,
    weightedF1: report.metrics.weightedF1,
    playbookSelectionAccuracy: playbookCorrect,
    clarificationAccuracy: clarificationCorrect,
    contextualReferenceAccuracy: contextCorrect,
    invalidPredictions,
    generalConversationFallbackCount,
    unmatchedFallbackCount,
    unmatchedFallbackRate: report.metrics.unmatchedFallbackRate,
    weakExamples: weakest.length,
  }, null, 2));
}

await main();
assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
