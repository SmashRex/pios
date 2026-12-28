import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";

process.env.NODE_ENV = "test";
process.env.PIOS_DISABLE_DB_PERSISTENCE = "true";
process.env.DATABASE_URL = "";

const [
  { interpretLanguageUnderstanding, interpretationToResolvedIntent },
] = await Promise.all([
  import("../src/ai/language-understanding.js"),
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

assert.ok(dataset.examples.length >= 80, "Independent AI-first adversarial dataset must contain at least 80 examples");

const detailed: Array<Record<string, unknown>> = [];
const categoryStats: Record<string, { total: number; intentCorrect: number; clarificationCorrect: number; playbookCorrect: number; providerValid: number }> = {};

for (const example of dataset.examples) {
  const result = await interpretLanguageUnderstanding({
    text: example.message,
    boundedContext: example.context ?? "none",
  });

  let predictedIntent = "INVALID";
  let predictedClarification = false;
  let predictedPurpose = "uncertain";
  let predictedPlaybook: string | null = null;
  let providerValid = false;

  if (result) {
    providerValid = true;
    const interpreted = interpretationToResolvedIntent(result.interpretation, "independent live evaluation");
    predictedIntent = interpreted.intent;
    predictedClarification = interpreted.needsClarification;
    predictedPurpose = result.interpretation.communicativePurpose;
    predictedPlaybook = interpreted.recommendedPlaybookId;
  }

  const stats = categoryStats[example.category] ?? {
    total: 0,
    intentCorrect: 0,
    clarificationCorrect: 0,
    playbookCorrect: 0,
    providerValid: 0,
  };
  stats.total++;
  if (predictedIntent === example.expectedIntent) stats.intentCorrect++;
  if (predictedClarification === example.clarification) stats.clarificationCorrect++;
  if (predictedPlaybook === example.playbook) stats.playbookCorrect++;
  if (providerValid) stats.providerValid++;
  categoryStats[example.category] = stats;

  detailed.push({
    id: example.id,
    category: example.category,
    message: example.message,
    expectedIntent: example.expectedIntent,
    predictedIntent,
    expectedClarification: example.clarification,
    predictedClarification,
    expectedPurpose: example.purpose,
    predictedPurpose,
    expectedPlaybook: example.playbook,
    predictedPlaybook,
    providerValid,
  });
}

const accuracy = (field: "intentCorrect" | "clarificationCorrect" | "playbookCorrect") =>
  Object.values(categoryStats).reduce((sum, stats) => sum + stats[field], 0) /
  dataset.examples.length;

for (const [category, stats] of Object.entries(categoryStats)) {
  stats.intentCorrect = stats.intentCorrect;
}

const report = {
  datasetVersion: dataset.version,
  datasetCount: dataset.examples.length,
  schemaVersion: "language-interpretation-v1",
  promptVersion: "1",
  provider: "gemini",
  metrics: {
    intentAccuracy: accuracy("intentCorrect"),
    clarificationAccuracy: accuracy("clarificationCorrect"),
    playbookSelectionAccuracy: accuracy("playbookCorrect"),
    validStructuredOutputRate:
      detailed.filter((row) => row.providerValid === true).length / dataset.examples.length,
  },
  categoryStats,
  detailed,
};

await mkdir(new URL("../eval/reports/", import.meta.url), { recursive: true });
await writeFile(
  new URL("../eval/reports/ai-first-adversarial-live.v1.json", import.meta.url),
  JSON.stringify(report, null, 2)
);

console.log(JSON.stringify(report.metrics, null, 2));
