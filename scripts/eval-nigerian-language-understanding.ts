import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolveIntent } from "../src/intelligence/interaction/intent-resolver.js";
import { resolvePlaybookForIntent } from "../src/intelligence/playbooks/resolver.js";

process.env.NODE_ENV = "test";
process.env.PIOS_DISABLE_DB_PERSISTENCE = "true";
process.env.DATABASE_URL = "";

type Example = {
  id: string;
  message: string;
  expectedIntent: string;
  split: "development" | "validation" | "final";
  needsClarification: boolean;
  context?: Record<string, unknown>;
};

const datasetPath = new URL("../eval/nigerian-english-pidgin.v1.json", import.meta.url);
const dataset = JSON.parse(await readFile(datasetPath, "utf8")) as { version: string; examples: Example[] };

const rows: Array<{ actual: string; predicted: string }> = [];
const splitResults: Record<string, { total: number; correct: number }> = {
  development: { total: 0, correct: 0 },
  validation: { total: 0, correct: 0 },
  final: { total: 0, correct: 0 },
};
const weakest: Array<{ id: string; message: string; expected: string; predicted: string }> = [];

for (const example of dataset.examples) {
  const resolved = await resolveIntent(example.message, {
    now: new Date("2026-12-28T08:00:00.000Z"),
    hasRecentBrief: Boolean((example.context as any)?.hasRecentBrief),
    hasActiveStory: Boolean((example.context as any)?.hasActiveStory),
    lastTopic: (example.context as any)?.lastTopic ?? null,
    allowLlm: false,
  });
  const predicted = resolved?.intent ?? "INVALID";
  const playbook = resolved ? resolvePlaybookForIntent(resolved.intent, resolved.recommendedPlaybookId) : null;
  rows.push({ actual: example.expectedIntent, predicted });
  splitResults[example.split].total++;
  if (predicted === example.expectedIntent) splitResults[example.split].correct++;
  if (predicted !== example.expectedIntent) {
    weakest.push({ id: example.id, message: example.message, expected: example.expectedIntent, predicted });
  }
}

const labels = [...new Set(rows.flatMap((row) => [row.actual, row.predicted]))].sort();
const perClass: Record<string, { precision: number; recall: number; f1: number; support: number }> = {};
for (const label of labels) {
  const tp = rows.filter((r) => r.actual === label && r.predicted === label).length;
  const fp = rows.filter((r) => r.actual !== label && r.predicted === label).length;
  const fn = rows.filter((r) => r.actual === label && r.predicted !== label).length;
  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  perClass[label] = { precision, recall, f1: precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall), support: tp + fn };
}

const accuracy = rows.filter((r) => r.actual === r.predicted).length / rows.length;
const confusion: Record<string, Record<string, number>> = {};
for (const actual of labels) {
  confusion[actual] = {};
  for (const predicted of labels) confusion[actual][predicted] = 0;
}
for (const row of rows) confusion[row.actual][row.predicted] = (confusion[row.actual][row.predicted] ?? 0) + 1;

await mkdir(new URL("../eval/reports/", import.meta.url), { recursive: true });
const report = {
  runName: "nigerian-language-deterministic",
  datasetVersion: dataset.version,
  datasetCount: dataset.examples.length,
  languageResourceVersion: "ng-language-v1",
  modelConfiguration: "deterministic-only",
  promptConfiguration: "none-used",
  metrics: { accuracy, splitResults, perClass, confusionMatrix: confusion },
  weakest,
};
await writeFile(new URL("../eval/reports/nigerian-language-understanding.v1.json", import.meta.url), JSON.stringify(report, null, 2));

console.log(JSON.stringify(report.metrics, null, 2));
assert.ok(dataset.examples.length >= 40);
