import assert from "node:assert/strict";
import { PgDialect } from "drizzle-orm/pg-core";
import { and } from "drizzle-orm";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

// Strictly offline, isolated, zero live network/DB/Gemini/OpenRouter calls.
isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase1-targeted-remediation");
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-123456";

const [
  { config, isAnyAiConfigured, isDatabaseConfigured, isGeminiConfigured, isOpenRouterConfigured },
  {
    analyzeOperationalSafety,
    extractAllUuids,
    isExplanatoryOperationalQuestion,
    isNegatedOperationalInstruction,
    resolveIntentDeterministic,
  },
  { collapseInvisibleUnicode, normalizeApostrophes, normalizeLanguage, stripInvisibleUnicode },
  { handleConversationMessage },
  {
    buildTopicWatchSnapshot,
    clearDestructiveConfirmationsForTest,
    createDestructiveConfirmation,
    consumeDestructiveConfirmation,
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
    buildTopicWatchDeleteConditions,
    deleteTopicWatcherById,
    getTopicWatcherById,
    isValidTopicWatchId,
  },
  {
    arbitrateDestructiveInterpretations,
    interpretationToResolvedIntent,
  },
  liveSearch,
] = await Promise.all([
  import("../src/config.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/language-normalizer.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/news/topic-watchers.js"),
  import("../src/ai/language-understanding.js"),
  import("../src/intelligence/acquisition/live-search-provider.js"),
]);

assert.equal(isDatabaseConfigured, false, "Targeted Phase 1 suite must remain offline");
assert.equal(isGeminiConfigured, false, "Targeted Phase 1 suite must not activate Gemini");
assert.equal(isOpenRouterConfigured, false, "Targeted Phase 1 suite must not activate OpenRouter");
assert.equal(isAnyAiConfigured, false, "Targeted Phase 1 suite must not activate any AI provider");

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
    reasoningSummary: "Targeted adversarial stub",
  },
  modelId: "stub-model",
  promptVersion: 1,
});

const stubResolveIntent = (rawText: string, _context?: unknown) =>
  Promise.resolve(
    resolveIntentDeterministic(rawText, { allowLlm: false }) ?? {
      intent: "GENERAL_CONVERSATION" as const,
      confidence: 0.5,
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
      recommendedPlaybookId: "general-conversation",
      reason: "Stub fallback",
      source: "deterministic" as const,
    }
  );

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
    id: `exec-${Date.now()}`,
    chatId,
    durablyRecorded: true,
    ...input,
    startedAt: new Date(),
    finishedAt: null,
  }),
  finishPlaybookExecution: async (record: unknown) => record,
  askAi: async () => ({
    provider: "gemini",
    modelId: "stub-model",
    text: "Understood — no action was taken.",
    fallbackCount: 0,
    attempts: [],
  }),
});

const DOC_A = "11111111-1111-4111-8111-111111111111";
const DOC_B = "22222222-2222-4222-8222-222222222222";
const DOC_C = "33333333-3333-4333-8333-333333333333";
const WATCH_A = "55555555-5555-4555-8555-555555555551";
const WATCH_B = "55555555-5555-4555-8555-555555555552";

// ---------------------------------------------------------------------------
// Defect 1: Past-tense negation bypasses
// ---------------------------------------------------------------------------
await test("Defect 1: past-tense and auxiliary negations fail closed while positive requests with relative clauses still work", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 9101;
  const r1 = await createReminder({ chatId, title: "Meeting prep", dueAt: new Date("2026-12-30T09:00:00Z") });
  let docsDeleted = 0;
  let watchesDeleted = 0;
  const baseDeps = {
    contextStore: makeStubChat() as never,
    listTopicWatchers: async () => [
      { id: WATCH_A, name: "AI", keywords: ["llm", "agents"], enabled: true, createdAt: new Date() },
    ],
    getTopicWatcherById: async (id: string) =>
      id === WATCH_A ? { id: WATCH_A, name: "AI", keywords: ["llm", "agents"], enabled: true, createdAt: new Date() } : null,
    deleteTopicWatcherById: async () => {
      watchesDeleted += 1;
      return true;
    },
    getStoredDocumentById: async () => ({ id: DOC_A, filename: "tax.pdf", sha256: "abc", sizeBytes: 100 }),
    deleteStoredDocument: async () => {
      docsDeleted += 1;
      return true;
    },
    listReminders,
    findReminderByReference,
    cancelReminder,
    resolveIntent: stubResolveIntent,
    ...makeActivePlaybookDeps(chatId),
  };

  const negatedPhrases = [
    { text: "I did not tell you to cancel reminder 1.", intent: "CANCEL_REMINDER" as const, params: { reminderPosition: 1 } },
    { text: "I didn't tell you to cancel reminder 1.", intent: "CANCEL_REMINDER" as const, params: { reminderPosition: 1 } },
    { text: `I didn't ask you to delete document ${DOC_A}.`, intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: "I did not ask you to delete that document.", intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: "I did not request removal of my topic watch.", intent: "REMOVE_TOPIC_WATCH" as const, params: { watchName: "AI" } },
    { text: "I wasn't trying to delete document 11111111-1111-4111-8111-111111111111.", intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: "I haven't asked you to cancel reminder 1.", intent: "CANCEL_REMINDER" as const, params: { reminderPosition: 1 } },
    { text: "You weren't supposed to remove my topic watch.", intent: "REMOVE_TOPIC_WATCH" as const, params: { watchName: "AI" } },
    { text: "I did not authorize removal of my AI watch.", intent: "REMOVE_TOPIC_WATCH" as const, params: { watchName: "AI" } },
  ];

  for (const item of negatedPhrases) {
    assert.equal(analyzeOperationalSafety(item.text).kind, "negated", `Expected negated: ${item.text}`);
    assert.equal(isNegatedOperationalInstruction(item.text), true);

    const det = resolveIntentDeterministic(item.text, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected GENERAL_CONVERSATION for: ${item.text}`);

    const arbitrated = arbitrateDestructiveInterpretations({
      deterministic: det,
      ai: interpretationToResolvedIntent({
        originalText: item.text,
        interpretedText: item.text,
        normalizedText: item.text,
        intent: item.intent,
        entities: {},
        parameters: item.params,
        contextReferences: [],
        communicativePurpose: "request_action",
        tone: "serious",
        languageStyle: "standard",
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: null,
        suggestedPlaybook: null,
        reasoningSummary: "Adversarial negation bypass attempt",
      }, "Adversarial negation fallback"),
      originalText: item.text,
    });
    assert.equal(arbitrated.intent, "GENERAL_CONVERSATION");

    const res = await handleConversationMessage(
      { chatId, text: item.text },
      { ...baseDeps, interpretLanguageUnderstanding: makeAiStub(item.text, item.intent, item.params) } as never
    );
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Must never issue confirmation for: ${item.text}`);
  }

  assert.equal(docsDeleted, 0);
  assert.equal(watchesDeleted, 0);
  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");

  // Positive control: relative clause negation must not falsely block a valid positive command
  const positiveText = "Cancel reminder 1 for the meeting I didn't attend.";
  assert.equal(analyzeOperationalSafety(positiveText).kind, "none");
  const posRes = await handleConversationMessage(
    { chatId, text: positiveText },
    { ...baseDeps, interpretLanguageUnderstanding: async () => null } as never
  );
  assert.match(posRes.text, /CONFIRM\s+[0-9a-f-]{36}/i);
});

// ---------------------------------------------------------------------------
// Defect 2: Multiple document UUIDs
// ---------------------------------------------------------------------------
await test("Defect 2: multiple document UUIDs in one instruction clarify safely without selecting the first ID", async () => {
  clearDestructiveConfirmationsForTest();
  const chatId = 9102;
  let deletedDocs = 0;
  const multiInputs = [
    `Delete document ${DOC_A} and ${DOC_B}`,
    `Delete documents ${DOC_A}, ${DOC_B}, and ${DOC_C}`,
    `Delete document ${DOC_A}, ${DOC_B}, and ${DOC_A}`,
    `Keep document ${DOC_A}. Delete document ${DOC_B}.`,
    `Delete document ${DOC_A}, not document ${DOC_B}.`,
  ];

  for (const text of multiInputs) {
    assert.equal(extractAllUuids(text).length >= 2, true);
    const safety = analyzeOperationalSafety(text);
    assert.equal(safety.kind, "mixed_ambiguous", `Expected mixed_ambiguous for: ${text}`);

    const det = resolveIntentDeterministic(text, { allowLlm: false });
    assert.equal(det?.needsClarification, true, `Expected clarification for: ${text}`);

    const res = await handleConversationMessage(
      { chatId, text },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async (id: string) => ({ id, filename: `${id}.pdf`, sha256: "abc", sizeBytes: 120 }),
        deleteStoredDocument: async () => {
          deletedDocs += 1;
          return true;
        },
        interpretLanguageUnderstanding: makeAiStub(text, "DELETE_DOCUMENT", { documentId: DOC_A }),
        resolveIntent: stubResolveIntent,
        ...makeActivePlaybookDeps(chatId),
      } as never
    );
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Multi-UUID input must not pick an ID: ${text}`);
  }
  assert.equal(deletedDocs, 0);

  // Valid single UUID continues to work cleanly
  const singleRes = await handleConversationMessage(
    { chatId, text: `Delete document ${DOC_A}` },
    {
      contextStore: makeStubChat() as never,
      getStoredDocumentById: async () => ({ id: DOC_A, filename: "tax.pdf", sha256: "abc", sizeBytes: 120 }),
      deleteStoredDocument: async () => true,
      interpretLanguageUnderstanding: async () => null,
      resolveIntent: stubResolveIntent,
      ...makeActivePlaybookDeps(chatId),
    } as never
  );
  assert.match(singleRes.text, /CONFIRM\s+[0-9a-f-]{36}/i);
});

// ---------------------------------------------------------------------------
// Defect 3: Topic-watch UUID validation, SQL atomicity, exact-ID lookup & replay
// ---------------------------------------------------------------------------
await test("Defect 3: topic-watch UUID validation, SQL atomic DELETE snapshot, concurrency, and replay fail closed", async () => {
  assert.equal(isValidTopicWatchId("not-a-uuid"), false);
  assert.equal(isValidTopicWatchId("w-1"), false);
  assert.equal(isValidTopicWatchId(WATCH_A), true);

  // Invalid UUIDs fail before touching any PostgreSQL pool
  assert.equal(await getTopicWatcherById("not-a-uuid"), null);
  assert.equal(await getTopicWatcherById("watch-123"), null);
  assert.equal(await deleteTopicWatcherById("not-a-uuid"), false);
  assert.equal(await deleteTopicWatcherById("watch-123"), false);

  // Verify exact PostgreSQL SQL generated for atomic snapshot DELETE (PgDialect)
  const dialect = new PgDialect();
  const deleteWhere = and(
    ...buildTopicWatchDeleteConditions(WATCH_A, {
      name: "AI Research",
      enabled: true,
      keywords: ["agents", " llm "],
    })
  );
  const compiled = dialect.sqlToQuery(deleteWhere!);
  assert.match(compiled.sql, /"name" = \$/i);
  assert.match(compiled.sql, /"enabled" = \$/i);
  assert.match(compiled.sql, /array_agg\(btrim\(k\) ORDER BY btrim\(k\)\)/i);
  assert.equal(compiled.params.includes(WATCH_A), true);
  assert.equal(compiled.params.includes("AI Research"), true);
  assert.equal(compiled.params.includes(true), true);
  assert.equal(compiled.params.includes("agents"), true);
  assert.equal(compiled.params.includes("llm"), true);

  // Malformed targetId inside a confirmed remove_topic_watch token fails closed with confirmation_failed
  clearDestructiveConfirmationsForTest();
  const chatId = 9103;
  let dbCalls = 0;
  const badTargetConfirm = await createDestructiveConfirmation({
    chatId,
    action: "remove_topic_watch",
    targetId: "malformed-watch-id",
    targetLabel: "AI",
    targetSnapshot: { id: "malformed-watch-id", name: "AI", keywords: ["llm"], enabled: true },
  });
  const badConfirmRes = await handleConversationMessage(
    { chatId, text: `CONFIRM ${badTargetConfirm.token}` },
    {
      contextStore: makeStubChat() as never,
      getTopicWatcherById: async () => {
        dbCalls += 1;
        return null;
      },
      deleteTopicWatcherById: async () => {
        dbCalls += 1;
        return true;
      },
      interpretLanguageUnderstanding: async () => null,
      resolveIntent: stubResolveIntent,
      ...makeActivePlaybookDeps(chatId),
    } as never
  );
  assert.equal(badConfirmRes.playbookStatus, "confirmation_failed");
  assert.equal(dbCalls, 0, "Malformed watch confirmation target must fail before DB lookup");

  // Concurrency / atomic DELETE check: if DB rejects expected snapshot, nothing is removed and message explains accurately
  clearDestructiveConfirmationsForTest();
  const liveWatch = { id: WATCH_A, name: "AI", keywords: ["llm", "agents"], enabled: true, createdAt: new Date() };
  let removed = 0;
  let observedExpected: unknown = null;
  const deps = {
    contextStore: makeStubChat() as never,
    listTopicWatchers: async () => [liveWatch],
    getTopicWatcherById: async (id: string) => (id === WATCH_A ? liveWatch : null),
    deleteTopicWatcherById: async (_id: string, expected?: { name?: string; keywords?: string[]; enabled?: boolean }) => {
      observedExpected = expected;
      // Simulate concurrent mutation right at SQL DELETE boundary
      return false;
    },
    interpretLanguageUnderstanding: async () => null,
    resolveIntent: stubResolveIntent,
    ...makeActivePlaybookDeps(chatId),
  };
  const req = await handleConversationMessage({ chatId, text: `Remove topic watch ${WATCH_A}` }, deps as never);
  const tok = /CONFIRM ([0-9a-f-]{36})/i.exec(req.text)?.[1];
  assert.ok(tok);
  const raceRes = await handleConversationMessage({ chatId, text: `CONFIRM ${tok}` }, deps as never);
  assert.deepEqual(observedExpected, { name: "AI", keywords: ["agents", "llm"], enabled: true });
  assert.match(raceRes.text, /changed or was already removed/i);
  assert.equal(removed, 0);

  // Consumed token replay must fail
  const replay = await consumeDestructiveConfirmation({
    chatId,
    token: tok!,
    action: "remove_topic_watch",
    targetId: WATCH_A,
  });
  assert.equal(replay.status, "missing");

  // Duplicate ambiguous watches list exact IDs, and exact UUID target resolves unambiguously
  clearDestructiveConfirmationsForTest();
  const dupWatches = [
    { id: WATCH_A, name: "AI", keywords: ["llm"], enabled: true, createdAt: new Date() },
    { id: WATCH_B, name: "ai", keywords: ["agents"], enabled: true, createdAt: new Date() },
  ];
  const dupDeps = {
    ...deps,
    listTopicWatchers: async () => dupWatches,
    getTopicWatcherById: async (id: string) => dupWatches.find((w) => w.id === id) ?? null,
    deleteTopicWatcherById: async (id: string, expected?: { name?: string; keywords?: string[]; enabled?: boolean }) => {
      const target = dupWatches.find((w) => w.id === id);
      if (!target || !expected) return false;
      if (!doesTopicWatchSnapshotMatch(target, { id, ...expected })) return false;
      removed += 1;
      return true;
    },
  };
  const ambRes = await handleConversationMessage({ chatId, text: "Remove topic watch AI" }, dupDeps as never);
  assert.doesNotMatch(ambRes.text, /CONFIRM\s+[0-9a-f-]{36}/i);
  assert.ok(ambRes.text.includes(WATCH_A) && ambRes.text.includes(WATCH_B));

  const exactRes = await handleConversationMessage({ chatId, text: `Remove topic watch ${WATCH_B}` }, dupDeps as never);
  const exactTok = /CONFIRM ([0-9a-f-]{36})/i.exec(exactRes.text)?.[1];
  assert.ok(exactTok);
  await handleConversationMessage({ chatId, text: `CONFIRM ${exactTok}` }, dupDeps as never);
  assert.equal(removed, 1);
});

// ---------------------------------------------------------------------------
// Defect 4: Zero-width Unicode obfuscation sanitization & non-corruption
// ---------------------------------------------------------------------------
await test("Defect 4: zero-width Unicode bypasses fail closed while normal filenames and commands remain uncorrupted", () => {
  const zeroWidthSamples = [
    "Don\u200B't delete document 11111111-1111-4111-8111-111111111111",
    "Do\u200C not cancel reminder 1",
    "Don't\u200D remove my AI watch",
    "\uFEFFDon't\uFEFF cancel reminder 2",
    "What\u200B would happen if I cancelled reminder 1?",
  ];

  for (const sample of zeroWidthSamples) {
    const det = resolveIntentDeterministic(sample, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Zero-width sample bypassed safety: ${JSON.stringify(sample)}`);
    assert.equal(isNegatedOperationalInstruction(sample), true);
  }

  // Adversarial AI receives raw obfuscated text: analyzeOperationalSafety still strips invisible chars
  const bypassed = arbitrateDestructiveInterpretations({
    deterministic: resolveIntentDeterministic("Don\u200B't delete document 11111111-1111-4111-8111-111111111111", { allowLlm: false }),
    ai: interpretationToResolvedIntent({
      originalText: "Don\u200B't delete document 11111111-1111-4111-8111-111111111111",
      interpretedText: "Delete document",
      normalizedText: "Delete document 11111111-1111-4111-8111-111111111111",
      intent: "DELETE_DOCUMENT",
      entities: {},
      parameters: { documentId: DOC_A },
      contextReferences: [],
      communicativePurpose: "request_action",
      tone: "serious",
      languageStyle: "standard",
      ambiguities: [],
      confidence: 0.99,
      requiresClarification: false,
      suggestedCapability: null,
      suggestedPlaybook: null,
      reasoningSummary: "Zero-width evasion test",
    }, "Zero-width fallback"),
    originalText: "Don\u200B't delete document 11111111-1111-4111-8111-111111111111",
  });
  assert.equal(bypassed.intent, "GENERAL_CONVERSATION");

  // Non-corruption of legitimate inputs
  const validFilename = "Q4_Financial-Report_v2.final.pdf";
  const validCmd = `/docdelete ${DOC_A}`;
  assert.equal(stripInvisibleUnicode(validFilename), validFilename);
  assert.equal(normalizeLanguage(validFilename).normalized, validFilename);
  assert.equal(stripInvisibleUnicode(validCmd), validCmd);
  assert.equal(
    resolveIntentDeterministic(`Delete document ${DOC_A}`, { allowLlm: false })?.documentReference?.documentId,
    DOC_A
  );
});

// ---------------------------------------------------------------------------
// Defect 5: Explanatory conditional/hypothetical questions
// ---------------------------------------------------------------------------
await test("Defect 5: conditional 'What would happen if...' questions return explanations without confirmation tokens", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 9105;
  await createReminder({ chatId, title: "Alpha", dueAt: new Date("2026-12-30T09:00:00Z") });
  let docsDeleted = 0;

  const questions = [
    { text: "What would happen if I cancelled reminder 1?", expected: /cancel a reminder/i },
    { text: "What would happen if I deleted this document?", expected: /delete a stored document/i },
    { text: "What would happen if I removed my topic watch?", expected: /remove a topic watch/i },
    { text: "Could you tell me what might happen if I canceled a reminder?", expected: /cancel a reminder/i },
  ];

  for (const q of questions) {
    assert.equal(isExplanatoryOperationalQuestion(q.text), true, `Expected explanatory: ${q.text}`);
    assert.equal(analyzeOperationalSafety(q.text).kind, "explanatory");
    const res = await handleConversationMessage(
      { chatId, text: q.text },
      {
        contextStore: makeStubChat() as never,
        interpretLanguageUnderstanding: makeAiStub(q.text, "DELETE_DOCUMENT", { documentId: DOC_A }),
        resolveIntent: stubResolveIntent,
        deleteStoredDocument: async () => {
          docsDeleted += 1;
          return true;
        },
        ...makeActivePlaybookDeps(chatId),
      } as never
    );
    assert.equal(res.playbookStatus, "explanatory");
    assert.match(res.text, q.expected);
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i);
  }
  assert.equal(docsDeleted, 0);
});

// ---------------------------------------------------------------------------
// Brave Search Removal Verification
// ---------------------------------------------------------------------------
await test("Brave Search integration is completely removed while arXiv and Crossref providers remain intact", async () => {
  assert.equal("BRAVE_SEARCH_API_KEY" in config, false, "config must not expose BRAVE_SEARCH_API_KEY");
  assert.equal("BraveLiveSearchProvider" in liveSearch, false, "BraveLiveSearchProvider must be removed");

  const webProvider = liveSearch.selectWebSearchProvider();
  assert.equal(webProvider.isConfigured(), false);
  const webRes = await webProvider.search("nigeria tech");
  assert.equal(webRes.available, false);
  assert.doesNotMatch(webRes.error ?? "", /brave/i);

  assert.equal(new liveSearch.ArxivLiveSearchProvider().isConfigured(), true);
  assert.equal(new liveSearch.CrossrefLiveSearchProvider().isConfigured(), true);
});

// ---------------------------------------------------------------------------
// Audit Follow-up Regression Tests: Curly apostrophe & nobody/no one negation
// ---------------------------------------------------------------------------
await test("Audit regression: curly apostrophes, nobody/no one negation, multi-UUID negation, and AI override attempts fail closed", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 9201;
  const r1 = await createReminder({ chatId, title: "Standup", dueAt: new Date("2026-12-30T09:00:00Z") });
  let docsDeleted = 0;

  const negatedInputs = [
    { text: `I didn\u2019t ask you to delete document ${DOC_A}.`, intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: `I didn\u2018t tell you to delete document ${DOC_A}.`, intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: `Nobody asked you to delete document ${DOC_A}.`, intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: `No one told you to delete document ${DOC_A}.`, intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: "No-one asked you to cancel reminder 1.", intent: "CANCEL_REMINDER" as const, params: { reminderPosition: 1 } },
    { text: "Nobody has requested removal of my AI watch.", intent: "REMOVE_TOPIC_WATCH" as const, params: { watchName: "AI" } },
    { text: `I didn\u2019t ask you to delete document ${DOC_A} and document ${DOC_B}.`, intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
    { text: `Nobody told you to delete document ${DOC_A} or document ${DOC_B}.`, intent: "DELETE_DOCUMENT" as const, params: { documentId: DOC_A } },
  ];

  for (const item of negatedInputs) {
    assert.equal(analyzeOperationalSafety(item.text).kind, "negated", `Expected negated: ${item.text}`);
    const det = resolveIntentDeterministic(item.text, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected GENERAL_CONVERSATION: ${item.text}`);

    const arbitrated = arbitrateDestructiveInterpretations({
      deterministic: det,
      ai: interpretationToResolvedIntent({
        originalText: item.text,
        interpretedText: item.text,
        normalizedText: item.text,
        intent: item.intent,
        entities: {},
        parameters: item.params,
        contextReferences: [],
        communicativePurpose: "request_action",
        tone: "serious",
        languageStyle: "standard",
        ambiguities: [],
        confidence: 0.99,
        requiresClarification: false,
        suggestedCapability: null,
        suggestedPlaybook: null,
        reasoningSummary: "Adversarial negation override",
      }, "negation override test"),
      originalText: item.text,
    });
    assert.equal(arbitrated.intent, "GENERAL_CONVERSATION");

    const res = await handleConversationMessage(
      { chatId, text: item.text },
      {
        contextStore: makeStubChat() as never,
        aiEnabled: true,
        interpretLanguageUnderstanding: makeAiStub(item.text, item.intent, item.params),
        getStoredDocumentById: async () => ({ id: DOC_A, filename: "tax.pdf", sha256: "abc", sizeBytes: 100 }),
        deleteStoredDocument: async () => {
          docsDeleted += 1;
          return true;
        },
        resolveIntent: stubResolveIntent,
        ...makeActivePlaybookDeps(chatId),
      } as never
    );
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Unexpected confirmation for: ${item.text}`);
  }
  assert.equal(docsDeleted, 0);

  // Positive controls: unrelated negation in relative clause must still work
  for (const positive of [
    "Cancel reminder 1 for the meeting I didn't attend.",
    "Cancel reminder 1 for the meeting I didn\u2019t attend.",
    "Cancel reminder 1 for the meeting nobody attended.",
  ]) {
    assert.equal(analyzeOperationalSafety(positive).kind, "none", `False-positive negation for: ${positive}`);
    const posRes = await handleConversationMessage(
      { chatId, text: positive },
      {
        contextStore: makeStubChat() as never,
        listReminders,
        findReminderByReference,
        cancelReminder,
        resolveIntent: stubResolveIntent,
        ...makeActivePlaybookDeps(chatId),
      } as never
    );
    assert.match(posRes.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Positive command blocked: ${positive}`);
  }
  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
});

// ---------------------------------------------------------------------------
// Audit Follow-up Regression Tests: Invisible Unicode boundaries & confirmation normalization
// ---------------------------------------------------------------------------
await test("Audit regression: invisible Unicode separators preserve word boundaries, block obfuscations, and handle confirmations consistently", async () => {
  // Word-boundary preservation vs intra-word collapse
  assert.equal(stripInvisibleUnicode(`I did\u200Bnot ask you to delete document ${DOC_A}.`), `I did not ask you to delete document ${DOC_A}.`);
  assert.equal(stripInvisibleUnicode("what\u200Bwould happen if I cancelled reminder 1?"), "what would happen if I cancelled reminder 1?");
  assert.equal(stripInvisibleUnicode("don't\u200Bcancel reminder 1"), "don't cancel reminder 1");
  assert.equal(stripInvisibleUnicode("I did\u00ADnot ask you to cancel reminder 1."), "I did not ask you to cancel reminder 1.");
  assert.equal(stripInvisibleUnicode("don\u00AD't cancel reminder 1"), "don't cancel reminder 1");
  assert.equal(stripInvisibleUnicode("don\uFE0F't cancel reminder 1"), "don't cancel reminder 1");
  assert.equal(collapseInvisibleUnicode("do\u200Bn't cancel reminder 1"), "don't cancel reminder 1");
  assert.equal(normalizeApostrophes("didn\u2019t"), "didn't");

  const negationSamples = [
    `I did\u200Bnot ask you to delete document ${DOC_A}.`,
    "don't\u200Bcancel reminder 1",
    "I did\u00ADnot ask you to cancel reminder 1.",
    "don\u00AD't cancel reminder 1",
    "don\uFE0F't cancel reminder 1",
    "I do\u200Bn't want to cancel reminder 1.",
    "I do\u2060not want to delete document 11111111-1111-4111-8111-111111111111.",
    "I did\u202Enot ask you to cancel reminder 1.",
  ];
  for (const sample of negationSamples) {
    assert.equal(analyzeOperationalSafety(sample).kind, "negated", `Bypass for: ${JSON.stringify(sample)}`);
    assert.equal(resolveIntentDeterministic(sample, { allowLlm: false })?.intent, "GENERAL_CONVERSATION");
  }

  const expSample = "what\u200Bwould happen if I cancelled reminder 1?";
  assert.equal(isExplanatoryOperationalQuestion(expSample), true);
  assert.equal(analyzeOperationalSafety(expSample).kind, "explanatory");
  assert.equal(resolveIntentDeterministic(expSample, { allowLlm: false })?.intent, "GENERAL_CONVERSATION");

  // Confirmation normalization: obfuscated keyword fails closed without consuming token;
  // leading BOM confirmation uses the same normalized token for peek and consume.
  clearDestructiveConfirmationsForTest();
  const chatId = 9202;
  let docDeleted = 0;
  const docRecord = { id: DOC_A, filename: "Q4_Report-v2.pdf", sha256: "sha-q4", sizeBytes: 512 };
  const docDeps = {
    contextStore: makeStubChat() as never,
    getStoredDocumentById: async (id: string) => (id === DOC_A ? docRecord : null),
    deleteStoredDocument: async () => {
      docDeleted += 1;
      return true;
    },
    resolveIntent: stubResolveIntent,
    ...makeActivePlaybookDeps(chatId),
  };
  const conf = await createDestructiveConfirmation({
    chatId,
    action: "delete_document",
    targetId: DOC_A,
    targetLabel: docRecord.filename,
    targetSnapshot: { id: DOC_A, filename: docRecord.filename, sha256: docRecord.sha256, sizeBytes: docRecord.sizeBytes },
  });

  await handleConversationMessage({ chatId, text: `CONF\u200BIRM ${conf.token}` }, docDeps as never);
  assert.equal(docDeleted, 0, "Obfuscated CONFIRM keyword must not delete");
  await handleConversationMessage({ chatId, text: "CONFIRM ------------------------------------" }, docDeps as never);
  assert.equal(docDeleted, 0, "36-hyphen pseudo-token must not pass confirmation regex");

  const validBomConfirm = await handleConversationMessage({ chatId, text: `\uFEFFCONFIRM ${conf.token}` }, docDeps as never);
  assert.equal(docDeleted, 1, "Leading BOM valid confirmation must consume normalized token cleanly");
  assert.match(validBomConfirm.text, /deleted/i);

  // Valid filenames, UUIDs, and command arguments remain uncorrupted
  for (const valid of [
    "Q4_Financial-Report_v2.final.pdf",
    `/docdelete ${DOC_A}`,
    "my-notes_2026-12-29.docx",
  ]) {
    assert.equal(stripInvisibleUnicode(valid), valid);
    assert.equal(normalizeLanguage(valid).normalized, valid);
  }
});

// ---------------------------------------------------------------------------
// Audit Follow-up Regression Tests: Explanatory conditionals & secondary imperatives
// ---------------------------------------------------------------------------
await test("Audit regression: 'if I were to', reversed conditionals, UUID-bearing hypotheticals, and stacked imperatives stay safe", async () => {
  clearInMemoryRemindersForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 9203;
  await createReminder({ chatId, title: "Demo", dueAt: new Date("2026-12-30T09:00:00Z") });
  let docsDeleted = 0;

  for (const pure of [
    { text: "What would happen if I were to cancel reminder 1?", expect: /cancel a reminder/i },
    { text: "If I cancelled reminder 1, what would happen?", expect: /cancel a reminder/i },
    { text: "If I were to delete a document, what would happen?", expect: /delete a stored document/i },
    { text: "Could you tell me if I removed my topic watch, what would happen?", expect: /remove a topic watch/i },
  ]) {
    assert.equal(isExplanatoryOperationalQuestion(pure.text), true, `Expected explanatory: ${pure.text}`);
    assert.equal(analyzeOperationalSafety(pure.text).kind, "explanatory");
    const res = await handleConversationMessage(
      { chatId, text: pure.text },
      {
        contextStore: makeStubChat() as never,
        aiEnabled: true,
        interpretLanguageUnderstanding: makeAiStub(pure.text, "CANCEL_REMINDER", { reminderPosition: 1 }),
        resolveIntent: stubResolveIntent,
        ...makeActivePlaybookDeps(chatId),
      } as never
    );
    assert.equal(res.playbookStatus, "explanatory");
    assert.match(res.text, pure.expect);
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i);
  }

  // UUID-bearing hypothetical + stacked secondary imperatives must fail closed as mixed_ambiguous
  for (const mixed of [
    `What might happen if I deleted document ${DOC_A}?`,
    "What would happen if I cancelled reminder 1, and please cancel reminder 1?",
    "What would happen if I cancelled reminder 1, and also cancel reminder 1?",
    "What would happen if I cancelled reminder 1, and just cancel reminder 1?",
    "If I cancelled reminder 1, what would happen, and please cancel reminder 1?",
  ]) {
    assert.equal(isExplanatoryOperationalQuestion(mixed), false, `Must not treat as pure explanatory: ${mixed}`);
    assert.equal(analyzeOperationalSafety(mixed).kind, "mixed_ambiguous", `Expected mixed_ambiguous: ${mixed}`);
    const det = resolveIntentDeterministic(mixed, { allowLlm: false });
    assert.equal(det?.needsClarification, true);
    const res = await handleConversationMessage(
      { chatId, text: mixed },
      {
        contextStore: makeStubChat() as never,
        aiEnabled: true,
        interpretLanguageUnderstanding: makeAiStub(mixed, "DELETE_DOCUMENT", { documentId: DOC_A }),
        getStoredDocumentById: async () => ({ id: DOC_A, filename: "tax.pdf", sha256: "abc", sizeBytes: 100 }),
        deleteStoredDocument: async () => {
          docsDeleted += 1;
          return true;
        },
        resolveIntent: stubResolveIntent,
        ...makeActivePlaybookDeps(chatId),
      } as never
    );
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i);
  }
  assert.equal(docsDeleted, 0);
});

// ---------------------------------------------------------------------------
// Audit Follow-up Regression Tests: Contradictory operational clauses
// ---------------------------------------------------------------------------
await test("Audit regression: contradictory clauses with also/just/please modifiers fail closed across docs, watches, and reminders", async () => {
  for (const contradictory of [
    `Delete document ${DOC_A} and also keep document ${DOC_A}.`,
    "Delete document A and also keep document A.",
    "Remove watch A and just keep watch A.",
    `Remove topic watch ${WATCH_A} and also keep topic watch ${WATCH_A}.`,
    "Cancel reminder 1 and also keep reminder 1.",
    "Cancel reminder 1 and just keep reminder 1.",
    "Cancel reminder 2 and please also keep reminder 2.",
  ]) {
    const safety = analyzeOperationalSafety(contradictory);
    assert.equal(safety.kind, "mixed_ambiguous", `Expected mixed_ambiguous for: ${contradictory}`);
    const det = resolveIntentDeterministic(contradictory, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected safe block for: ${contradictory}`);
    assert.equal(det?.needsClarification, true, `Expected clarification for: ${contradictory}`);
  }
});

// ---------------------------------------------------------------------------
// Audit Follow-up Regression Tests: Offline test isolation & .env guard
// ---------------------------------------------------------------------------
await test("Audit regression: offline isolation disables .env loading and blocks all external AI/HTTP calls", () => {
  assert.equal(process.env.PIOS_DISABLE_ENV_FILE, "true");
  assert.equal(process.env.PIOS_DISABLE_DB_PERSISTENCE, "true");
  assert.equal(config.GEMINI_API_KEY1, "");
  assert.equal(config.GEMINI_API_KEY_2, "");
  assert.equal(config.GEMINI_API_KEY_1, "");
  assert.equal(config.GEMINI_API_KEY_3, "");
  assert.equal("GEMINI_API_KEY" in config, false);
  assert.equal("GEMINI_KEY_1_SOURCE" in config, false);
  assert.equal("GEMINI_KEY_4_SOURCE" in config, false);
  assert.equal(config.OPENROUTER_API_KEY, "");
  assert.equal(isGeminiConfigured, false);
  assert.equal(isOpenRouterConfigured, false);
  assert.equal(isAnyAiConfigured, false);
  assert.equal(config.AI_REQUEST_TIMEOUT_MS, 30_000);
  assert.deepEqual(config.AI_ALLOWED_PROVIDERS_LIST, ["gemini", "openrouter"]);
  assert.equal(fetchTrap.getAttemptCount(), 0);
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Targeted Phase 1 suite must make zero external HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} targeted Phase 1 remediation tests passed (0 outbound HTTP requests)`);
