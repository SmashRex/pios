import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-playbooks-toolbox-quality-gates");

const [
  { createImprovementProposal },
  { loadPlaybook, resolveSafePlaybookPath },
  { PLAYBOOK_REGISTRY, validateRegistry },
  { resolvePlaybookForIntent },
  { deriveExecutionStatus, verifyDeliveryCheck, verifyNewsBriefChecks, verifyStoryCheck },
  { loadToolboxManifest, resolveSafeAssetPath, validateToolboxAssetForPlaybook },
] = await Promise.all([
  import("../src/intelligence/playbooks/improvement.js"),
  import("../src/intelligence/playbooks/loader.js"),
  import("../src/intelligence/playbooks/registry.js"),
  import("../src/intelligence/playbooks/resolver.js"),
  import("../src/intelligence/playbooks/validator.js"),
  import("../src/intelligence/toolbox/manifest.js"),
]);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

await test("registry has no duplicate IDs or paths", () => {
  const result = validateRegistry(PLAYBOOK_REGISTRY);
  assert.deepEqual(result, { ok: true });
  assert.equal(PLAYBOOK_REGISTRY.length, 12);
});

await test("all 12 registered Markdown playbooks load and validate against registry and toolbox", async () => {
  const manifest = await loadToolboxManifest();
  for (const entry of PLAYBOOK_REGISTRY) {
    const loaded = await loadPlaybook(entry.id, { toolboxManifest: manifest });
    assert.equal(loaded.frontmatter.id, entry.id);
    assert.equal(loaded.frontmatter.status, entry.status);
    assert.equal(loaded.frontmatter.version, entry.version);
    assert.ok(loaded.body.length > 100);
  }
});

await test("unregistered playbook ID is rejected", async () => {
  await assert.rejects(() => loadPlaybook("arbitrary-llm-playbook"), /Unregistered playbook/);
});

await test("planned playbook cannot execute", () => {
  const career = resolvePlaybookForIntent("GET_CAREER_INFORMATION", "career-intelligence");
  assert.equal(career.executable, false);
  assert.equal(career.status, "planned");

  const scholarship = resolvePlaybookForIntent("GET_SCHOLARSHIP_INFORMATION");
  assert.equal(scholarship.executable, false);
  assert.equal(scholarship.status, "planned");
});

await test("path traversal attempts are rejected for playbooks and toolbox assets", () => {
  assert.throws(() => resolveSafePlaybookPath("/tmp/playbooks", "../secrets.md"));
  assert.throws(() => resolveSafePlaybookPath("/tmp/playbooks", "/etc/passwd.md"));
  assert.throws(() => resolveSafeAssetPath("/tmp/toolbox", "../../package.json"));
  assert.throws(() => resolveSafeAssetPath("/tmp/toolbox", "/etc/hosts"));
});

await test("malformed/missing playbook metadata and missing file are rejected", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "pios-pb-test-"));
  try {
    await writeFile(join(tempRoot, "bad.md"), "# No frontmatter here\n");
    await assert.rejects(
      () =>
        loadPlaybook("bad-playbook", {
          playbooksRoot: tempRoot,
          validateAssets: false,
          registry: [
            {
              id: "bad-playbook",
              name: "Bad",
              version: "1.0.0",
              status: "active",
              description: "Invalid test playbook",
              relativePath: "bad.md",
              intents: ["GENERAL_CONVERSATION"],
              requiredCapabilities: [],
              toolboxAssetIds: [],
              qualityCheckIds: [],
              requiresOwnerApprovalFor: [],
            },
          ],
        }),
      /missing valid YAML frontmatter/
    );

    await assert.rejects(
      () =>
        loadPlaybook("missing-playbook", {
          playbooksRoot: tempRoot,
          validateAssets: false,
          registry: [
            {
              id: "missing-playbook",
              name: "Missing",
              version: "1.0.0",
              status: "active",
              description: "Missing file test",
              relativePath: "does-not-exist.md",
              intents: ["GENERAL_CONVERSATION"],
              requiredCapabilities: [],
              toolboxAssetIds: [],
              qualityCheckIds: [],
              requiresOwnerApprovalFor: [],
            },
          ],
        }),
      /ENOENT/
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

await test("duplicate registry IDs are caught by validateRegistry", () => {
  const duplicate = validateRegistry([PLAYBOOK_REGISTRY[0]!, PLAYBOOK_REGISTRY[0]!]);
  assert.equal(duplicate.ok, false);
});

await test("toolbox manifest validates approved assets and rejects unapproved playbook usage", async () => {
  const manifest = await loadToolboxManifest();
  const ok = await validateToolboxAssetForPlaybook({
    assetId: "news-source-evaluation",
    playbookId: "news-intelligence",
    manifest,
  });
  assert.equal(ok.ok, true);

  const denied = await validateToolboxAssetForPlaybook({
    assetId: "news-brief-template",
    playbookId: "document-intelligence",
    manifest,
  });
  assert.equal(denied.ok, false);
  assert.match(denied.error, /not approved for playbook/);

  const missing = await validateToolboxAssetForPlaybook({
    assetId: "non-existent-asset",
    playbookId: "news-intelligence",
    manifest,
  });
  assert.equal(missing.ok, false);
});

await test("quality gates enforce programmatic evidence", () => {
  const goodBrief = verifyNewsBriefChecks({
    briefId: "brief-1",
    storyCount: 3,
    urlsValid: true,
    usedStoredOnly: true,
  });
  assert.equal(deriveExecutionStatus(goodBrief), "completed");

  const missingBrief = verifyNewsBriefChecks({
    briefId: null,
    storyCount: 0,
    urlsValid: true,
    usedStoredOnly: true,
  });
  assert.equal(deriveExecutionStatus(missingBrief), "needs_review");

  const missingStory = verifyStoryCheck({
    storyFound: false,
    storyUrl: null,
    usedPageText: false,
    sourceDisclosed: true,
  });
  assert.equal(deriveExecutionStatus(missingStory), "failed");

  const failedDelivery = verifyDeliveryCheck({
    attempted: true,
    delivered: false,
    detail: "Telegram HTTP 500",
  });
  assert.equal(failedDelivery.outcome, "failed");
});

await test("improvement proposal requires owner approval and differs in version", () => {
  const proposal = createImprovementProposal({
    id: "prop-001",
    playbookId: "news-intelligence",
    proposedVersion: "1.1.0",
    reason: "Clarify duplicate headline grouping rules after review.",
    proposedChangeSummary: "Add explicit guidance for canonical URL clustering.",
  });
  assert.equal(proposal.requiresOwnerApproval, true);
  assert.equal(proposal.status, "proposed");

  assert.throws(() =>
    createImprovementProposal({
      id: "prop-002",
      playbookId: "news-intelligence",
      proposedVersion: "1.0.0",
      reason: "Same version should fail validation.",
      proposedChangeSummary: "No change.",
    })
  );
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} playbook, toolbox & quality-gate tests passed (0 outbound HTTP requests)`);
