import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

import { resolveIntent } from "../src/intelligence/interaction/intent-resolver.js";
import { resolvePlaybookForIntent } from "../src/intelligence/playbooks/resolver.js";

process.env.NODE_ENV = "test";
process.env.PIOS_DISABLE_DB_PERSISTENCE = "true";

type DatasetExample = {
  id: string;
  message: string;
  expectedIntent: string;
  expectedPlaybook: string;
  needsClarification: boolean;
  difficulty: string;
  split: string;
  context?: {
    lastIntent?: string;
    lastTopic?: string;
    hasRecentBrief?: boolean;
    hasActiveStory?: boolean;
  };
};

type Dataset = { version: string; examples: DatasetExample[] };
type CachedResult = {
  deterministicIntent: string;
  finalIntent: string;
  source: string;
  playbook: string | null;
  needsClarification: boolean;
  confidence: number;
};

const subsetIds = [
  "GEN-001", "GEN-003", "GEN-013",
  "NEWS-001", "NEWS-003", "NEWS-004",
  "WATCH-008", "WATCH-015",
  "REM-001", "REM-008",
  "RES-001", "RES-002", "RES-012",
  "DOC-002", "DOC-004",
  "SYS-001", "SYS-005",
  "INT-001", "AD-001", "AD-004",
];

async function main() {
  const dataset = JSON.parse(
    await readFile(new URL("../eval/language-understanding.v1.json", import.meta.url), "utf8")
  ) as Dataset;
  const selected = dataset.examples.filter((example) => subsetIds.includes(example.id));

  const cacheDir = new URL("../eval/cache/", import.meta.url);
  await mkdir(cacheDir, { recursive: true });
  const detailed: Array<Record<string, unknown>> = [];
  let corrected = 0;
  let introduced = 0;

  for (const example of selected) {
    const deterministic = await resolveIntent(example.message, {
      now: new Date("2026-12-26T10:00:00.000Z"),
      allowLlm: false,
      hasRecentBrief: example.context?.hasRecentBrief ?? false,
      hasActiveStory: example.context?.hasActiveStory ?? false,
      lastTopic: example.context?.lastTopic ?? null,
      lastIntent: example.context?.lastIntent as never ?? null,
    });

    const keyPayload = JSON.stringify({
      datasetVersion: dataset.version,
      routerVersion: "gemini-track-v1",
      promptVersion: "intent-resolver-v2",
      modelConfiguration: "configured-default",
      exampleId: example.id,
      message: example.message,
      context: example.context ?? null,
      deterministicRouterVersion: "deterministic-v1",
      deterministicIntent: deterministic?.intent ?? "INVALID",
    });
    const key = createHash("sha256").update(keyPayload).digest("hex");
    const cachePath = new URL(`../eval/cache/${key}.json`, import.meta.url);
    let cached: CachedResult | null = null;
    try {
      cached = JSON.parse(await readFile(cachePath, "utf8")) as CachedResult;
    } catch {
      cached = null;
    }

    let result: CachedResult;
    if (cached) {
      result = cached;
    } else {
      const final = await resolveIntent(example.message, {
        now: new Date("2026-12-26T10:00:00.000Z"),
        allowLlm: true,
        hasRecentBrief: example.context?.hasRecentBrief ?? false,
        hasActiveStory: example.context?.hasActiveStory ?? false,
        lastTopic: example.context?.lastTopic ?? null,
        lastIntent: example.context?.lastIntent as never ?? null,
      });
      const playbook = resolvePlaybookForIntent(final.intent, final.recommendedPlaybookId);
      const normalizedPlaybook =
        final.intent === "UNSUPPORTED_CAPABILITY"
          ? "general-conversation"
          : playbook.playbook?.id ?? null;
      result = {
        deterministicIntent: deterministic?.intent ?? "INVALID",
        finalIntent: final.intent,
        source: final.source,
        playbook: normalizedPlaybook,
        needsClarification: final.needsClarification,
        confidence: final.confidence,
      };
      await writeFile(cachePath, JSON.stringify(result, null, 2));
    }
    if (result.finalIntent === "UNSUPPORTED_CAPABILITY") {
      result = { ...result, playbook: "general-conversation" };
    }

    const deterministicCorrect = result.deterministicIntent === example.expectedIntent;
    const finalCorrect = result.finalIntent === example.expectedIntent;
    if (!deterministicCorrect && finalCorrect) corrected += 1;
    if (deterministicCorrect && !finalCorrect) introduced += 1;

    detailed.push({
      id: example.id,
      expectedIntent: example.expectedIntent,
      expectedPlaybook: example.expectedPlaybook,
      deterministicIntent: result.deterministicIntent,
      finalIntent: result.finalIntent,
      finalSource: result.source,
      finalPlaybook: result.playbook,
      needsClarification: result.needsClarification,
      expectedClarification: example.needsClarification,
      confidence: result.confidence,
      deterministicCorrect,
      finalCorrect,
      playbookCorrect: result.playbook === example.expectedPlaybook,
      clarificationCorrect: result.needsClarification === example.needsClarification,
    });
  }

  const rows = detailed.map((row) => ({
    actual: selected.find((example) => example.id === row.id)?.expectedIntent ?? "UNKNOWN",
    predicted: String(row.finalIntent),
  }));
  const labels = [...new Set(rows.map((row) => row.actual).concat(rows.map((row) => row.predicted)))].sort();
  const perClass: Record<string, { precision: number; recall: number; f1: number; support: number }> = {};
  for (const label of labels) {
    const tp = rows.filter((row) => row.actual === label && row.predicted === label).length;
    const fp = rows.filter((row) => row.actual !== label && row.predicted === label).length;
    const fn = rows.filter((row) => row.actual === label && row.predicted !== label).length;
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
    const f1 = precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall);
    perClass[label] = { precision, recall, f1, support: tp + fn };
  }
  const accuracy = rows.filter((row) => row.actual === row.predicted).length / rows.length;
  const macroF1 = labels.reduce((sum, label) => sum + perClass[label].f1, 0) / labels.length;

  const confusion: Record<string, Record<string, number>> = {};
  for (const actual of labels) {
    confusion[actual] = {};
    for (const predicted of labels) confusion[actual][predicted] = 0;
  }
  for (const row of rows) confusion[row.actual][row.predicted] = (confusion[row.actual][row.predicted] ?? 0) + 1;

  const playbookSelectionAccuracy =
    detailed.filter((row) => row.playbookCorrect).length / detailed.length;
  const clarificationAccuracy =
    detailed.filter((row) => row.clarificationCorrect).length / detailed.length;

  const report = {
    runName: "gemini-representative",
    runVersion: "1",
    datasetVersion: dataset.version,
    examplesEvaluated: detailed.length,
    subsetReason: "bounded live representative subset",
    createdAt: new Date().toISOString(),
    routerVersion: "deterministic-v1 + gemini-fallback",
    promptConfiguration: "intent-resolver-v2",
    modelConfiguration: "configured-default",
    metrics: {
      accuracy,
      macroF1,
      perClass,
      confusionMatrix: confusion,
      playbookSelectionAccuracy,
      clarificationAccuracy,
    },
    correctedByGemini: corrected,
    mistakesIntroducedByGemini: introduced,
    detailed,
  };

  await writeFile(
    new URL("../eval/reports/language-understanding-gemini-representative.json", import.meta.url),
    JSON.stringify(report, null, 2)
  );
  console.log(JSON.stringify({
    examplesEvaluated: detailed.length,
    accuracy,
    macroF1,
    playbookSelectionAccuracy,
    clarificationAccuracy,
    correctedByGemini: corrected,
    mistakesIntroducedByGemini: introduced,
  }, null, 2));
}

await main();
