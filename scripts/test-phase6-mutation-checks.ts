import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = process.cwd();
const TEMP_BASE = await mkdtemp(path.join(tmpdir(), "pios-phase6-mut-"));

type Mutant = {
  id: string;
  title: string;
  file: string;
  search: string;
  replace: string;
  expectedKilledScenarioIds: string[];
  issueIds: string[];
};

const MUTANTS: Mutant[] = [
  {
    id: "M-01",
    title: "Bypass playbook capability check",
    file: "src/intelligence/playbooks/capabilities.ts",
    search: "if (!spec || !spec.implemented) {",
    replace: "if (false && (!spec || !spec.implemented)) {",
    expectedKilledScenarioIds: ["E-05", "F-01"],
    issueIds: ["P-08", "L-03"],
  },
  {
    id: "M-02",
    title: "Allow inactive/planned playbook to execute",
    file: "src/intelligence/playbooks/capabilities.ts",
    search: '    params.playbookEntry.status !== "active" ||\n    params.loadedPlaybook.frontmatter.status !== "active"',
    replace: "    false",
    expectedKilledScenarioIds: ["E-01"],
    issueIds: ["P-05"],
  },
  {
    id: "M-03",
    title: "Disable undeclared destructive owner approval gate",
    file: "src/intelligence/playbooks/capabilities.ts",
    search: "if (requiredApproval && !declaredApproval) {",
    replace: "if (false && requiredApproval && !declaredApproval) {",
    expectedKilledScenarioIds: ["E-06"],
    issueIds: ["P-09", "P-10"],
  },
  {
    id: "M-04",
    title: "Skip chatId check in in-memory pending clarification getActive",
    file: "src/intelligence/interaction/pending-clarification.ts",
    search: 'if (rec.chatId !== chatId || rec.status !== "active") continue;',
    replace: 'if (rec.status !== "active") continue;',
    expectedKilledScenarioIds: ["C-04"],
    issueIds: ["C-05"],
  },
  {
    id: "M-05",
    title: "Allow expired pending clarification to stay active",
    file: "src/intelligence/interaction/pending-clarification.ts",
    search: "if (rec.expiresAt.getTime() <= now.getTime())",
    replace: "if (false && rec.expiresAt.getTime() <= now.getTime())",
    expectedKilledScenarioIds: ["C-05"],
    issueIds: ["C-04"],
  },
  {
    id: "M-06",
    title: "Allow paid OpenRouter model through policy gate (bypass all policy checks in isModelAllowedByPolicy)",
    file: "src/ai/model-registry.ts",
    search: "  if (model.provider === \"openrouter\" && !isOpenRouterVerifiedFree(model)) {",
    replace: "  if (model.provider === \"openrouter\" && !isOpenRouterVerifiedFree(model)) { return { allowed: true }; } if (false) {",
    expectedKilledScenarioIds: ["B-09"],
    issueIds: ["OPS-06", "I-11"],
  },
  {
    id: "M-07",
    title: "Disable reminder cancelled-status protection in finalizeReminderDelivery",
    file: "src/reminders/reminder-store.ts",
    search: 'if (!current || current.status !== "pending") return;',
    replace: "if (!current) return;",
    expectedKilledScenarioIds: ["D-06", "F-03"],
    issueIds: ["I-08", "N-04"],
  },
  {
    id: "M-08",
    title: "Disable destructive confirmation chat-scoped lookup key in createDestructiveConfirmation",
    file: "src/safety/destructive-confirmations.ts",
    search: "pendingConfirmations.set(`${confirmation.chatId}:${confirmation.token}`, confirmation);",
    replace: "pendingConfirmations.set(`9999:${confirmation.token}`, confirmation);",
    expectedKilledScenarioIds: ["A-04"],
    issueIds: ["N-07", "E-02"],
  },
  {
    id: "M-09",
    title: "Bypass execute-mode confirmedDestructiveAction requirement in evaluatePlaybookExecutionGate",
    file: "src/intelligence/playbooks/capabilities.ts",
    search: "if (params.confirmedDestructiveAction !== requiredApproval) {",
    replace: "if (false && params.confirmedDestructiveAction !== requiredApproval) {",
    expectedKilledScenarioIds: ["E-11"],
    issueIds: ["AUDIT-F-01", "P-09"],
  },
  {
    id: "M-10",
    title: "Disable execute-mode snapshotVerified !== true enforcement in evaluatePlaybookExecutionGate",
    file: "src/intelligence/playbooks/capabilities.ts",
    search: 'if (ctx.snapshotVerified === false || (mode === "execute" && ctx.snapshotVerified !== true)) {',
    replace: "if (false && (ctx.snapshotVerified === false || mode === \"execute\")) {",
    expectedKilledScenarioIds: ["E-11"],
    issueIds: ["AUDIT-F-01", "P-10"],
  },
  {
    id: "M-11",
    title: "Bypass hedged and reported-past destructive safety check in analyzeOperationalSafetySingle",
    file: "src/intelligence/interaction/intent-resolver.ts",
    search: "if (!hasDecisiveOverride && (HEDGED_DESTRUCTIVE_RE.test(trimmed) || REPORTED_PAST_DESTRUCTIVE_RE.test(trimmed))) {",
    replace: "if (false && !hasDecisiveOverride && HEDGED_DESTRUCTIVE_RE.test(trimmed)) {",
    expectedKilledScenarioIds: ["A-14"],
    issueIds: ["AUDIT-F-NEW-01"],
  },
];

async function prepareWorkspace(dest: string): Promise<void> {
  for (const dir of ["src", "playbooks", "prompts", "scripts"]) {
    await cp(path.join(ROOT, dir), path.join(dest, dir), { recursive: true });
  }
  for (const file of ["package.json", "tsconfig.json"]) {
    await cp(path.join(ROOT, file), path.join(dest, file));
  }
  await symlink(path.join(ROOT, "node_modules"), path.join(dest, "node_modules"), "dir");
}

function runIn(cwd: string, cmd: string[]): { status: number | null; output: string } {
  const res = spawnSync(cmd[0]!, cmd.slice(1), {
    cwd,
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PIOS_DISABLE_ENV_FILE: "true",
      PIOS_DISABLE_DB_PERSISTENCE: "true",
      DATABASE_URL: "",
    },
  });
  return {
    status: res.status,
    output: `${res.stdout ?? ""}\n${res.stderr ?? ""}`,
  };
}

function parseScenarioStatuses(output: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of output.split("\n")) {
    const m = /^(PASS|FAIL|DIAGNOSTIC_KNOWN_DEFERRED|DIAGNOSTIC_NOW_PASSING)\t([^\t]+)\t/.exec(line.trim());
    if (m) map.set(m[2]!, m[1]!);
  }
  return map;
}

const results: Array<{
  id: string;
  title: string;
  file: string;
  status: "KILLED" | "SURVIVED" | "SKIPPED_PATTERN_NOT_FOUND";
  exitCode: number | null;
  killedScenarios: string[];
  issueIds: string[];
  detail: string;
}> = [];

try {
  await prepareWorkspace(TEMP_BASE);

  // Capture baseline per-scenario statuses from unmutated temp copy
  const baseline = runIn(TEMP_BASE, ["npx", "tsx", "scripts/test-phase6-independent-verification.ts"]);
  const baseStatuses = parseScenarioStatuses(baseline.output);
  assert.ok(baseStatuses.size >= 60, `Expected >=60 matrix rows from baseline temp copy, got ${baseStatuses.size}`);
  console.log(`BASELINE_CAPTURED: ${baseStatuses.size} scenarios`);

  for (const m of MUTANTS) {
    const absFile = path.join(TEMP_BASE, m.file);
    const original = await readFile(absFile, "utf8");
    if (!original.includes(m.search)) {
      results.push({
        id: m.id,
        title: m.title,
        file: m.file,
        status: "SKIPPED_PATTERN_NOT_FOUND",
        exitCode: null,
        killedScenarios: [],
        issueIds: m.issueIds,
        detail: "search pattern did not match temp copy",
      });
      continue;
    }

    const mutated = original.replace(m.search, m.replace);
    await writeFile(absFile, mutated, "utf8");
    try {
      const run = runIn(TEMP_BASE, ["npx", "tsx", "scripts/test-phase6-independent-verification.ts"]);
      const mutStatuses = parseScenarioStatuses(run.output);
      const flipped = m.expectedKilledScenarioIds.filter(
        (id) => baseStatuses.get(id) === "PASS" && mutStatuses.get(id) === "FAIL"
      );
      const killed = flipped.length > 0;
      results.push({
        id: m.id,
        title: m.title,
        file: m.file,
        status: killed ? "KILLED" : "SURVIVED",
        exitCode: run.status,
        killedScenarios: flipped,
        issueIds: m.issueIds,
        detail: killed
          ? `flipped PASS->FAIL: ${flipped.join(",")}`
          : `expected=${m.expectedKilledScenarioIds.join(",")}; actual=${m.expectedKilledScenarioIds.map((id) => `${id}:${mutStatuses.get(id)}`).join(",")}`,
      });
    } finally {
      await writeFile(absFile, original, "utf8");
    }
  }

  // Isolated fault-injection test for finishPlaybookExecution() DB-failure catch branch (P-14 / NEW-06)
  const execFile = path.join(TEMP_BASE, "src/intelligence/playbooks/executor.ts");
  const origExec = await readFile(execFile, "utf8");
  const injectedExec = origExec
    .replace(
      "export function isPlaybookDbPersistenceEnabled(): boolean {",
      "export function isPlaybookDbPersistenceEnabled(): boolean { return true; } export function __origEnabled(): boolean {"
    )
    .replace(
      "await db\n      .update(playbookExecutions)",
      'await Promise.reject(new Error("simulated_db_outage_finish")); await db\n      .update(playbookExecutions)'
    );
  await writeFile(execFile, injectedExec, "utf8");
  const probeScript = path.join(TEMP_BASE, "scripts/_tmp_finish_catch_probe.ts");
  await writeFile(
    probeScript,
    `
import assert from "node:assert/strict";
import { isolateOfflineTestEnv } from "./offline-test-env.js";
isolateOfflineTestEnv();
const { finishPlaybookExecution } = await import("../src/intelligence/playbooks/executor.js");
const fakeRecord = {
  id: "00000000-0000-4000-8000-000000000099",
  chatId: 4242,
  durablyRecorded: true,
  playbookId: "document-intelligence",
  playbookVersion: "1.0.0",
  intent: "SEARCH_DOCUMENTS",
  inputSummary: {},
  capabilitiesInvoked: [],
  status: "running" as const,
  qualityChecks: [],
  deliveryStatus: "pending" as const,
  error: null,
  startedAt: new Date(),
  finishedAt: null,
};
const out = await finishPlaybookExecution(fakeRecord, { qualityChecks: [], deliveryStatus: "delivered" });
assert.equal(out.durablyRecorded, false);
assert.match(out.error ?? "", /Execution finish persistence failed: simulated_db_outage_finish/);
console.log("FINISH_CATCH_FAULT_INJECTION_PASS", JSON.stringify({ durablyRecorded: out.durablyRecorded, error: out.error }));
`,
    "utf8"
  );
  const catchRun = runIn(TEMP_BASE, ["npx", "tsx", "scripts/_tmp_finish_catch_probe.ts"]);
  await writeFile(execFile, origExec, "utf8");

  console.log("=== MUTATION RESULTS ===");
  for (const r of results) {
    console.log(`${r.status}\t${r.id}\t[${r.issueIds.join(",")}]\t${r.title}\t${r.detail}`);
  }
  console.log("=== FINISH CATCH FAULT INJECTION ===");
  console.log(`exit=${catchRun.status}\t${catchRun.output.trim().split("\n").pop()}`);

  const killedCount = results.filter((r) => r.status === "KILLED").length;
  const survivedCount = results.filter((r) => r.status === "SURVIVED").length;
  const skippedCount = results.filter((r) => r.status === "SKIPPED_PATTERN_NOT_FOUND").length;
  console.log(
    JSON.stringify(
      {
        totalMutants: results.length,
        killed: killedCount,
        survived: survivedCount,
        skipped: skippedCount,
        finishCatchFaultInjectionPassed: catchRun.status === 0,
      },
      null,
      2
    )
  );
  if (survivedCount > 0 || catchRun.status !== 0) {
    process.exitCode = 1;
  }
} finally {
  await rm(TEMP_BASE, { recursive: true, force: true });
  console.log(`TEMP_DIR_REMOVED: ${TEMP_BASE}`);
}
