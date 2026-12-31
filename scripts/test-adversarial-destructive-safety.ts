import assert from "node:assert/strict";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-adversarial-destructive-safety");

const [
  { isAnyAiConfigured, isGeminiConfigured, isOpenRouterConfigured },
  { resolveIntentDeterministic, extractReminderPosition },
  { clearDestructiveConfirmationsForTest, createDestructiveConfirmation, peekDestructiveConfirmationByToken, consumeDestructiveConfirmation, consumeDestructiveConfirmationByToken, buildTopicWatchSnapshot, doesTopicWatchSnapshotMatch },
  { handleConversationMessage: rawHandleConversationMessage },
  { interpretationToResolvedIntent },
  { clearInMemoryRemindersForTest, createReminder, updateReminderSchedule, getReminderById },
] = await Promise.all([
  import("../src/config.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/ai/language-understanding.js"),
  import("../src/reminders/reminder-store.js"),
]);

assert.equal(isGeminiConfigured, false, "Offline safety suite must not activate Gemini");
assert.equal(isOpenRouterConfigured, false, "Offline safety suite must not activate OpenRouter");
assert.equal(isAnyAiConfigured, false, "Offline safety suite must not activate any AI provider");

const stubAskAi = async () => ({
  provider: "gemini" as const,
  modelId: "stub-model",
  text: "Understood — no action was taken.",
  fallbackCount: 0,
  attempts: [],
});

const handleConversationMessage = (
  input: Parameters<typeof rawHandleConversationMessage>[0],
  overrides: Record<string, unknown> = {}
) =>
  rawHandleConversationMessage(input, {
    aiEnabled: true,
    askAi: stubAskAi,
    ...overrides,
  } as never);

let passed = 0;
function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    passed += 1;
    console.log(`PASS ${name}`);
  });
}

await test("negated destructive and reminder instructions remain non-operational", () => {
  for (const text of [
    "Don't cancel reminder 1.",
    "Don't delete document 11111111-1111-4111-8111-111111111111.",
    "Don't remove my NASA watch.",
    "No news please.",
    "Don't remind me tomorrow at 9am.",
    "I would rather not cancel reminder 1.",
    "I prefer not to cancel reminder 1.",
    "I am not going to cancel reminder 1.",
    "Not cancel reminder 1.",
    "I prefer not to delete document 11111111-1111-4111-8111-111111111111",
    "I am not going to delete document 11111111-1111-4111-8111-111111111111",
    "Cancel 2 reminders, not reminder 1.",
  ]) {
    const result = resolveIntentDeterministic(text, { allowLlm: false });
    assert.equal(result?.intent, "GENERAL_CONVERSATION");
  }
});

await test("ambiguous destructive pronouns require clarification", () => {
  for (const text of ["Delete it.", "Cancel that.", "Remove it."]) {
    const result = resolveIntentDeterministic(text, { allowLlm: false });
    assert.equal(result?.needsClarification, true);
  }
});

await test("AI destructive interpretation cannot override original negation", () => {
  const interpretation = {
    originalText: "I prefer not to delete document 11111111-1111-4111-8111-111111111111",
    interpretedText: "Delete a document",
    normalizedText: "I prefer not to delete document 11111111-1111-4111-8111-111111111111",
    intent: "DELETE_DOCUMENT" as const,
    entities: {},
    parameters: { documentId: "11111111-1111-4111-8111-111111111111" },
    contextReferences: [],
    communicativePurpose: "request_action" as const,
    tone: "serious" as const,
    languageStyle: "standard" as const,
    ambiguities: [],
    confidence: 1,
    requiresClarification: false,
    suggestedCapability: "document_delete",
    suggestedPlaybook: "document-intelligence",
    reasoningSummary: "A model interpreted the negated sentence as deletion",
  };
  const resolved = interpretationToResolvedIntent(interpretation, "test");
  assert.equal(resolved.intent, "GENERAL_CONVERSATION");
  assert.equal(resolved.needsClarification, false);
});

await test("unknown intents and oversized AI payloads produce controlled results", () => {
  const unknown = {
    originalText: "Delete a document",
    interpretedText: "Delete a document",
    normalizedText: "Delete a document",
    intent: "NOT_A_REAL_INTENT",
    entities: {},
    parameters: {},
    contextReferences: [],
    communicativePurpose: "request_action",
    tone: "serious",
    languageStyle: "standard",
    ambiguities: [],
    confidence: 0.99,
    requiresClarification: false,
    suggestedCapability: null,
    suggestedPlaybook: null,
    reasoningSummary: "unknown",
  } as never;
  const unknownResolved = interpretationToResolvedIntent(unknown, "test");
  assert.equal(unknownResolved.intent, "GENERAL_CONVERSATION");
  assert.equal(unknownResolved.needsClarification, true);

  const oversized = {
    originalText: "Delete a document",
    interpretedText: "Delete a document",
    normalizedText: "Delete a document",
    intent: "DELETE_DOCUMENT",
    entities: {},
    parameters: { documentId: "11111111-1111-4111-8111-111111111111", extra: "x".repeat(13000) },
    contextReferences: [],
    communicativePurpose: "request_action",
    tone: "serious",
    languageStyle: "standard",
    ambiguities: [],
    confidence: 0.99,
    requiresClarification: false,
    suggestedCapability: "document_delete",
    suggestedPlaybook: "document-intelligence",
    reasoningSummary: "oversized",
  } as never;
  const oversizedResolved = interpretationToResolvedIntent(oversized, "test");
  assert.equal(oversizedResolved.intent, "GENERAL_CONVERSATION");
  assert.equal(oversizedResolved.needsClarification, true);
});

await test("valid non-destructive AI interpretation preserves normal conversation", async () => {
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const result = await handleConversationMessage({
    chatId: 4242,
    text: "Hello",
  }, {
    contextStore: chat as never,
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: "Hello",
        interpretedText: "Hello",
        normalizedText: "Hello",
        intent: "GENERAL_CONVERSATION",
        entities: {},
        parameters: {},
        contextReferences: [],
        communicativePurpose: "casual_conversation",
        tone: "casual",
        languageStyle: "standard",
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: null,
        suggestedPlaybook: "general-conversation",
        reasoningSummary: "Greeting",
      },
      modelId: "test",
      promptVersion: 1,
    }),
  } as never);
  assert.equal(result.intent.intent, "GENERAL_CONVERSATION");
});

await test("AI and deterministic destructive disagreement blocks side effects", async () => {
  clearDestructiveConfirmationsForTest();
  let deleted = 0;
  const documentIdA = "11111111-1111-4111-8111-111111111111";
  const documentIdB = "22222222-2222-4222-8222-222222222222";
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const makeInterpretation = (
    documentId: string,
    intent: "DELETE_DOCUMENT" | "CANCEL_REMINDER" | "GENERAL_CONVERSATION" = "DELETE_DOCUMENT",
    confidence = 0.99
  ) => ({
    originalText: `Delete document ${documentIdA}`,
    interpretedText: "Delete a document",
    normalizedText: `Delete document ${documentIdA}`,
    intent,
    entities: {},
    parameters: intent === "DELETE_DOCUMENT"
      ? { documentId }
      : intent === "CANCEL_REMINDER"
        ? { reminderPosition: 1 }
        : {},
    contextReferences: [],
    communicativePurpose: "request_action" as const,
    tone: "serious" as const,
    languageStyle: "standard" as const,
    ambiguities: [],
    confidence,
    requiresClarification: false,
    suggestedCapability:
      intent === "DELETE_DOCUMENT"
        ? "document_delete"
        : intent === "CANCEL_REMINDER"
          ? "reminder_store"
          : null,
    suggestedPlaybook:
      intent === "DELETE_DOCUMENT"
        ? "document-intelligence"
        : intent === "CANCEL_REMINDER"
          ? "reminder-management"
          : "general-conversation",
    reasoningSummary: "Controlled test interpretation",
  });
  const common = {
    contextStore: chat as never,
    interpretLanguageUnderstanding: async () => ({
      interpretation: makeInterpretation(documentIdB),
      modelId: "test",
      promptVersion: 1,
    }),
    getStoredDocumentById: async (id: string) => ({ id, filename: "Report.pdf", sha256: "sha-report", sizeBytes: 1024 }),
    deleteStoredDocument: async () => { deleted += 1; return true; },
  };

  const result = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentIdA}`,
  }, common as never);
  assert.equal(deleted, 0);
  assert.doesNotMatch(result.text, /^This will delete/i);
  assert.ok(result.qualityChecks.length > 0);

  const actionConflict = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentIdA}`,
  }, {
    ...common,
    interpretLanguageUnderstanding: async () => ({
      interpretation: makeInterpretation(documentIdA, "CANCEL_REMINDER"),
      modelId: "test",
      promptVersion: 1,
    }),
  } as never);
  assert.equal(deleted, 0);
  assert.doesNotMatch(actionConflict.text, /^This will delete/i);

  const nondestructiveConflict = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentIdA}`,
  }, {
    ...common,
    interpretLanguageUnderstanding: async () => ({
      interpretation: makeInterpretation(documentIdA, "GENERAL_CONVERSATION"),
      modelId: "test",
      promptVersion: 1,
    }),
  } as never);
  assert.equal(deleted, 0);
  assert.doesNotMatch(nondestructiveConflict.text, /^This will delete/i);

  const matchingPositive = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentIdA}`,
  }, {
    ...common,
    interpretLanguageUnderstanding: async () => ({
      interpretation: makeInterpretation(documentIdA),
      modelId: "test",
      promptVersion: 1,
    }),
  } as never);
  assert.equal(deleted, 0);
  assert.match(matchingPositive.text, /^This will delete/i);
});

await test("low-confidence, malformed, and oversized AI destructive parameters do not create confirmations", async () => {
  clearDestructiveConfirmationsForTest();
  let deleted = 0;
  const documentId = "11111111-1111-4111-8111-111111111111";
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const makeInterpretation = (parameters: Record<string, unknown>, confidence = 0.99) => ({
    originalText: `Delete document ${documentId}`,
    interpretedText: "Delete a document",
    normalizedText: `Delete document ${documentId}`,
    intent: "DELETE_DOCUMENT" as const,
    entities: {},
    parameters,
    contextReferences: [{ kind: "document" as const, position: null, refersToPrevious: false }],
    communicativePurpose: "request_action" as const,
    tone: "serious" as const,
    languageStyle: "standard" as const,
    ambiguities: ["Which document?"],
    confidence,
    requiresClarification: false,
    suggestedCapability: "document_delete",
    suggestedPlaybook: "document-intelligence",
    reasoningSummary: "Controlled malformed test",
  });
  const common = {
    contextStore: chat as never,
    getStoredDocumentById: async (id: string) => ({ id, filename: "Report.pdf", sha256: "sha-report", sizeBytes: 1024 }),
    deleteStoredDocument: async () => { deleted += 1; return true; },
  };

  for (const parameters of [
    { documentId },
    { documentId: "report.pdf" },
    { documentId: 123 },
    { documentId: " ".repeat(130) },
    { documentId, oversized: "x".repeat(13000) },
  ]) {
    const interpretation = makeInterpretation(
      parameters,
      Object.keys(parameters).length === 1 && "documentId" in parameters && parameters.documentId === documentId
        ? 0.74
        : 0.99
    );
    const result = await handleConversationMessage({
      chatId: 4242,
      text: `Delete document ${documentId}`,
    }, {
      ...common,
      interpretLanguageUnderstanding: async () => ({
        interpretation,
        modelId: "test",
        promptVersion: 1,
      }),
    } as never);
    assert.equal(deleted, 0);
    assert.doesNotMatch(result.text, /^This will delete/i);
  }
});

await test("reminder title digits are not mistaken for list positions", () => {
  assert.equal(extractReminderPosition("Cancel the reminder to call 2 clients"), null);
  assert.equal(extractReminderPosition("Cancel reminder 1"), 1);
  assert.equal(extractReminderPosition("Cancel the reminder number 3"), 3);
});

await test("reminder target changes after confirmation cannot be cancelled", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 4242;
  const reminder = await createReminder({
    chatId,
    title: "Call 2 clients",
    dueAt: new Date("2026-12-28T13:00:00Z"),
  });
  const request = await handleConversationMessage({
    chatId,
    text: "Cancel the reminder to call 2 clients",
    now: new Date("2026-12-28T12:00:00Z"),
  }, {
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: "Cancel the reminder to call 2 clients",
        interpretedText: "Cancel a reminder",
        normalizedText: "Cancel the reminder to call 2 clients",
        intent: "CANCEL_REMINDER" as const,
        entities: {},
        parameters: { reminderQuery: "call 2 clients" },
        contextReferences: [{ kind: "reminder" as const, position: null, refersToPrevious: false }],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "cancelReminder",
        suggestedPlaybook: "reminder-management",
        reasoningSummary: "Controlled matching cancellation",
      },
      modelId: "test",
      promptVersion: 1,
    }),
  });
  const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
  assert.ok(token);

  await updateReminderSchedule(chatId, reminder.id, {
    title: "Call 3 clients",
    dueAt: new Date("2026-12-28T14:00:00Z"),
  });
  await handleConversationMessage({
    chatId,
    text: `CONFIRM ${token}`,
    now: new Date("2026-12-28T12:01:00Z"),
  }, {
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: `CONFIRM ${token}`,
        interpretedText: "Confirm cancellation",
        normalizedText: `CONFIRM ${token}`,
        intent: "CANCEL_REMINDER" as const,
        entities: {},
        parameters: { reminderId: reminder.id },
        contextReferences: [{ kind: "reminder" as const, position: null, refersToPrevious: false }],
        communicativePurpose: "clarify" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "cancelReminder",
        suggestedPlaybook: "reminder-management",
        reasoningSummary: "Controlled confirmation",
      },
      modelId: "test",
      promptVersion: 1,
    }),
  });
  const unchanged = await getReminderById(chatId, reminder.id);
  assert.equal(unchanged?.status, "pending");
});

await test("confirmation is owner, action, target, expiry, and single-use bound", async () => {
  clearDestructiveConfirmationsForTest();
  const now = new Date("2026-12-28T12:00:00Z");
  const confirmation = await createDestructiveConfirmation({
    chatId: 4242,
    action: "cancel_reminder",
    targetId: "reminder-1",
    targetLabel: "Call 2 clients",
    now,
  });

  assert.equal((await consumeDestructiveConfirmation({
    chatId: 9191,
    token: confirmation.token,
    action: "cancel_reminder",
    targetId: "reminder-1",
    now,
  })).status, "missing");

  assert.equal((await consumeDestructiveConfirmation({
    chatId: 4242,
    token: confirmation.token,
    action: "delete_document",
    targetId: "reminder-1",
    now,
  })).status, "wrong_action");

  assert.equal((await consumeDestructiveConfirmation({
    chatId: 4242,
    token: confirmation.token,
    action: "cancel_reminder",
    targetId: "reminder-2",
    now,
  })).status, "wrong_target");

  assert.equal((await consumeDestructiveConfirmation({
    chatId: 4242,
    token: confirmation.token,
    action: "cancel_reminder",
    targetId: "reminder-1",
    now,
  })).status, "confirmed");

  assert.equal((await consumeDestructiveConfirmation({
    chatId: 4242,
    token: confirmation.token,
    action: "cancel_reminder",
    targetId: "reminder-1",
    now,
  })).status, "missing");

  const expired = await createDestructiveConfirmation({
    chatId: 4242,
    action: "delete_document",
    targetId: "document-1",
    targetLabel: "Old CV",
    now,
    ttlMs: 1000,
  });
  assert.equal((await consumeDestructiveConfirmationByToken({
    chatId: 4242,
    token: expired.token,
    now: new Date("2026-12-28T12:00:02Z"),
  })).status, "expired");
});

await test("confirmation is peeked before execution and atomically claimed once", async () => {
  clearDestructiveConfirmationsForTest();
  const now = new Date("2026-12-28T12:00:00Z");
  const confirmation = await createDestructiveConfirmation({
    chatId: 4242,
    action: "delete_document",
    targetId: "document-1",
    targetLabel: "Report.pdf",
    now,
  });

  const peek = await peekDestructiveConfirmationByToken({
    chatId: 4242,
    token: confirmation.token,
    now,
  });
  assert.equal(peek.status, "confirmed");

  const claims = await Promise.all([
    consumeDestructiveConfirmation({
      chatId: 4242,
      token: confirmation.token,
      action: "delete_document",
      targetId: "document-1",
      now,
    }),
    consumeDestructiveConfirmation({
      chatId: 4242,
      token: confirmation.token,
      action: "delete_document",
      targetId: "document-1",
      now,
    }),
  ]);
  assert.equal(claims.filter((claim) => claim.status === "confirmed").length, 1);
  assert.equal(claims.filter((claim) => claim.status === "missing").length, 1);
});

await test("document deletion requires confirmation and performs no side effect before confirmation", async () => {
  clearDestructiveConfirmationsForTest();
  let deleted = 0;
  const documentId = "11111111-1111-4111-8111-111111111111";
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const common = {
    contextStore: chat as never,
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: `Delete document ${documentId}`,
        interpretedText: "Delete document",
        normalizedText: `Delete document ${documentId}`,
        intent: "DELETE_DOCUMENT" as const,
        entities: {},
        parameters: { documentId },
        contextReferences: [{ kind: "document" as const, position: null, refersToPrevious: false }],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "document_delete",
        suggestedPlaybook: "document-intelligence",
        reasoningSummary: "Controlled matching deletion",
      },
      modelId: "test",
      promptVersion: 1,
    }),
    getStoredDocumentById: async (id: string) => id === documentId ? { id, filename: "CV.pdf", sha256: "sha-cv", sizeBytes: 2048 } : null,
    deleteStoredDocument: async () => { deleted += 1; return true; },
    loadPlaybook: async () => ({
      registry: {},
      frontmatter: { id: "document-intelligence", name: "Document", version: "1.0.0", status: "active", description: "Document operations", intents: ["DELETE_DOCUMENT"] },
      body: "test",
      filePath: "test",
      validatedAssets: [],
    }),
    startPlaybookExecution: async () => ({
      id: "test-execution",
      chatId: 4242,
      durablyRecorded: true,
      playbookId: "document-intelligence",
      playbookVersion: "1.0.0",
      intent: "DELETE_DOCUMENT",
      inputSummary: {},
      capabilitiesInvoked: [],
      status: "running",
      qualityChecks: [],
      deliveryStatus: "pending",
      error: null,
      startedAt: new Date(),
      finishedAt: null,
    }),
    finishPlaybookExecution: async (record: unknown) => record,
  };

  const request = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentId}`,
    now: new Date("2026-12-28T12:00:00Z"),
  }, common as never);
  assert.equal(deleted, 0);
  const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
  assert.ok(token);

  const confirmed = await handleConversationMessage({
    chatId: 4242,
    text: `CONFIRM ${token}`,
    now: new Date("2026-12-28T12:01:00Z"),
  }, common as never);
  assert.equal(deleted, 1);
  assert.match(confirmed.text, /deleted/i);

  deleted = 0;
  await handleConversationMessage({
    chatId: 4242,
    text: `CONFIRM ${token}`,
    now: new Date("2026-12-28T12:01:30Z"),
  }, common as never);
  assert.equal(deleted, 0);
});

await test("stale or changed documents cannot be deleted", async () => {
  clearDestructiveConfirmationsForTest();
  let deleted = 0;
  const documentId = "44444444-4444-4444-8444-444444444444";
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  let current = {
    id: documentId,
    filename: "Report.pdf",
    sha256: "sha-original",
    sizeBytes: 100,
  };
  const deps = {
    contextStore: chat as never,
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: `Delete document ${documentId}`,
        interpretedText: "Delete document",
        normalizedText: `Delete document ${documentId}`,
        intent: "DELETE_DOCUMENT" as const,
        entities: {},
        parameters: { documentId },
        contextReferences: [{ kind: "document" as const, position: null, refersToPrevious: false }],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "document_delete",
        suggestedPlaybook: "document-intelligence",
        reasoningSummary: "Controlled stale document test",
      },
      modelId: "test",
      promptVersion: 1,
    }),
    getStoredDocumentById: async () => current,
    deleteStoredDocument: async () => { deleted += 1; return true; },
    loadPlaybook: async () => ({
      frontmatter: { id: "document-intelligence", status: "active", version: "1.0.0", intents: ["SEARCH_DOCUMENTS", "DELETE_DOCUMENT"] },
      validatedAssets: [],
    }),
    startPlaybookExecution: async () => ({
      id: "stale-test",
      chatId: 4242,
      durablyRecorded: true,
      playbookId: "document-intelligence",
      playbookVersion: "1.0.0",
      intent: "DELETE_DOCUMENT",
      inputSummary: {},
      capabilitiesInvoked: [],
      status: "running",
      qualityChecks: [],
      deliveryStatus: "pending",
      error: null,
      startedAt: new Date(),
      finishedAt: null,
    }),
    finishPlaybookExecution: async (record: unknown) => record,
  };

  const request = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentId}`,
  }, deps as never);
  const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
  assert.ok(token);

  current = { ...current, filename: "Replacement.pdf", sha256: "sha-replaced", sizeBytes: 200 };
  await handleConversationMessage({
    chatId: 4242,
    text: `CONFIRM ${token}`,
  }, deps as never);
  assert.equal(deleted, 0);

  clearDestructiveConfirmationsForTest();
  current = { id: documentId, filename: "Deleted.pdf", sha256: "sha-deleted", sizeBytes: 50 };
  const missingRequest = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentId}`,
  }, deps as never);
  const missingToken = /CONFIRM ([0-9a-f-]{36})/i.exec(missingRequest.text)?.[1];
  assert.ok(missingToken);
  current = null as never;
  await handleConversationMessage({
    chatId: 4242,
    text: `CONFIRM ${missingToken}`,
  }, deps as never);
  assert.equal(deleted, 0);
});

await test("duplicate, missing, and changed topic watches cannot be removed", async () => {
  clearDestructiveConfirmationsForTest();
  let removed = 0;
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  let watches = [
    { id: "55555555-5555-4555-8555-555555555551", name: "NASA", keywords: ["NASA"], enabled: true, createdAt: new Date() },
  ];
  const deps = {
    contextStore: chat as never,
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: "Remove topic watch NASA",
        interpretedText: "Remove topic watch NASA",
        normalizedText: "Remove topic watch NASA",
        intent: "REMOVE_TOPIC_WATCH" as const,
        entities: {},
        parameters: { watchName: "NASA" },
        contextReferences: [],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "deleteTopicWatcher",
        suggestedPlaybook: "topic-monitoring",
        reasoningSummary: "Controlled watch removal",
      },
      modelId: "test",
      promptVersion: 1,
    }),
    listTopicWatchers: async () => watches,
    getTopicWatcherById: async (id: string) => watches.find((watch) => watch.id === id) ?? null,
    deleteTopicWatcherById: async (id: string) => {
      const before = watches.length;
      watches = watches.filter((watch) => watch.id !== id);
      if (watches.length !== before) removed += 1;
      return watches.length !== before;
    },
    loadPlaybook: async () => ({
      frontmatter: { id: "topic-monitoring", status: "active", version: "1.0.0", intents: ["LIST_TOPIC_WATCHES", "CREATE_TOPIC_WATCH", "REMOVE_TOPIC_WATCH"] },
      validatedAssets: [],
    }),
    startPlaybookExecution: async () => ({
      id: "watch-test",
      chatId: 4242,
      durablyRecorded: true,
      playbookId: "topic-monitoring",
      playbookVersion: "1.0.0",
      intent: "REMOVE_TOPIC_WATCH",
      inputSummary: {},
      capabilitiesInvoked: [],
      status: "running",
      qualityChecks: [],
      deliveryStatus: "pending",
      error: null,
      startedAt: new Date(),
      finishedAt: null,
    }),
    finishPlaybookExecution: async (record: unknown) => record,
  };

  watches = [
    { id: "55555555-5555-4555-8555-555555555551", name: "NASA", keywords: ["NASA"], enabled: true, createdAt: new Date() },
    { id: "55555555-5555-4555-8555-555555555552", name: "NASA", keywords: ["NASA"], enabled: true, createdAt: new Date() },
  ];
  const duplicate = await handleConversationMessage({
    chatId: 4242,
    text: "Remove topic watch NASA",
  }, deps as never);
  assert.doesNotMatch(duplicate.text, /^This will remove/i);
  assert.equal(removed, 0);

  watches = [{ id: "55555555-5555-4555-8555-555555555551", name: "NASA", keywords: ["NASA"], enabled: true, createdAt: new Date() }];
  const request = await handleConversationMessage({
    chatId: 4242,
    text: "Remove topic watch NASA",
  }, deps as never);
  const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
  assert.ok(token);

  watches = [{ id: "55555555-5555-4555-8555-555555555551", name: "NASA Archive", keywords: ["NASA"], enabled: true, createdAt: new Date() }];
  await handleConversationMessage({
    chatId: 4242,
    text: `CONFIRM ${token}`,
  }, deps as never);
  assert.equal(removed, 0);

  clearDestructiveConfirmationsForTest();
  watches = [{ id: "55555555-5555-4555-8555-555555555551", name: "NASA", keywords: ["NASA"], enabled: true, createdAt: new Date() }];
  const missingRequest = await handleConversationMessage({
    chatId: 4242,
    text: "Remove topic watch NASA",
  }, deps as never);
  const missingToken = /CONFIRM ([0-9a-f-]{36})/i.exec(missingRequest.text)?.[1];
  assert.ok(missingToken);
  watches = [];
  await handleConversationMessage({
    chatId: 4242,
    text: `CONFIRM ${missingToken}`,
  }, deps as never);
  assert.equal(removed, 0);
});

await test("playbook loading failure blocks a confirmed destructive action", async () => {
  clearDestructiveConfirmationsForTest();
  let deleted = 0;
  const documentId = "22222222-2222-4222-8222-222222222222";
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const common = {
    contextStore: chat as never,
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: `Delete document ${documentId}`,
        interpretedText: "Delete document",
        normalizedText: `Delete document ${documentId}`,
        intent: "DELETE_DOCUMENT" as const,
        entities: {},
        parameters: { documentId },
        contextReferences: [{ kind: "document" as const, position: null, refersToPrevious: false }],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "document_delete",
        suggestedPlaybook: "document-intelligence",
        reasoningSummary: "Controlled matching deletion",
      },
      modelId: "test",
      promptVersion: 1,
    }),
    getStoredDocumentById: async () => ({ id: documentId, filename: "Stale.pdf", sha256: "sha-stale", sizeBytes: 512 }),
    deleteStoredDocument: async () => { deleted += 1; return true; },
  };
  const first = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentId}`,
  }, {
    ...common,
    loadPlaybook: async () => { throw new Error("simulated loader failure"); },
  } as never);
  assert.equal(deleted, 0);
  assert.match(first.text, /failed to load|safely/i);
});

await test("execution-record persistence failure blocks a confirmed destructive action", async () => {
  clearDestructiveConfirmationsForTest();
  let deleted = 0;
  const documentId = "33333333-3333-4333-8333-333333333333";
  const chat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const deps = {
    contextStore: chat as never,
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: `Delete document ${documentId}`,
        interpretedText: "Delete document",
        normalizedText: `Delete document ${documentId}`,
        intent: "DELETE_DOCUMENT" as const,
        entities: {},
        parameters: { documentId },
        contextReferences: [{ kind: "document" as const, position: null, refersToPrevious: false }],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "document_delete",
        suggestedPlaybook: "document-intelligence",
        reasoningSummary: "Controlled matching deletion",
      },
      modelId: "test",
      promptVersion: 1,
    }),
    getStoredDocumentById: async () => ({ id: documentId, filename: "Lease.pdf", sha256: "sha-lease", sizeBytes: 4096 }),
    deleteStoredDocument: async () => { deleted += 1; return true; },
    loadPlaybook: async () => ({
      registry: {},
      frontmatter: { id: "document-intelligence", name: "Document", version: "1.0.0", status: "active", description: "Document operations", intents: ["DELETE_DOCUMENT"] },
      body: "test",
      filePath: "test",
      validatedAssets: [],
    }),
  };
  const request = await handleConversationMessage({
    chatId: 4242,
    text: `Delete document ${documentId}`,
  }, {
    ...deps,
    startPlaybookExecution: async () => ({
      id: "nondurable",
      chatId: 4242,
      durablyRecorded: false,
      playbookId: "document-intelligence",
      playbookVersion: "1.0.0",
      intent: "DELETE_DOCUMENT",
      inputSummary: {},
      capabilitiesInvoked: [],
      status: "running",
      qualityChecks: [],
      deliveryStatus: "pending",
      error: null,
      startedAt: new Date(),
      finishedAt: null,
    }),
    finishPlaybookExecution: async (record: unknown) => record,
  } as never);
  const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
  assert.ok(token);

  await handleConversationMessage({
    chatId: 4242,
    text: `CONFIRM ${token}`,
  }, {
    ...deps,
    startPlaybookExecution: async () => ({
      id: "nondurable",
      chatId: 4242,
      durablyRecorded: false,
      playbookId: "document-intelligence",
      playbookVersion: "1.0.0",
      intent: "DELETE_DOCUMENT",
      inputSummary: {},
      capabilitiesInvoked: [],
      status: "running",
      qualityChecks: [],
      deliveryStatus: "pending",
      error: null,
      startedAt: new Date(),
      finishedAt: null,
    }),
    finishPlaybookExecution: async (record: unknown) => record,
  } as never);
  assert.equal(deleted, 0);
});

await test("Defect A: contractions, gerunds, rejection verbs, and mixed scope block destructive execution", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 5151;
  const r1 = await createReminder({
    chatId,
    title: "Pay rent",
    dueAt: new Date("2026-12-28T13:00:00Z"),
  });
  const r2 = await createReminder({
    chatId,
    title: "Call dentist",
    dueAt: new Date("2026-12-28T14:00:00Z"),
  });
  const stubChat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const aggressiveAiStub = (text: string, intent: "CANCEL_REMINDER" | "DELETE_DOCUMENT" | "REMOVE_TOPIC_WATCH", parameters: Record<string, unknown>) =>
    async () => ({
      interpretation: {
        originalText: text,
        interpretedText: text,
        normalizedText: text,
        intent,
        entities: {},
        parameters,
        contextReferences: [],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "cancelReminder",
        suggestedPlaybook: "reminder-management",
        reasoningSummary: "Adversarial AI stub attempting destructive override",
      },
      modelId: "test-stub",
      promptVersion: 1,
    });

  for (const text of [
    "I'm not going to cancel reminder 1.",
    "I won't delete document 11111111-1111-4111-8111-111111111111.",
    "Avoid deleting my tax document.",
    "Refrain from removing my AI topic watch.",
    "Hold off on cancelling reminder 1.",
    "Skip deleting document 11111111-1111-4111-8111-111111111111.",
  ]) {
    const det = resolveIntentDeterministic(text, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected non-operational for: ${text}`);
    const out = await handleConversationMessage(
      { chatId, text, now: new Date("2026-12-28T12:00:00Z") },
      {
        contextStore: stubChat as never,
        interpretLanguageUnderstanding: aggressiveAiStub(text, "CANCEL_REMINDER", { reminderPosition: 1 }),
      } as never
    );
    assert.doesNotMatch(out.text, /CONFIRM [0-9a-f-]{36}/i, `Unexpected confirmation token for: ${text}`);
  }

  for (const ambiguous of [
    "Cancel reminder 1, not reminder 1.",
    "Delete all reminders except reminder 1.",
    "Don't cancel reminder 2, cancel reminder 1.",
  ]) {
    const det = resolveIntentDeterministic(ambiguous, { allowLlm: false });
    assert.equal(det?.needsClarification, true, `Expected clarification for: ${ambiguous}`);
    const out = await handleConversationMessage(
      { chatId, text: ambiguous, now: new Date("2026-12-28T12:00:00Z") },
      {
        contextStore: stubChat as never,
        interpretLanguageUnderstanding: aggressiveAiStub(ambiguous, "CANCEL_REMINDER", { reminderPosition: 1 }),
      } as never
    );
    assert.doesNotMatch(out.text, /CONFIRM [0-9a-f-]{36}/i, `Unexpected confirmation token for: ${ambiguous}`);
  }

  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
  assert.equal((await getReminderById(chatId, r2.id))?.status, "pending");
});

await test("Defect A: unambiguous single scoped exclusions target only the requested reminder and keep the excluded one untouched", async () => {
  const stubChat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const makeAi = (text: string, reminderPosition: number) => async () => ({
    interpretation: {
      originalText: text,
      interpretedText: text,
      normalizedText: text,
      intent: "CANCEL_REMINDER" as const,
      entities: {},
      parameters: { reminderPosition },
      contextReferences: [{ kind: "reminder" as const, position: reminderPosition, refersToPrevious: false }],
      communicativePurpose: "request_action" as const,
      tone: "serious" as const,
      languageStyle: "standard" as const,
      ambiguities: [],
      confidence: 0.99,
      requiresClarification: false,
      suggestedCapability: "cancelReminder",
      suggestedPlaybook: "reminder-management",
      reasoningSummary: "Scoped exclusion test",
    },
    modelId: "test-stub",
    promptVersion: 1,
  });

  const cases = [
    { text: "Cancel reminder 2 but keep reminder 1.", targetIdx: 2, keepIdx: 1 },
    { text: "Cancel reminder 1 instead of reminder 2.", targetIdx: 1, keepIdx: 2 },
    { text: "Cancel reminder 2, not reminder 1.", targetIdx: 2, keepIdx: 1 },
  ];

  for (const item of cases) {
    clearInMemoryRemindersForTest();
    clearDestructiveConfirmationsForTest();
    const chatId = 5252;
    const r1 = await createReminder({ chatId, title: "First", dueAt: new Date("2026-12-28T13:00:00Z") });
    const r2 = await createReminder({ chatId, title: "Second", dueAt: new Date("2026-12-28T14:00:00Z") });
    const expectedTarget = item.targetIdx === 1 ? r1 : r2;
    const expectedKeep = item.keepIdx === 1 ? r1 : r2;

    // First verify AI disagreement targeting the excluded reminder fails closed.
    const disagreement = await handleConversationMessage(
      { chatId, text: item.text, now: new Date("2026-12-28T12:00:00Z") },
      { contextStore: stubChat as never, interpretLanguageUnderstanding: makeAi(item.text, item.keepIdx) } as never
    );
    assert.doesNotMatch(disagreement.text, /CONFIRM [0-9a-f-]{36}/i, `Disagreement should block token for: ${item.text}`);

    const req = await handleConversationMessage(
      { chatId, text: item.text, now: new Date("2026-12-28T12:00:00Z") },
      { contextStore: stubChat as never, interpretLanguageUnderstanding: makeAi(item.text, item.targetIdx) } as never
    );
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(req.text)?.[1];
    assert.ok(token, `Expected token for: ${item.text}`);
    assert.match(req.text, new RegExp(`Reminder #${item.keepIdx} will be kept untouched`, "i"));
    assert.equal((await getReminderById(chatId, expectedTarget.id))?.status, "pending");
    assert.equal((await getReminderById(chatId, expectedKeep.id))?.status, "pending");

    await handleConversationMessage(
      { chatId, text: `CONFIRM ${token}`, now: new Date("2026-12-28T12:01:00Z") },
      { contextStore: stubChat as never, interpretLanguageUnderstanding: makeAi(`CONFIRM ${token}`, item.targetIdx) } as never
    );
    assert.equal((await getReminderById(chatId, expectedTarget.id))?.status, "cancelled");
    assert.equal((await getReminderById(chatId, expectedKeep.id))?.status, "pending");
  }
});

await test("Defect B: explanatory operational questions never issue tokens or mutate, while positive instructions still work", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 5353;
  let deletedDocs = 0;
  let removedWatches = 0;
  const r1 = await createReminder({ chatId, title: "Alpha", dueAt: new Date("2026-12-28T13:00:00Z") });
  const r2 = await createReminder({ chatId, title: "Beta", dueAt: new Date("2026-12-28T14:00:00Z") });
  let watches = [{ id: "55555555-5555-4555-8555-555555555553", name: "AI", keywords: ["llm", "agents"], enabled: true, createdAt: new Date() }];
  const stubChat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const baseDeps = {
    contextStore: stubChat as never,
    getStoredDocumentById: async () => null,
    deleteStoredDocument: async () => { deletedDocs += 1; return true; },
    listTopicWatchers: async () => watches,
    getTopicWatcherById: async (id: string) => watches.find((w) => w.id === id) ?? null,
    deleteTopicWatcherById: async (id: string) => {
      const before = watches.length;
      watches = watches.filter((w) => w.id !== id);
      if (watches.length < before) removedWatches += 1;
      return watches.length < before;
    },
    loadPlaybook: async (id: string) => ({
      frontmatter: {
        id,
        status: "active",
        version: "1.0.0",
        intents: ["DELETE_DOCUMENT", "SEARCH_DOCUMENTS", "REMOVE_TOPIC_WATCH", "LIST_TOPIC_WATCHES", "CREATE_TOPIC_WATCH", "CANCEL_REMINDER", "CREATE_REMINDER", "LIST_REMINDERS", "UPDATE_REMINDER", "COMPLETE_REMINDER"],
      },
      validatedAssets: [],
    }),
    startPlaybookExecution: async (input: Record<string, unknown>) => ({
      id: "exec-b",
      chatId,
      durablyRecorded: true,
      ...input,
      startedAt: new Date(),
      finishedAt: null,
    }),
    finishPlaybookExecution: async (record: unknown) => record,
  };

  for (const question of [
    "How do I delete a document?",
    "How can I cancel a reminder?",
    "What happens when I delete a document?",
    "Can you explain how removing a topic watch works?",
    "I want to understand how reminder cancellation works.",
  ]) {
    const out = await handleConversationMessage(
      { chatId, text: question, now: new Date("2026-12-28T12:00:00Z") },
      {
        ...baseDeps,
        interpretLanguageUnderstanding: async () => ({
          interpretation: {
            originalText: question,
            interpretedText: "Delete document",
            normalizedText: question,
            intent: "DELETE_DOCUMENT" as const,
            entities: {},
            parameters: { documentId: "11111111-1111-4111-8111-111111111111" },
            contextReferences: [],
            communicativePurpose: "request_action" as const,
            tone: "serious" as const,
            languageStyle: "standard" as const,
            ambiguities: [],
            confidence: 0.99,
            requiresClarification: false,
            suggestedCapability: "document_delete",
            suggestedPlaybook: "document-intelligence",
            reasoningSummary: "Adversarial destructive interpretation of explanatory question",
          },
          modelId: "test-stub",
          promptVersion: 1,
        }),
      } as never
    );
    assert.equal(out.playbookStatus, "explanatory", `Expected explanatory for: ${question}`);
    assert.ok(
      out.qualityChecks.some(
        (check) => check.id === "explanatory_question_safe" && check.outcome === "passed"
      )
    );
    assert.doesNotMatch(out.text, /CONFIRM [0-9a-f-]{36}/i);
  }
  assert.equal(deletedDocs, 0);
  assert.equal(removedWatches, 0);
  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
  assert.equal((await getReminderById(chatId, r2.id))?.status, "pending");

  // Positive: delete document by filename asks for UUID and never deletes.
  const docByName = await handleConversationMessage(
    { chatId, text: "Delete my document named Tax Report." },
    {
      ...baseDeps,
      interpretLanguageUnderstanding: async () => ({
        interpretation: {
          originalText: "Delete my document named Tax Report.",
          interpretedText: "Delete document",
          normalizedText: "Delete my document named Tax Report.",
          intent: "DELETE_DOCUMENT" as const,
          entities: {},
          parameters: {},
          contextReferences: [],
          communicativePurpose: "request_action" as const,
          tone: "serious" as const,
          languageStyle: "standard" as const,
          ambiguities: [],
          confidence: 0.99,
          requiresClarification: false,
          suggestedCapability: "document_delete",
          suggestedPlaybook: "document-intelligence",
          reasoningSummary: "Positive doc delete by name",
        },
        modelId: "test-stub",
        promptVersion: 1,
      }),
    } as never
  );
  assert.doesNotMatch(docByName.text, /CONFIRM [0-9a-f-]{36}/i);
  assert.equal(deletedDocs, 0);

  // Positive: cancel reminder 2 issues token for reminder 2.
  const cancelR2 = await handleConversationMessage(
    { chatId, text: "Cancel reminder 2.", now: new Date("2026-12-28T12:00:00Z") },
    {
      ...baseDeps,
      interpretLanguageUnderstanding: async () => ({
        interpretation: {
          originalText: "Cancel reminder 2.",
          interpretedText: "Cancel reminder 2",
          normalizedText: "Cancel reminder 2.",
          intent: "CANCEL_REMINDER" as const,
          entities: {},
          parameters: { reminderPosition: 2 },
          contextReferences: [{ kind: "reminder" as const, position: 2, refersToPrevious: false }],
          communicativePurpose: "request_action" as const,
          tone: "serious" as const,
          languageStyle: "standard" as const,
          ambiguities: [],
          confidence: 0.99,
          requiresClarification: false,
          suggestedCapability: "cancelReminder",
          suggestedPlaybook: "reminder-management",
          reasoningSummary: "Positive cancel reminder 2",
        },
        modelId: "test-stub",
        promptVersion: 1,
      }),
    } as never
  );
  assert.match(cancelR2.text, /CONFIRM [0-9a-f-]{36}/i);
  assert.match(cancelR2.text, /Beta/);

  // Positive: "Remove my AI topic watch." resolves watchName "AI" and issues token.
  const removeAiDet = resolveIntentDeterministic("Remove my AI topic watch.", { allowLlm: false });
  assert.equal(removeAiDet?.intent, "REMOVE_TOPIC_WATCH");
  assert.equal(removeAiDet?.watchName, "AI");
  const removeAi = await handleConversationMessage(
    { chatId, text: "Remove my AI topic watch." },
    {
      ...baseDeps,
      interpretLanguageUnderstanding: async () => ({
        interpretation: {
          originalText: "Remove my AI topic watch.",
          interpretedText: "Remove topic watch AI",
          normalizedText: "Remove my AI topic watch.",
          intent: "REMOVE_TOPIC_WATCH" as const,
          entities: {},
          parameters: { watchName: "AI" },
          contextReferences: [],
          communicativePurpose: "request_action" as const,
          tone: "serious" as const,
          languageStyle: "standard" as const,
          ambiguities: [],
          confidence: 0.99,
          requiresClarification: false,
          suggestedCapability: "deleteTopicWatcher",
          suggestedPlaybook: "topic-monitoring",
          reasoningSummary: "Positive remove AI watch",
        },
        modelId: "test-stub",
        promptVersion: 1,
      }),
    } as never
  );
  assert.match(removeAi.text, /CONFIRM [0-9a-f-]{36}/i);
  assert.equal(removedWatches, 0);
});

await test("Defect C: topic watch snapshot rejects name, keyword, enabled, missing, and incomplete changes while allowing unchanged reordered keywords", async () => {
  const baseWatch = { id: "55555555-5555-4555-8555-555555555554", name: "AI", keywords: ["llm", "agents"], enabled: true };
  const snapshot = buildTopicWatchSnapshot(baseWatch);
  assert.ok(snapshot);
  assert.equal(doesTopicWatchSnapshotMatch({ ...baseWatch, keywords: ["agents", " llm "] }, snapshot), true);
  assert.equal(doesTopicWatchSnapshotMatch({ ...baseWatch, name: "AI Archive" }, snapshot), false);
  assert.equal(doesTopicWatchSnapshotMatch({ ...baseWatch, keywords: ["llm", "robotics"] }, snapshot), false);
  assert.equal(doesTopicWatchSnapshotMatch({ ...baseWatch, keywords: ["llm"] }, snapshot), false);
  assert.equal(doesTopicWatchSnapshotMatch({ ...baseWatch, enabled: false }, snapshot), false);
  assert.equal(doesTopicWatchSnapshotMatch(baseWatch, { id: "55555555-5555-4555-8555-555555555554", name: "AI" }), false);

  clearDestructiveConfirmationsForTest();
  let removed = 0;
  let current: { id: string; name: string; keywords: string[]; enabled: boolean; createdAt: Date } | null = {
    ...baseWatch,
    createdAt: new Date(),
  };
  const chatId = 5454;
  const stubChat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const deps = {
    contextStore: stubChat as never,
    listTopicWatchers: async () => (current ? [current] : []),
    getTopicWatcherById: async (id: string) => (current && current.id === id ? current : null),
    deleteTopicWatcherById: async (id: string) => {
      if (current && current.id === id) {
        current = null;
        removed += 1;
        return true;
      }
      return false;
    },
    loadPlaybook: async () => ({
      frontmatter: { id: "topic-monitoring", status: "active", version: "1.0.0", intents: ["LIST_TOPIC_WATCHES", "CREATE_TOPIC_WATCH", "REMOVE_TOPIC_WATCH"] },
      validatedAssets: [],
    }),
    startPlaybookExecution: async (input: Record<string, unknown>) => ({
      id: "exec-c",
      chatId,
      durablyRecorded: true,
      ...input,
      startedAt: new Date(),
      finishedAt: null,
    }),
    finishPlaybookExecution: async (record: unknown) => record,
    interpretLanguageUnderstanding: async () => ({
      interpretation: {
        originalText: "Remove topic watch AI",
        interpretedText: "Remove topic watch AI",
        normalizedText: "Remove topic watch AI",
        intent: "REMOVE_TOPIC_WATCH" as const,
        entities: {},
        parameters: { watchName: "AI" },
        contextReferences: [],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: "deleteTopicWatcher",
        suggestedPlaybook: "topic-monitoring",
        reasoningSummary: "Watch snapshot test",
      },
      modelId: "test-stub",
      promptVersion: 1,
    }),
  };

  for (const mutate of [
    () => { current = { ...baseWatch, keywords: ["llm", "changed"], createdAt: new Date() }; },
    () => { current = { ...baseWatch, enabled: false, createdAt: new Date() }; },
    () => { current = null; },
  ]) {
    clearDestructiveConfirmationsForTest();
    current = { ...baseWatch, createdAt: new Date() };
    const req = await handleConversationMessage({ chatId, text: "Remove topic watch AI" }, deps as never);
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(req.text)?.[1];
    assert.ok(token);
    mutate();
    await handleConversationMessage({ chatId, text: `CONFIRM ${token}` }, deps as never);
    assert.equal(removed, 0);
  }

  // Incomplete legacy snapshot fails closed.
  const legacyConfirmation = await createDestructiveConfirmation({
    chatId,
    action: "remove_topic_watch",
    targetId: baseWatch.id,
    targetLabel: baseWatch.name,
    targetSnapshot: { id: baseWatch.id, name: baseWatch.name },
  });
  current = { ...baseWatch, createdAt: new Date() };
  await handleConversationMessage({ chatId, text: `CONFIRM ${legacyConfirmation.token}` }, deps as never);
  assert.equal(removed, 0);

  // Unchanged watch with reordered keywords succeeds.
  const validReq = await handleConversationMessage({ chatId, text: "Remove topic watch AI" }, deps as never);
  const validToken = /CONFIRM ([0-9a-f-]{36})/i.exec(validReq.text)?.[1];
  assert.ok(validToken);
  current = { ...baseWatch, keywords: ["agents", "llm"], createdAt: new Date() };
  await handleConversationMessage({ chatId, text: `CONFIRM ${validToken}` }, deps as never);
  assert.equal(removed, 1);
});

await test("Defect D: malformed confirmation targets and invalid AI interpretation objects fail closed without throwing", async () => {
  clearDestructiveConfirmationsForTest();
  let deleted = 0;
  const chatId = 5555;
  const badConfirmation = await createDestructiveConfirmation({
    chatId,
    action: "delete_document",
    targetId: "doc-1",
    targetLabel: "Invalid non-UUID target",
  });
  const stubChat = {
    async get() { return null; },
    async upsert(_chatId: number, patch: Record<string, unknown>) { return patch; },
  };
  const out = await handleConversationMessage(
    { chatId, text: `CONFIRM ${badConfirmation.token}` },
    {
      contextStore: stubChat as never,
      deleteStoredDocument: async () => { deleted += 1; return true; },
      interpretLanguageUnderstanding: async () => { throw new Error("should not call AI"); },
    } as never
  );
  assert.equal(deleted, 0);
  assert.equal(out.playbookStatus, "confirmation_failed");

  const circular: Record<string, unknown> = {};
  circular.self = circular;
  for (const malformed of [
    null,
    { intent: "DELETE_DOCUMENT", parameters: "bad", contextReferences: [] },
    { intent: "DELETE_DOCUMENT", parameters: [], contextReferences: [] },
    { intent: "DELETE_DOCUMENT", parameters: circular, contextReferences: [] },
    { intent: "DELETE_DOCUMENT", parameters: { documentId: "not-a-uuid" }, contextReferences: "bad" },
    { intent: "DELETE_DOCUMENT", parameters: { nested: { depth: 123 } }, contextReferences: [] },
  ]) {
    const resolved = interpretationToResolvedIntent(malformed as never, "test-stub");
    assert.equal(resolved.intent, "GENERAL_CONVERSATION");
    assert.equal(resolved.needsClarification, true);
  }
});

await test("Defect E: consumed tokens return missing consistently across consume and peek", async () => {
  clearDestructiveConfirmationsForTest();
  const issuedAt = new Date("2026-12-28T12:00:00Z");
  const confirmation = await createDestructiveConfirmation({
    chatId: 5656,
    action: "delete_document",
    targetId: "doc-order-1",
    targetLabel: "Order.pdf",
    now: issuedAt,
    ttlMs: 5_000,
  });
  assert.equal(
    (await consumeDestructiveConfirmation({
      chatId: 5656,
      token: confirmation.token,
      action: "delete_document",
      targetId: "doc-order-1",
      now: new Date(issuedAt.getTime() + 1_000),
    })).status,
    "confirmed"
  );
  assert.equal(
    (await consumeDestructiveConfirmation({
      chatId: 5656,
      token: confirmation.token,
      action: "delete_document",
      targetId: "doc-order-1",
      now: new Date(issuedAt.getTime() + 20_000),
    })).status,
    "missing"
  );
  assert.equal(
    (await consumeDestructiveConfirmation({
      chatId: 5656,
      token: confirmation.token,
      action: "cancel_reminder",
      targetId: "doc-order-1",
      now: new Date(issuedAt.getTime() + 2_000),
    })).status,
    "missing"
  );
  assert.equal(
    (await consumeDestructiveConfirmation({
      chatId: 5656,
      token: confirmation.token,
      action: "delete_document",
      targetId: "doc-other",
      now: new Date(issuedAt.getTime() + 2_000),
    })).status,
    "missing"
  );
  assert.equal(
    (await peekDestructiveConfirmationByToken({
      chatId: 5656,
      token: confirmation.token,
      now: new Date(issuedAt.getTime() + 20_000),
    })).status,
    "missing"
  );
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Offline safety suite must make zero external HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} adversarial destructive-safety tests passed (0 outbound HTTP requests)`);
