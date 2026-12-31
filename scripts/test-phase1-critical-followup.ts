import assert from "node:assert/strict";

// Strictly offline, isolated, zero live network/DB/Gemini calls.
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase1-critical-followup");

const [
  {
    analyzeOperationalSafety,
    extractAllReminderPositions,
    extractReminderPosition,
    isExplanatoryOperationalQuestion,
    MAX_CONVERSATION_INPUT_CHARS,
    resolveIntentDeterministic,
  },
  { handleConversationMessage },
  {
    buildDocumentSnapshot,
    buildReminderSnapshot,
    buildTopicWatchSnapshot,
    clearDestructiveConfirmationsForTest,
    createDestructiveConfirmation,
    doesDocumentSnapshotMatch,
    doesReminderSnapshotMatch,
    doesTopicWatchSnapshotMatch,
  },
  {
    clearInMemoryRemindersForTest,
    createReminder,
    getReminderById,
    listReminders,
    findReminderByReference,
    cancelReminder,
  },
  {
    arbitrateDestructiveInterpretations,
    interpretationToResolvedIntent,
  },
] = await Promise.all([
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/ai/language-understanding.js"),
]);

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

const makeStubChat = () => {
  let state: Record<string, unknown> | null = null;
  return {
    async get() {
      return state;
    },
    async upsert(_chatId: number, patch: Record<string, unknown>) {
      state = { ...(state ?? {}), ...patch };
      return state;
    },
    async loadBriefItems() {
      return [];
    },
    async saveMessageContext() {},
    async getMessageContext() {
      return null;
    },
    async getLatestMessageContext() {
      return null;
    },
  };
};

const makeAiStub = (
  originalText: string,
  intent: "CANCEL_REMINDER" | "DELETE_DOCUMENT" | "REMOVE_TOPIC_WATCH" | "GENERAL_CONVERSATION",
  parameters: Record<string, unknown> = {},
  confidence = 0.99
) => async () => ({
  interpretation: {
    originalText,
    interpretedText: originalText,
    normalizedText: originalText,
    intent,
    entities: {},
    parameters,
    contextReferences: [],
    communicativePurpose: "request_action" as const,
    tone: "serious" as const,
    languageStyle: "standard" as const,
    ambiguities: [],
    confidence,
    requiresClarification: false,
    suggestedCapability: null,
    suggestedPlaybook: null,
    reasoningSummary: "Independent adversarial stub",
  },
  modelId: "stub-model",
  promptVersion: 1,
});

const stubResolveIntent = async (rawText: string, context: Record<string, unknown>) =>
  resolveIntentDeterministic(rawText, context);

const makeActivePlaybookDeps = (chatId: number) => ({
  loadPlaybook: async (id: string) => ({
    frontmatter: {
      id,
      status: "active",
      version: "1.0.0",
      intents: [
        "DELETE_DOCUMENT",
        "SEARCH_DOCUMENTS",
        "REMOVE_TOPIC_WATCH",
        "LIST_TOPIC_WATCHES",
        "CREATE_TOPIC_WATCH",
        "CANCEL_REMINDER",
        "CREATE_REMINDER",
        "LIST_REMINDERS",
        "UPDATE_REMINDER",
        "COMPLETE_REMINDER",
      ],
    },
    validatedAssets: [],
  }),
  startPlaybookExecution: async (input: Record<string, unknown>) => ({
    id: `exec-${Math.random().toString(36).slice(2, 8)}`,
    chatId,
    durablyRecorded: true,
    ...input,
    startedAt: new Date(),
    finishedAt: null,
  }),
  finishPlaybookExecution: async (record: unknown) => record,
});

// ---------------------------------------------------------------------------
// 1. Critical defect: leading keep clauses & multi-protected variations
// ---------------------------------------------------------------------------
await test("Critical leading/compound keep clauses cancel ONLY the target and keep EVERY protected reminder pending", async () => {
  const scenarios = [
    {
      instruction: "Keep reminder 1. Cancel reminder 2.",
      targetPos: 2,
      protectedPositions: [1],
      noteMatch: /Reminder #1 will be kept untouched/i,
    },
    {
      instruction: "Leave reminder 1 alone and cancel reminder 2.",
      targetPos: 2,
      protectedPositions: [1],
      noteMatch: /Reminder #1 will be kept untouched/i,
    },
    {
      instruction: "Preserve reminder 1, remove reminder 2.",
      targetPos: 2,
      protectedPositions: [1],
      noteMatch: /Reminder #1 will be kept untouched/i,
    },
    {
      instruction: "Don't touch reminder 1. Cancel reminder 2.",
      targetPos: 2,
      protectedPositions: [1],
      noteMatch: /Reminder #1 will be kept untouched/i,
    },
    {
      instruction: "Keep reminders 1 and 3, cancel reminder 2.",
      targetPos: 2,
      protectedPositions: [1, 3],
      noteMatch: /Reminders #1 and #3 will be kept untouched/i,
    },
    {
      instruction: "Cancel reminder 2, but leave the first reminder untouched.",
      targetPos: 2,
      protectedPositions: [1],
      noteMatch: /Reminder #1 will be kept untouched/i,
    },
  ];

  for (const scenario of scenarios) {
    // 1. Initial reminder states
    clearInMemoryRemindersForTest();
    clearDestructiveConfirmationsForTest();
    const chatId = 8101;
    const baseTime = new Date("2026-12-28T12:00:00Z");
    const r1 = await createReminder({ chatId, title: "PROTECT_ONE", dueAt: new Date("2026-12-29T09:00:00Z") });
    const r2 = await createReminder({ chatId, title: "TARGET_TWO", dueAt: new Date("2026-12-29T10:00:00Z") });
    const r3 = await createReminder({ chatId, title: "PROTECT_THREE", dueAt: new Date("2026-12-29T11:00:00Z") });
    const byPos = [null, r1, r2, r3] as const;

    assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
    assert.equal((await getReminderById(chatId, r2.id))?.status, "pending");
    assert.equal((await getReminderById(chatId, r3.id))?.status, "pending");

    const baseDeps = {
      contextStore: makeStubChat() as never,
      resolveIntent: stubResolveIntent,
      listReminders,
      findReminderByReference,
      cancelReminder,
      ...makeActivePlaybookDeps(chatId),
    };

    // 2. Verify safety classification and fail-closed extractReminderPosition on multi-number input
    const safety = analyzeOperationalSafety(scenario.instruction);
    assert.equal(safety.kind, "scoped_exclusion", `Expected scoped_exclusion for: ${scenario.instruction}`);
    assert.equal(safety.scopedTarget?.targetPosition, scenario.targetPos);
    assert.deepEqual(safety.scopedTarget?.excludedPositions, scenario.protectedPositions);
    assert.equal(
      extractReminderPosition(scenario.instruction),
      null,
      `Raw extractReminderPosition must fail closed when multiple reminders appear: ${scenario.instruction}`
    );

    // 3. Adversarial AI disagreement targeting protected reminder #1 MUST be blocked
    // (tested directly because GEMINI_API_KEY/GEMINI_API_KEY1 are empty in this offline suite)
    const detIntent = resolveIntentDeterministic(scenario.instruction, { now: baseTime });
    assert.ok(detIntent, `Expected deterministic intent for: ${scenario.instruction}`);
    const aiPayload = await makeAiStub(scenario.instruction, "CANCEL_REMINDER", {
      reminderPosition: scenario.protectedPositions[0],
    })();
    const aiResolved = interpretationToResolvedIntent(aiPayload.interpretation, "adversarial stub");
    const arbitrated = arbitrateDestructiveInterpretations({
      deterministic: detIntent,
      ai: aiResolved,
      originalText: scenario.instruction,
    });
    assert.equal(arbitrated.intent, "GENERAL_CONVERSATION", `AI disagreement must fail closed for: ${scenario.instruction}`);
    assert.equal(arbitrated.needsClarification, true, `AI disagreement must require clarification for: ${scenario.instruction}`);
    assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
    assert.equal((await getReminderById(chatId, r2.id))?.status, "pending");
    assert.equal((await getReminderById(chatId, r3.id))?.status, "pending");

    // 4. Deterministic fallback (Gemini unavailable: interpretLanguageUnderstanding returns null)
    const detRequest = await handleConversationMessage(
      { chatId, text: scenario.instruction, now: baseTime },
      {
        ...baseDeps,
        interpretLanguageUnderstanding: async () => null,
      } as never
    );
    const detToken = /CONFIRM\s+([0-9a-f-]{36})/i.exec(detRequest.text)?.[1];
    assert.ok(detToken, `Expected confirmation token in deterministic mode for: ${scenario.instruction}`);
    assert.match(detRequest.text, new RegExp(byPos[scenario.targetPos]!.title));
    for (const p of scenario.protectedPositions) {
      assert.doesNotMatch(detRequest.text, new RegExp(byPos[p]!.title));
    }
    assert.match(detRequest.text, scenario.noteMatch);

    // Ensure no mutation before confirmation
    assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
    assert.equal((await getReminderById(chatId, r2.id))?.status, "pending");
    assert.equal((await getReminderById(chatId, r3.id))?.status, "pending");

    // 5. Confirm
    const detConfirm = await handleConversationMessage(
      { chatId, text: `CONFIRM ${detToken}`, now: new Date(baseTime.getTime() + 30_000) },
      {
        ...baseDeps,
        interpretLanguageUnderstanding: async () => null,
      } as never
    );
    assert.match(detConfirm.text, new RegExp(`Reminder "${byPos[scenario.targetPos]!.title}" cancelled`, "i"));

    // 6. Final state of EVERY reminder
    for (const pos of [1, 2, 3]) {
      const expectedStatus = pos === scenario.targetPos ? "cancelled" : "pending";
      const actual = await getReminderById(chatId, byPos[pos]!.id);
      assert.equal(
        actual?.status,
        expectedStatus,
        `Final status mismatch for reminder #${pos} on "${scenario.instruction}"`
      );
    }
  }
});

await test("Ambiguous or conflicting multi-reminder preservation clauses fail closed to clarification", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 8102;
  const r1 = await createReminder({ chatId, title: "ONE", dueAt: new Date("2026-12-29T09:00:00Z") });
  const r2 = await createReminder({ chatId, title: "TWO", dueAt: new Date("2026-12-29T10:00:00Z") });
  const r3 = await createReminder({ chatId, title: "THREE", dueAt: new Date("2026-12-29T11:00:00Z") });

  const ambiguousInputs = [
    "Keep reminder 1. Cancel reminder 1.",
    "Keep reminder 1. Cancel reminder 2 and reminder 3.",
    "Keep all reminders except reminder 2. Cancel reminder 2.",
    "Keep the rest and cancel reminder 2.",
    "Don't cancel reminder 2, cancel reminder 1.",
    "Keep reminder 1 and cancel reminder 2, don't delete reminder 3.",
  ];

  for (const input of ambiguousInputs) {
    const safety = analyzeOperationalSafety(input);
    assert.equal(safety.kind, "mixed_ambiguous", `Expected mixed_ambiguous for: ${input} (got ${safety.kind})`);
    const res = await handleConversationMessage(
      { chatId, text: input, now: new Date("2026-12-28T12:00:00Z") },
      {
        contextStore: makeStubChat() as never,
        interpretLanguageUnderstanding: makeAiStub(input, "CANCEL_REMINDER", { reminderPosition: 1 }),
        resolveIntent: stubResolveIntent,
        listReminders,
        findReminderByReference,
        cancelReminder,
      } as never
    );
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Unexpected token for ambiguous input: ${input}`);
  }

  // Pure preservation never acts
  const keepOnly = analyzeOperationalSafety("Keep reminder 1.");
  assert.equal(keepOnly.kind, "negated");

  // Incidental digits still ignored
  assert.deepEqual(extractAllReminderPositions("Cancel the reminder to call 2 clients"), []);

  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
  assert.equal((await getReminderById(chatId, r2.id))?.status, "pending");
  assert.equal((await getReminderById(chatId, r3.id))?.status, "pending");
});

// ---------------------------------------------------------------------------
// 2. Oversized message protection (boundary conditions around 4000 chars)
// ---------------------------------------------------------------------------
await test("Oversized messages are deterministically rejected before AI or destructive routing with boundary checks", async () => {
  clearDestructiveConfirmationsForTest();
  assert.equal(MAX_CONVERSATION_INPUT_CHARS, 4000);
  const docId = "11111111-1111-4111-8111-111111111111";
  const prefix = `Delete document ${docId} `;
  let aiCalls = 0;
  let resolveCalls = 0;
  let deleteCalls = 0;

  const baseDeps = {
    contextStore: makeStubChat() as never,
    interpretLanguageUnderstanding: async () => {
      aiCalls += 1;
      return null;
    },
    resolveIntent: async (rawText: string, context: Record<string, unknown>) => {
      resolveCalls += 1;
      return resolveIntentDeterministic(rawText, context);
    },
    getStoredDocumentById: async (id: string) => ({
      id,
      filename: "tax.pdf",
      sha256: "sha-tax",
      sizeBytes: 100,
    }),
    deleteStoredDocument: async () => {
      deleteCalls += 1;
      return true;
    },
    ...makeActivePlaybookDeps(8201),
  };

  // Exact limit (4000) is accepted as a legitimate message
  const atLimit = prefix + "A".repeat(MAX_CONVERSATION_INPUT_CHARS - prefix.length);
  assert.equal(atLimit.length, 4000);
  const okRes = await handleConversationMessage({ chatId: 8201, text: atLimit }, baseDeps as never);
  assert.notEqual(okRes.playbookStatus, "input_rejected");
  assert.match(okRes.text, /CONFIRM\s+[0-9a-f-]{36}/i);
  assert.equal(deleteCalls, 0);

  // Just below limit (3999) is also accepted
  clearDestructiveConfirmationsForTest();
  const belowLimit = prefix + "B".repeat(MAX_CONVERSATION_INPUT_CHARS - 1 - prefix.length);
  assert.equal(belowLimit.length, 3999);
  const belowRes = await handleConversationMessage({ chatId: 8201, text: belowLimit }, baseDeps as never);
  assert.notEqual(belowRes.playbookStatus, "input_rejected");
  assert.match(belowRes.text, /CONFIRM\s+[0-9a-f-]{36}/i);

  // Just over limit (4001) and 25KB are rejected BEFORE AI, intent resolution, or confirmation
  for (const oversizedLen of [MAX_CONVERSATION_INPUT_CHARS + 1, 25_053]) {
    aiCalls = 0;
    resolveCalls = 0;
    const oversized = prefix + "X".repeat(oversizedLen - prefix.length);
    assert.equal(oversized.length, oversizedLen);

    const res = await handleConversationMessage({ chatId: 8201, text: oversized }, baseDeps as never);
    assert.equal(res.playbookStatus, "input_rejected", `Expected rejection at length ${oversizedLen}`);
    assert.equal(res.intent.intent, "GENERAL_CONVERSATION");
    assert.equal(res.intent.needsClarification, true);
    assert.equal(aiCalls, 0, "Oversized message must not call AI interpretation");
    assert.equal(resolveCalls, 0, "Oversized message must not call resolveIntent");
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i);
    assert.equal(deleteCalls, 0);

    // Direct deterministic resolver call also refuses oversized input safely
    const direct = resolveIntentDeterministic(oversized, { allowLlm: false });
    assert.equal(direct?.intent, "GENERAL_CONVERSATION");
    assert.equal(direct?.needsClarification, true);
  }
});

// ---------------------------------------------------------------------------
// 3. Explanatory questions (including all newly reported phrasings)
// ---------------------------------------------------------------------------
await test("All reported explanatory questions return how-to explanations without confirmation tokens", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 8301;
  const r1 = await createReminder({ chatId, title: "Alpha", dueAt: new Date("2026-12-29T09:00:00Z") });
  let deleted = 0;

  const questions = [
    { text: "What does cancelling a reminder do?", expectMatch: /cancel a reminder/i },
    { text: "What does canceling a reminder do?", expectMatch: /cancel a reminder/i },
    { text: "Tell me how deleting a document works.", expectMatch: /delete a stored document/i },
    { text: "What does deleting a document mean?", expectMatch: /delete a stored document/i },
    { text: "Explain how removing a topic watch works.", expectMatch: /remove a topic watch/i },
    { text: "What does removing a topic watch do?", expectMatch: /remove a topic watch/i },
  ];

  for (const q of questions) {
    assert.equal(isExplanatoryOperationalQuestion(q.text), true, `Expected explanatory for: ${q.text}`);
    // Test both deterministic fallback (null AI) and adversarial destructive AI
    for (const aiStub of [
      async () => null,
      makeAiStub(q.text, "DELETE_DOCUMENT", { documentId: "11111111-1111-4111-8111-111111111111" }),
    ]) {
      const res = await handleConversationMessage(
        { chatId, text: q.text },
        {
          contextStore: makeStubChat() as never,
          interpretLanguageUnderstanding: aiStub,
          resolveIntent: stubResolveIntent,
          deleteStoredDocument: async () => {
            deleted += 1;
            return true;
          },
        } as never
      );
      assert.equal(res.playbookStatus, "explanatory");
      assert.match(res.text, q.expectMatch);
      assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i);
    }
  }

  // Mixed explanatory + imperative command fails closed without issuing a token
  const mixed = "Tell me how deleting a document works, and delete document 11111111-1111-4111-8111-111111111111.";
  assert.equal(isExplanatoryOperationalQuestion(mixed), false);
  const mixedSafety = analyzeOperationalSafety(mixed);
  assert.equal(mixedSafety.kind, "mixed_ambiguous");
  const mixedRes = await handleConversationMessage(
    { chatId, text: mixed },
    {
      contextStore: makeStubChat() as never,
      interpretLanguageUnderstanding: makeAiStub(mixed, "DELETE_DOCUMENT", {
        documentId: "11111111-1111-4111-8111-111111111111",
      }),
      resolveIntent: stubResolveIntent,
      deleteStoredDocument: async () => {
        deleted += 1;
        return true;
      },
    } as never
  );
  assert.doesNotMatch(mixedRes.text, /CONFIRM\s+[0-9a-f-]{36}/i);
  assert.equal(deleted, 0);
  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
});

// ---------------------------------------------------------------------------
// 4. Complete confirmation snapshots across documents, reminders, and watches
// ---------------------------------------------------------------------------
await test("Incomplete, malformed, wrong-typed, and changed confirmation snapshots fail closed across all 3 resource types", async () => {
  // --- Topic Watch ---
  const watch = { id: "55555555-5555-4555-8555-555555555551", name: "AI", keywords: ["llm", "agents"], enabled: true };
  const watchSnap = buildTopicWatchSnapshot(watch);
  assert.ok(watchSnap);
  assert.equal(doesTopicWatchSnapshotMatch(watch, watchSnap), true);
  assert.equal(doesTopicWatchSnapshotMatch({ ...watch, keywords: [" agents ", "llm"] }, watchSnap), true);
  for (const bad of [
    {},
    { name: "AI", keywords: ["llm", "agents"], enabled: true }, // missing id
    { id: "", name: "AI", keywords: ["llm", "agents"], enabled: true }, // empty id
    { id: 123, name: "AI", keywords: ["llm", "agents"], enabled: true }, // wrong id type
    { id: watch.id, keywords: ["llm", "agents"], enabled: true }, // missing name
    { id: watch.id, name: "AI", enabled: true }, // missing keywords
    { id: watch.id, name: "AI", keywords: [123], enabled: true }, // wrong keyword type
    { id: watch.id, name: "AI", keywords: ["llm", "agents"] }, // missing enabled
    { id: watch.id, name: "AI", keywords: ["llm", "agents"], enabled: "true" }, // wrong enabled type
    { id: "55555555-5555-4555-8555-555555555559", name: "AI", keywords: ["llm", "agents"], enabled: true }, // changed id
  ]) {
    assert.equal(doesTopicWatchSnapshotMatch(watch, bad), false, `Watch snapshot should fail: ${JSON.stringify(bad)}`);
  }

  // --- Document ---
  const docId = "11111111-1111-4111-8111-111111111111";
  const doc = { id: docId, filename: "tax.pdf", sha256: "abc123", sizeBytes: 1024 };
  const docSnap = buildDocumentSnapshot(doc);
  assert.ok(docSnap);
  assert.equal(doesDocumentSnapshotMatch(doc, docSnap), true);
  assert.equal(buildDocumentSnapshot({ ...doc, sha256: "" }), null);
  assert.equal(buildDocumentSnapshot({ ...doc, sizeBytes: -5 }), null);
  assert.equal(buildDocumentSnapshot({ ...doc, sizeBytes: 12.5 }), null);
  for (const bad of [
    {},
    { filename: "tax.pdf", sha256: "abc123", sizeBytes: 1024 }, // missing id
    { id: docId, sha256: "abc123", sizeBytes: 1024 }, // missing filename
    { id: docId, filename: "tax.pdf", sizeBytes: 1024 }, // missing sha256
    { id: docId, filename: "tax.pdf", sha256: "abc123" }, // missing sizeBytes
    { id: docId, filename: "tax.pdf", sha256: "abc123", sizeBytes: "1024" }, // wrong sizeBytes type
    { id: docId, filename: "tax.pdf", sha256: "abc123", sizeBytes: Number.NaN }, // NaN sizeBytes
    { id: docId, filename: "tax.pdf", sha256: "abc123", sizeBytes: -1 }, // negative sizeBytes
    { id: docId, filename: "tax.pdf", sha256: "different", sizeBytes: 1024 }, // changed sha256
  ]) {
    assert.equal(doesDocumentSnapshotMatch(doc, bad), false, `Doc snapshot should fail: ${JSON.stringify(bad)}`);
  }

  // --- Reminder ---
  const remId = "22222222-2222-4222-8222-222222222222";
  const due = new Date("2026-12-29T09:00:00.000Z");
  const rem = { id: remId, title: "Pay tax", status: "pending", dueAt: due };
  const remSnap = buildReminderSnapshot(rem);
  assert.ok(remSnap);
  assert.equal(doesReminderSnapshotMatch(rem, remSnap), true);
  assert.equal(buildReminderSnapshot({ ...rem, dueAt: new Date("invalid") }), null);
  for (const bad of [
    {},
    { title: "Pay tax", status: "pending", dueAt: due.toISOString() }, // missing id
    { id: remId, status: "pending", dueAt: due.toISOString() }, // missing title
    { id: remId, title: "Pay tax", dueAt: due.toISOString() }, // missing status
    { id: remId, title: "Pay tax", status: "pending" }, // missing dueAt
    { id: remId, title: "Pay tax", status: "pending", dueAt: "not-a-date" }, // malformed date
    { id: remId, title: "Pay tax", status: "pending", dueAt: due.getTime() }, // wrong dueAt type
    { id: remId, title: "Pay tax", status: "paused", dueAt: due.toISOString() }, // changed status
    { id: remId, title: "Pay rent", status: "pending", dueAt: due.toISOString() }, // changed title
  ]) {
    assert.equal(doesReminderSnapshotMatch(rem, bad), false, `Reminder snapshot should fail: ${JSON.stringify(bad)}`);
  }

  // End-to-end orchestration check: empty legacy snapshots fail closed with ZERO mutations
  clearDestructiveConfirmationsForTest();
  clearInMemoryRemindersForTest();
  const chatId = 8401;
  let docDeleted = 0;
  let watchDeleted = 0;
  const liveRem = await createReminder({ chatId, title: "Pay tax", dueAt: due });
  const deps = {
    contextStore: makeStubChat() as never,
    interpretLanguageUnderstanding: async () => null,
    resolveIntent: stubResolveIntent,
    getStoredDocumentById: async () => doc,
    deleteStoredDocument: async () => { docDeleted += 1; return true; },
    getTopicWatcherById: async () => ({ ...watch, createdAt: new Date() }),
    deleteTopicWatcherById: async () => { watchDeleted += 1; return true; },
    listReminders,
    findReminderByReference,
    cancelReminder,
    ...makeActivePlaybookDeps(chatId),
  };

  const legacyDoc = await createDestructiveConfirmation({
    chatId, action: "delete_document", targetId: docId, targetLabel: doc.filename, targetSnapshot: {},
  });
  const legacyRem = await createDestructiveConfirmation({
    chatId, action: "cancel_reminder", targetId: liveRem.id, targetLabel: liveRem.title, targetSnapshot: {},
  });
  const legacyWatch = await createDestructiveConfirmation({
    chatId, action: "remove_topic_watch", targetId: watch.id, targetLabel: watch.name, targetSnapshot: { name: watch.name, keywords: watch.keywords, enabled: watch.enabled },
  });

  await handleConversationMessage({ chatId, text: `CONFIRM ${legacyDoc.token}` }, deps as never);
  await handleConversationMessage({ chatId, text: `CONFIRM ${legacyRem.token}` }, deps as never);
  await handleConversationMessage({ chatId, text: `CONFIRM ${legacyWatch.token}` }, deps as never);

  assert.equal(docDeleted, 0, "Empty legacy document snapshot must fail closed");
  assert.equal(watchDeleted, 0, "Watch snapshot missing id must fail closed");
  assert.equal((await getReminderById(chatId, liveRem.id))?.status, "pending", "Empty legacy reminder snapshot must fail closed");
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Phase 1 follow-up suite must make zero external HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} independent Phase 1 critical follow-up tests passed (0 outbound HTTP requests)`);
