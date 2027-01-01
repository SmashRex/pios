import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase5-playbook-architecture");

const [
  { interpretationToResolvedIntent },
  { defaultContextStore },
  { handleConversationMessage },
  { resolveIntent },
  { evaluatePlaybookExecutionGate, RUNTIME_CAPABILITY_MANIFEST, verifyPlaybookCapabilities },
  { clearMockExecutions, finishPlaybookExecution, startPlaybookExecution },
  { loadPlaybook },
  { PLAYBOOK_INTENT_PRECEDENCE, PLAYBOOK_REGISTRY, validateRegistry },
  { resolvePlaybookForIntent },
  { loadToolboxManifest },
  { handleTextMessage },
] = await Promise.all([
  import("../src/ai/language-understanding.js"),
  import("../src/intelligence/interaction/context-resolver.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/playbooks/capabilities.js"),
  import("../src/intelligence/playbooks/executor.js"),
  import("../src/intelligence/playbooks/loader.js"),
  import("../src/intelligence/playbooks/registry.js"),
  import("../src/intelligence/playbooks/resolver.js"),
  import("../src/intelligence/toolbox/manifest.js"),
  import("../src/telegram/handle-text-message.js"),
]);

import type { ResolvedIntent } from "../src/intelligence/interaction/intent-contract.js";
import type { PlaybookExecutionRecord, PlaybookRegistryEntry } from "../src/intelligence/playbooks/types.js";
import type { RuntimeCapabilitySpec } from "../src/intelligence/playbooks/capabilities.js";

function makeIntent(overrides: Partial<ResolvedIntent> & Pick<ResolvedIntent, "intent">): ResolvedIntent {
  return {
    confidence: 0.95,
    topic: null,
    category: null,
    timeWindow: null,
    storyReference: null,
    documentReference: null,
    reminderReference: null,
    watchName: null,
    watchKeywords: null,
    stylePreferences: null,
    needsClarification: false,
    clarificationQuestion: null,
    recommendedPlaybookId: null,
    reason: "test intent",
    source: "llm",
    ...overrides,
  };
}

function makeFakeDeps(params: {
  intent: ResolvedIntent;
  playbookRegistry?: readonly PlaybookRegistryEntry[];
  capabilityManifest?: Readonly<Record<string, RuntimeCapabilitySpec>>;
  loadPlaybookImpl?: typeof loadPlaybook;
  onStartExecution?: (rec: PlaybookExecutionRecord) => void;
  onSearchStoredNews?: () => void;
  onGetBrief?: () => void;
  onCreateReminder?: () => void;
  onDeleteDocument?: () => void;
  onCancelReminder?: () => void;
  onRemoveWatch?: () => void;
}) {
  const started: PlaybookExecutionRecord[] = [];
  const finished: PlaybookExecutionRecord[] = [];
  const contextStore = defaultContextStore;

  return {
    started,
    finished,
    contextStore,
    overrides: {
      contextStore,
      playbookRegistry: params.playbookRegistry,
      capabilityManifest: params.capabilityManifest,
      interpretLanguageUnderstanding: async () => null,
      resolveIntent: async () => params.intent,
      loadPlaybook: params.loadPlaybookImpl ?? loadPlaybook,
      startPlaybookExecution: async (p: Parameters<typeof startPlaybookExecution>[0]) => {
        const rec = await startPlaybookExecution(p);
        started.push(rec);
        params.onStartExecution?.(rec);
        return rec;
      },
      finishPlaybookExecution: async (
        rec: PlaybookExecutionRecord,
        p: Parameters<typeof finishPlaybookExecution>[1]
      ) => {
        const done = await finishPlaybookExecution(rec, p);
        finished.push(done);
        return done;
      },
      getBrief: async () => {
        params.onGetBrief?.();
        return {
          text: null,
          briefId: null,
          storiesOffered: 0,
          picks: [],
        } as unknown as Awaited<ReturnType<typeof import("../src/intelligence/interaction/conversation-service.js").handleConversationMessage>> extends never ? never : any;
      },
      searchStoredNews: async () => {
        params.onSearchStoredNews?.();
        return [];
      },
      createReminder: async () => {
        params.onCreateReminder?.();
        throw new Error("Should not create reminder");
      },
      deleteStoredDocument: async () => {
        params.onDeleteDocument?.();
        return false;
      },
      getStoredDocumentById: async () => null,
      cancelReminder: async () => {
        params.onCancelReminder?.();
        return null;
      },
      deleteTopicWatcherById: async () => {
        params.onRemoveWatch?.();
        return false;
      },
      askAi: async () => ({
        text: "Synthesized answer from stored evidence.",
        modelId: "mock-model",
        provider: "gemini" as const,
        keySlot: "gemini-key-1" as const,
        fallbackUsed: false,
        attempts: [],
        latencyMs: 5,
      }),
      loadPrompt: async () => ({
        id: "mock",
        version: 1,
        text: "Mock prompt",
      }),
    },
  };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  clearMockExecutions();
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

// 1. Active eligible playbook selected over a planned recommendation
await test("1. active eligible playbook selected over planned recommendation", () => {
  const res = resolvePlaybookForIntent("GET_RESEARCH_INFORMATION", "research-library");
  assert.equal(res.executable, true);
  assert.equal(res.playbook.id, "research-methodology");
  assert.ok(res.rejectedRecommendations.some((r) => r.playbookId === "research-library" && r.source === "recommended"));
  assert.match(res.rejectedRecommendations[0]!.reason, /planned/i);
});

// 2. Inactive preferred playbook does not block eligible active alternative
await test("2. inactive preferred playbook does not block active alternative", () => {
  const modifiedRegistry: PlaybookRegistryEntry[] = PLAYBOOK_REGISTRY.map((entry) =>
    entry.id === "news-intelligence" ? { ...entry, status: "disabled" } : entry
  );
  const res = resolvePlaybookForIntent("CONTINUE_STORY_DISCUSSION", null, modifiedRegistry);
  assert.equal(res.executable, true);
  assert.equal(res.playbook.id, "general-conversation");
  assert.ok(
    res.rejectedRecommendations.some((r) => r.playbookId === "news-intelligence" && r.source === "preferred")
  );
});

// 3. Precedence, priority, and unresolved ambiguity
await test("3. competing active candidates resolve by precedence/priority and block unresolved ties", () => {
  const defaultRes = resolvePlaybookForIntent("CONTINUE_STORY_DISCUSSION");
  assert.equal(defaultRes.executable, true);
  assert.equal(defaultRes.playbook.id, "news-intelligence");

  const baseEntry: PlaybookRegistryEntry = {
    id: "cand-a",
    name: "Candidate A",
    version: "1.0.0",
    status: "active",
    description: "First active candidate for test intent.",
    relativePath: "core/a.md",
    intents: ["GET_SYSTEM_INFO"],
    requiredCapabilities: ["telegram_reply"],
    toolboxAssetIds: [],
    qualityCheckIds: ["check_a"],
    requiresOwnerApprovalFor: [],
  };
  const candB: PlaybookRegistryEntry = {
    ...baseEntry,
    id: "cand-b",
    name: "Candidate B",
    relativePath: "core/b.md",
  };

  // Distinct priorities resolve deterministically
  const priorityRes = resolvePlaybookForIntent(
    "GET_SYSTEM_INFO",
    null,
    [
      { ...baseEntry, priority: 10 },
      { ...candB, priority: 20 },
    ],
    {}
  );
  assert.equal(priorityRes.executable, true);
  assert.equal(priorityRes.playbook.id, "cand-b");

  // Unresolved tie returns ambiguous
  const tieRes = resolvePlaybookForIntent("GET_SYSTEM_INFO", null, [baseEntry, candB], {});
  assert.equal(tieRes.executable, false);
  assert.equal(tieRes.status, "ambiguous");
});

await test("3b. handleConversationMessage blocks ambiguous resolution without creating execution", async () => {
  const baseEntry: PlaybookRegistryEntry = {
    id: "cand-a",
    name: "Candidate A",
    version: "1.0.0",
    status: "active",
    description: "First active candidate for test intent.",
    relativePath: "core/general-conversation.md",
    intents: ["GET_TOPIC_NEWS"],
    requiredCapabilities: ["stored_news"],
    toolboxAssetIds: [],
    qualityCheckIds: [],
    requiresOwnerApprovalFor: [],
  };
  const candB: PlaybookRegistryEntry = {
    ...baseEntry,
    id: "cand-b",
    name: "Candidate B",
    relativePath: "intelligence/news-intelligence.md",
  };
  let newsCalled = false;
  const fake = makeFakeDeps({
    intent: makeIntent({ intent: "GET_TOPIC_NEWS", topic: "AI" }),
    playbookRegistry: [baseEntry, candB],
    onSearchStoredNews: () => {
      newsCalled = true;
    },
  });
  const res = await handleConversationMessage(
    { chatId: 1001, text: "Give me AI news" },
    fake.overrides
  );
  assert.equal(res.playbookStatus, "ambiguous");
  assert.equal(res.execution, null);
  assert.equal(fake.started.length, 0);
  assert.equal(newsCalled, false);
});

// 4. Rejected recommendations recorded in resolution and execution inputSummary
await test("4. rejected recommendations recorded in resolution and execution.inputSummary", async () => {
  const fake = makeFakeDeps({
    intent: makeIntent({
      intent: "GET_RESEARCH_INFORMATION",
      topic: "attention mechanisms",
      recommendedPlaybookId: "research-library",
    }),
  });
  const res = await handleConversationMessage(
    { chatId: 1002, text: "Research attention mechanisms" },
    fake.overrides
  );
  assert.equal(res.playbookId, "research-methodology");
  assert.ok(res.execution !== null);
  const summary = res.execution.inputSummary;
  assert.equal(summary.frontmatterValidated, true);
  assert.ok(Array.isArray(summary.rejectedRecommendations));
  const rejected = summary.rejectedRecommendations as Array<{ playbookId: string; reason: string; source: string }>;
  assert.ok(rejected.some((r) => r.playbookId === "research-library" && r.source === "recommended"));

  // Unregistered & mismatched recommendations
  const badRes = resolvePlaybookForIntent("GET_TOPIC_NEWS", "non-existent-pb");
  assert.equal(badRes.executable, true);
  assert.equal(badRes.playbook.id, "news-intelligence");
  assert.ok(badRes.rejectedRecommendations.some((r) => r.playbookId === "non-existent-pb"));

  const mismatchRes = resolvePlaybookForIntent("GET_TOPIC_NEWS", "reminder-management");
  assert.equal(mismatchRes.executable, true);
  assert.equal(mismatchRes.playbook.id, "news-intelligence");
  assert.ok(mismatchRes.rejectedRecommendations.some((r) => r.playbookId === "reminder-management" && /does not declare intent/.test(r.reason)));
});

// 5. Invalid registry definitions rejected by validateRegistry()
await test("5. validateRegistry catches invalid ID, semver, path, intent, capability, approval, overlap, and duplicates", () => {
  assert.deepEqual(validateRegistry(PLAYBOOK_REGISTRY), { ok: true });
  assert.ok(PLAYBOOK_INTENT_PRECEDENCE.CONTINUE_STORY_DISCUSSION);
  assert.ok(PLAYBOOK_INTENT_PRECEDENCE.GET_RESEARCH_INFORMATION);

  const validSample: PlaybookRegistryEntry = {
    id: "sample-pb",
    name: "Sample Playbook",
    version: "1.0.0",
    status: "active",
    description: "Valid sample playbook description.",
    relativePath: "core/sample.md",
    intents: ["GET_SYSTEM_INFO"],
    requiredCapabilities: ["telegram_reply"],
    toolboxAssetIds: ["quality-gate-checklist"],
    qualityCheckIds: ["check_one"],
    requiresOwnerApprovalFor: [],
  };

  assert.equal(validateRegistry([{ ...validSample, id: "BAD_ID" }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, version: "1.0" }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, relativePath: "../escape.md" }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, relativePath: "core/not-markdown.txt" }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, intents: ["NOT_A_REAL_INTENT" as never] }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, intents: ["GET_SYSTEM_INFO", "GET_SYSTEM_INFO"] }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, requiredCapabilities: [] }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, requiredCapabilities: ["job_discovery"] }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, requiredCapabilities: ["telegram_reply", "telegram_reply"] }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, toolboxAssetIds: ["a", "a"] }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, qualityCheckIds: ["q", "q"] }]).ok, false);
  assert.equal(validateRegistry([{ ...validSample, requiresOwnerApprovalFor: ["x", "x"] }]).ok, false);

  // Destructive intent without required approval declaration
  const missingApproval = validateRegistry([
    { ...validSample, intents: ["DELETE_DOCUMENT"], requiresOwnerApprovalFor: [] },
  ]);
  assert.equal(missingApproval.ok, false);
  assert.ok(missingApproval.errors.some((e) => /delete_document/.test(e)));

  // Overlapping active intents without precedence or distinct priorities
  const overlap = validateRegistry(
    [validSample, { ...validSample, id: "sample-two", relativePath: "core/sample-two.md" }],
    { precedence: {} }
  );
  assert.equal(overlap.ok, false);
  assert.ok(overlap.errors.some((e) => /overlapping playbooks/i.test(e)));
});

// 6 & 7. Invalid frontmatter and registry/frontmatter mismatch rejected by loadPlaybook()
await test("6 & 7. loadPlaybook rejects invalid frontmatter and registry/frontmatter mismatches", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "pios-phase5-pb-"));
  try {
    const manifest = await loadToolboxManifest();
    // Verify the fixed real reminder-management.md matches PLAYBOOK_REGISTRY (including requiresOwnerApprovalFor)
    const reminderLoaded = await loadPlaybook("reminder-management", { toolboxManifest: manifest });
    assert.deepEqual(reminderLoaded.frontmatter.requiresOwnerApprovalFor, ["cancel_reminder"]);

    const entry: PlaybookRegistryEntry = {
      id: "fixture-pb",
      name: "Fixture Playbook",
      version: "1.0.0",
      status: "active",
      description: "Fixture playbook for strict loader tests.",
      relativePath: "fixture.md",
      intents: ["GET_SYSTEM_INFO"],
      requiredCapabilities: ["telegram_reply"],
      toolboxAssetIds: [],
      qualityCheckIds: ["check_a"],
      requiresOwnerApprovalFor: [],
    };

    const writeFixture = (content: string) => writeFile(join(tempRoot, "fixture.md"), content);
    const loadFixture = () =>
      loadPlaybook("fixture-pb", { playbooksRoot: tempRoot, validateAssets: false, registry: [entry] });

    // Missing frontmatter
    await writeFixture("# Just a heading\nBody text");
    await assert.rejects(loadFixture, /missing valid YAML frontmatter/);

    // Malformed frontmatter line
    await writeFixture(`---\nid: fixture-pb\nbad line without colon\n---\nBody`);
    await assert.rejects(loadFixture, /Malformed frontmatter line/);

    // Empty body
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: active
description: Fixture playbook for strict loader tests.
intents:
  - GET_SYSTEM_INFO
---
   `);
    await assert.rejects(loadFixture, /empty instruction body/);

    // Invalid status
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: beta
description: Fixture playbook for strict loader tests.
intents:
  - GET_SYSTEM_INFO
---
Body text here.`);
    await assert.rejects(loadFixture, /invalid metadata/);

    // Name mismatch
    await writeFixture(`---
id: fixture-pb
name: Wrong Name
version: 1.0.0
status: active
description: Fixture playbook for strict loader tests.
intents:
  - GET_SYSTEM_INFO
---
Body text here.`);
    await assert.rejects(loadFixture, /name mismatch/);

    // Description mismatch
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: active
description: Completely different description text.
intents:
  - GET_SYSTEM_INFO
---
Body text here.`);
    await assert.rejects(loadFixture, /description mismatch/);

    // Intents mismatch
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: active
description: Fixture playbook for strict loader tests.
intents:
  - GENERAL_CONVERSATION
---
Body text here.`);
    await assert.rejects(loadFixture, /intents mismatch/);

    // Inline empty array mismatch against non-empty registry requiredCapabilities
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: active
description: Fixture playbook for strict loader tests.
intents:
  - GET_SYSTEM_INFO
requiredCapabilities: []
---
Body text here.`);
    await assert.rejects(loadFixture, /requiredCapabilities mismatch/);

    // qualityChecks mismatch
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: active
description: Fixture playbook for strict loader tests.
intents:
  - GET_SYSTEM_INFO
qualityChecks:
  - wrong_check
---
Body text here.`);
    await assert.rejects(loadFixture, /qualityChecks mismatch/);

    // toolboxAssets mismatch
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: active
description: Fixture playbook for strict loader tests.
intents:
  - GET_SYSTEM_INFO
toolboxAssets:
  - unexpected-asset
---
Body text here.`);
    await assert.rejects(loadFixture, /toolboxAssets mismatch/);

    // requiresOwnerApprovalFor mismatch
    await writeFixture(`---
id: fixture-pb
name: Fixture Playbook
version: 1.0.0
status: active
description: Fixture playbook for strict loader tests.
intents:
  - GET_SYSTEM_INFO
requiresOwnerApprovalFor:
  - cancel_reminder
---
Body text here.`);
    await assert.rejects(loadFixture, /requiresOwnerApprovalFor mismatch/);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

// 8. Missing/unimplemented capability blocks BOTH destructive and non-destructive playbooks
await test("8. unavailable capability blocks both non-destructive and destructive playbooks", async () => {
  const capCheck = verifyPlaybookCapabilities(["stored_news", "job_discovery"]);
  assert.equal(capCheck.passed, false);
  assert.deepEqual(capCheck.missing, ["job_discovery"]);

  // Non-destructive blocked
  let newsCalled = false;
  const nonDestructiveManifest = {
    ...RUNTIME_CAPABILITY_MANIFEST,
    stored_news: { id: "stored_news", implemented: false, description: "Simulated outage" },
  };
  const ndFake = makeFakeDeps({
    intent: makeIntent({ intent: "GET_TOPIC_NEWS", topic: "AI" }),
    capabilityManifest: nonDestructiveManifest,
    onSearchStoredNews: () => {
      newsCalled = true;
    },
  });
  const ndRes = await handleConversationMessage(
    { chatId: 1003, text: "AI news" },
    ndFake.overrides
  );
  assert.equal(ndRes.playbookStatus, "blocked");
  assert.equal(ndRes.execution, null);
  assert.equal(ndFake.started.length, 0);
  assert.equal(newsCalled, false);
  assert.match(ndRes.qualityChecks[0]!.evidence, /stored_news/);

  // Destructive blocked
  let deleteCalled = false;
  const destructiveManifest = {
    ...RUNTIME_CAPABILITY_MANIFEST,
    document_delete: { id: "document_delete", implemented: false, description: "Simulated outage" },
  };
  const dFake = makeFakeDeps({
    intent: makeIntent({ intent: "DELETE_DOCUMENT", documentReference: { documentId: randomUUID(), query: null, refersToPrevious: false } }),
    capabilityManifest: destructiveManifest,
    onDeleteDocument: () => {
      deleteCalled = true;
    },
  });
  const dRes = await handleConversationMessage(
    { chatId: 1004, text: "delete that document" },
    dFake.overrides
  );
  assert.equal(dRes.playbookStatus, "blocked");
  assert.equal(dRes.execution, null);
  assert.equal(dFake.started.length, 0);
  assert.equal(deleteCalled, false);
});

// 9. Available capabilities allow execution and populate capabilityCheck
await test("9. available capabilities permit execution and populate capabilityCheck", async () => {
  let newsSearched = false;
  const fake = makeFakeDeps({
    intent: makeIntent({ intent: "GET_TOPIC_NEWS", topic: "quantum" }),
    onSearchStoredNews: () => {
      newsSearched = true;
    },
  });
  const res = await handleConversationMessage(
    { chatId: 1005, text: "latest quantum news" },
    fake.overrides
  );
  assert.equal(res.playbookId, "news-intelligence");
  assert.equal(newsSearched, true);
  assert.ok(res.execution !== null);
  assert.deepEqual(res.execution.inputSummary.capabilityCheck, {
    passed: true,
    required: ["stored_news", "brief_generation", "safe_article_fetch", "gemini_analysis"],
    missing: [],
  });
});

// 10. Approval declaration enforcement & mismatch blocking
await test("10. undeclared or mismatched approval is blocked by execution gate", async () => {
  const loaded = await loadPlaybook("document-intelligence");
  const entryWithoutApproval: PlaybookRegistryEntry = {
    ...loaded.registry,
    requiresOwnerApprovalFor: [],
  };
  const undeclared = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: entryWithoutApproval,
    loadedPlaybook: loaded,
    confirmedDestructiveAction: null,
  });
  assert.equal(undeclared.allowed, false);
  assert.equal(undeclared.code, "approval_undeclared");

  const mismatched = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: loaded.registry,
    loadedPlaybook: loaded,
    confirmedDestructiveAction: "cancel_reminder",
  });
  assert.equal(mismatched.allowed, false);
  assert.equal(mismatched.code, "approval_mismatch");

  // Also via handleConversationMessage
  let deleteCalled = false;
  const registryWithoutApproval = PLAYBOOK_REGISTRY.map((entry) =>
    entry.id === "document-intelligence" ? { ...entry, requiresOwnerApprovalFor: [] } : entry
  );
  const fake = makeFakeDeps({
    intent: makeIntent({
      intent: "DELETE_DOCUMENT",
      documentReference: { documentId: randomUUID(), query: null, refersToPrevious: false },
    }),
    playbookRegistry: registryWithoutApproval,
    loadPlaybookImpl: async (id) => ({
      ...(await loadPlaybook(id)),
      registry: registryWithoutApproval.find((e) => e.id === id)!,
    }),
    onDeleteDocument: () => {
      deleteCalled = true;
    },
  });
  const res = await handleConversationMessage(
    { chatId: 1006, text: "delete doc" },
    fake.overrides
  );
  assert.equal(res.playbookStatus, "blocked");
  assert.equal(res.execution, null);
  assert.equal(deleteCalled, false);
});

// 11. Missing approval prevents protected destructive side effect
await test("11. missing approval prevents destructive side effect and /confirm routes through handleConversationMessage", async () => {
  let deleteCalled = false;
  const fake = makeFakeDeps({
    intent: makeIntent({
      intent: "DELETE_DOCUMENT",
      documentReference: { documentId: randomUUID(), query: null, refersToPrevious: false },
    }),
    onDeleteDocument: () => {
      deleteCalled = true;
    },
  });
  const res = await handleConversationMessage(
    { chatId: 1007, text: "delete this document" },
    fake.overrides
  );
  assert.equal(deleteCalled, false);
  assert.ok(res.playbookId === "document-intelligence");

  // Confirm Telegram /confirm routes strictly through handleConversationMessage
  const token = randomUUID();
  let capturedText = "";
  await handleTextMessage(
    {
      chat: { id: 1007, type: "private" },
      update: { update_id: 901 },
      message: { message_id: 55, text: `/confirm ${token}` },
      replyWithChatAction: async () => true,
    } as never,
    {
      findWhatAReplyRefersTo: async () => ({
        entity: null,
        repliedMessageText: null,
        messageContext: null,
      }),
      handleConversationMessage: async (input) => {
        capturedText = input.text;
        return {
          text: "Blocked by playbook gate.",
          intent: makeIntent({ intent: "DELETE_DOCUMENT" }),
          playbookId: "document-intelligence",
          playbookStatus: "blocked",
          execution: null,
          qualityChecks: [],
        };
      },
      replyAndStore: async () => ({ chat: { id: 1007 }, message_id: 56 } as never),
      linkMessageToEntity: async () => undefined as never,
      updatePlaybookDeliveryStatus: async () => {},
      contextStore: fake.contextStore,
    }
  );
  assert.equal(capturedText, `CONFIRM ${token}`);
});

// 12 & 13. Playbook load failure blocks BOTH destructive & non-destructive playbooks and creates NO execution record
await test("12 & 13. playbook load failure stops execution with null execution for both non-destructive and destructive intents", async () => {
  let briefCalled = false;
  let newsCalled = false;
  const ndFake = makeFakeDeps({
    intent: makeIntent({ intent: "GET_GENERAL_NEWS_BRIEF" }),
    loadPlaybookImpl: async () => {
      throw new Error("Simulated markdown corruption");
    },
    onGetBrief: () => {
      briefCalled = true;
    },
    onSearchStoredNews: () => {
      newsCalled = true;
    },
  });
  const ndRes = await handleConversationMessage(
    { chatId: 1008, text: "give me today's brief" },
    ndFake.overrides
  );
  assert.equal(ndRes.playbookStatus, "blocked");
  assert.equal(ndRes.execution, null);
  assert.equal(ndFake.started.length, 0);
  assert.equal(briefCalled, false);
  assert.equal(newsCalled, false);
  assert.match(ndRes.qualityChecks[0]!.evidence, /Simulated markdown corruption/);

  let cancelCalled = false;
  const dFake = makeFakeDeps({
    intent: makeIntent({ intent: "CANCEL_REMINDER", reminderReference: { reminderId: randomUUID(), query: null, position: null, refersToPrevious: false } }),
    loadPlaybookImpl: async () => {
      throw new Error("Simulated reminder playbook missing");
    },
    onCancelReminder: () => {
      cancelCalled = true;
    },
  });
  const dRes = await handleConversationMessage(
    { chatId: 1009, text: "cancel my reminder" },
    dFake.overrides
  );
  assert.equal(dRes.playbookStatus, "blocked");
  assert.equal(dRes.execution, null);
  assert.equal(dFake.started.length, 0);
  assert.equal(cancelCalled, false);
  assert.match(dRes.qualityChecks[0]!.evidence, /Simulated reminder playbook missing/);
});

// 14. Successful execution produces accurate enriched execution record
await test("14. successful execution record captures selection, capability, approval, frontmatter, and validated assets", async () => {
  const fake = makeFakeDeps({
    intent: makeIntent({ intent: "GET_TOPIC_NEWS", topic: "robotics" }),
  });
  const res = await handleConversationMessage(
    { chatId: 1010, text: "robotics news" },
    fake.overrides
  );
  assert.equal(res.playbookId, "news-intelligence");
  assert.ok(res.execution !== null);
  const summary = res.execution.inputSummary;
  assert.equal(typeof summary.selectionReason, "string");
  assert.equal(summary.frontmatterValidated, true);
  assert.deepEqual(summary.rejectedRecommendations, []);
  assert.deepEqual(summary.approvalCheck, {
    required: null,
    declared: true,
    confirmed: false,
    mode: "execute",
  });
  assert.ok(Array.isArray(summary.validatedAssets));
  assert.ok((summary.validatedAssets as string[]).includes("quality-gate-checklist"));
});

// 15. AI, quantum computing, and Nigeria-specific routing distinctions preserved
await test("15. AI, quantum computing, and Nigeria routing distinctions preserved", async () => {
  const now = new Date("2026-12-31T08:00:00Z");

  // AI news -> GET_TOPIC_NEWS / news-intelligence
  const aiNews = interpretationToResolvedIntent(
    {
      originalText: "What's happening in AI today?",
      normalizedText: "what's happening in ai today",
      intent: "GET_AI_INFORMATION",
      communicativePurpose: "ask_question",
      confidence: 0.94,
      parameters: { topic: "AI" },
      contextReferences: [],
      ambiguities: [],
      requiresClarification: false,
      suggestedPlaybook: "ai-intelligence",
      reasoningSummary: "AI news query",
    } as never,
    "fallback"
  );
  assert.equal(aiNews.intent, "GET_TOPIC_NEWS");
  assert.equal(aiNews.recommendedPlaybookId, "news-intelligence");

  // Quantum news -> GET_TOPIC_NEWS / news-intelligence
  const qNews = interpretationToResolvedIntent(
    {
      originalText: "Any quantum computing news?",
      normalizedText: "any quantum computing news",
      intent: "GET_QUANTUM_INFORMATION",
      communicativePurpose: "ask_question",
      confidence: 0.92,
      parameters: {},
      contextReferences: [],
      ambiguities: [],
      requiresClarification: false,
      suggestedPlaybook: "quantum-intelligence",
      reasoningSummary: "Quantum news query",
    } as never,
    "fallback"
  );
  assert.equal(qNews.intent, "GET_TOPIC_NEWS");
  assert.equal(qNews.recommendedPlaybookId, "news-intelligence");

  // Nigeria tech news -> GET_CATEGORY_NEWS / Nigeria / news-intelligence
  const ngNews = interpretationToResolvedIntent(
    {
      originalText: "Latest Nigeria tech news",
      normalizedText: "latest nigeria tech news",
      intent: "GET_NIGERIA_TECH_INFORMATION",
      communicativePurpose: "request_action",
      confidence: 0.93,
      parameters: {},
      contextReferences: [],
      ambiguities: [],
      requiresClarification: false,
      suggestedPlaybook: "nigeria-intelligence",
      reasoningSummary: "Nigeria tech news query",
    } as never,
    "fallback"
  );
  assert.equal(ngNews.intent, "GET_CATEGORY_NEWS");
  assert.equal(ngNews.category, "Nigeria");
  assert.equal(ngNews.recommendedPlaybookId, "news-intelligence");

  // Planned Nigeria policy-version tracking stays blocked
  const ngPolicy = await resolveIntent("Track the NITDA draft bill policy version history", {
    now,
    allowLlm: false,
  });
  assert.equal(ngPolicy.intent, "GET_NIGERIA_TECH_INFORMATION");
  const ngPolicyRes = resolvePlaybookForIntent(ngPolicy.intent, ngPolicy.recommendedPlaybookId);
  assert.equal(ngPolicyRes.executable, false);
  assert.equal(ngPolicyRes.playbook?.id, "nigeria-intelligence");

  // Planned quantum research/explanation stays distinct from news
  const qResearch = await resolveIntent("Explain quantum error correction", {
    now,
    allowLlm: false,
  });
  assert.equal(qResearch.intent, "GET_QUANTUM_INFORMATION");
  const qResearchRes = resolvePlaybookForIntent(qResearch.intent, qResearch.recommendedPlaybookId);
  assert.equal(qResearchRes.executable, false);
  assert.equal(qResearchRes.playbook?.id, "quantum-intelligence");
});

// 16. finishPlaybookExecution preserves non-durable status and explicit error when start persistence failed
await test("16. finishPlaybookExecution never claims clean durability when start persistence failed", async () => {
  const nonDurableRecord = {
    ...(await startPlaybookExecution({
      chatId: 1011,
      playbookId: "news-intelligence",
      playbookVersion: "1.0.0",
      intent: "GET_TOPIC_NEWS",
    })),
    durablyRecorded: false,
  };
  const finished = await finishPlaybookExecution(nonDurableRecord, {
    qualityChecks: [],
    deliveryStatus: "delivered",
  });
  assert.equal(finished.durablyRecorded, false);
  assert.equal(finished.deliveryStatus, "skipped");
  assert.equal(finished.status, "completed_with_warnings");
  assert.match(finished.error ?? "", /not durably recorded/i);
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} Phase 5 playbook architecture tests passed (0 outbound HTTP requests)`);
