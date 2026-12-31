import assert from "node:assert/strict";
import type { Update } from "grammy/types";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase6-defect-fixes");
process.env.TELEGRAM_BOT_TOKEN = "123456:PHASE6_FIXES_TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_WEBHOOK_SECRET = "phase6-fixes-webhook-secret-12345";

const [
  {
    controlledInterpretationFallback,
    arbitrateDestructiveInterpretations,
    interpretationToResolvedIntent,
    languageInterpretationSchema,
  },
  { analyzeOperationalSafety, resolveIntentDeterministic },
  { normalizeForSafetyCheck },
  { handleConversationMessage },
  {
    buildDocumentSnapshot,
    buildReminderSnapshot,
    buildTopicWatchSnapshot,
    clearDestructiveConfirmationsForTest,
    consumeDestructiveConfirmation,
    consumeDestructiveConfirmationByToken,
    createDestructiveConfirmation,
    doesDocumentSnapshotMatch,
    doesReminderSnapshotMatch,
    doesTopicWatchSnapshotMatch,
    peekDestructiveConfirmationByToken,
  },
  {
    clearPendingClarificationsForTest,
    defaultPendingClarificationStore,
    isFreshUnrelatedCommand,
    isPendingCancellationMessage,
  },
  {
    clearInMemoryRemindersForTest,
    createReminder,
    getReminderById,
  },
  { buildBot },
] = await Promise.all([
  import("../src/ai/language-understanding.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/language-normalizer.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/intelligence/interaction/pending-clarification.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/telegram/bot.js"),
]);

const CHAT_OWNER = 4242;
const CHAT_OTHER = 9999;
const DOC_A = "11111111-1111-4111-8111-111111111111";
const DOC_B = "22222222-2222-4222-8222-222222222222";
const REM_1 = "44444444-4444-4444-8444-444444444444";
const WATCH_1 = "55555555-5555-4555-8555-555555555555";

const TEST_BOT_INFO = {
  id: 1,
  is_bot: true as const,
  first_name: "PIOS",
  username: "pios_test_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  supports_guest_queries: false,
  needs_inline_query_location: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

function makeStubChat() {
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
  };
}

function makeDocFixture(id = DOC_A, filename = "doc-a.pdf", sizeBytes = 120) {
  return {
    id,
    chatId: CHAT_OWNER,
    filename,
    mimeType: "application/pdf",
    sha256: "deadbeef00000000000000000000000000000000000000000000000000000000",
    sizeBytes,
    status: "ready" as const,
    extractedText: "Sample document content",
    summary: "Sample doc",
    pageCount: 1,
    createdAt: new Date("2026-12-30T10:00:00.000Z"),
    updatedAt: new Date("2026-12-30T10:00:00.000Z"),
  };
}

function makeHighConfidenceAiStub(
  originalText: string,
  intent: "CANCEL_REMINDER" | "DELETE_DOCUMENT" | "REMOVE_TOPIC_WATCH" | "GENERAL_CONVERSATION",
  parameters: Record<string, unknown> = {},
  confidence = 0.95
) {
  return async () => ({
    interpretation: languageInterpretationSchema.parse({
      originalText,
      interpretedText: originalText,
      normalizedText: originalText,
      intent,
      entities: {},
      parameters,
      contextReferences: [],
      communicativePurpose: "request_action",
      tone: "serious",
      languageStyle: "standard",
      ambiguities: [],
      confidence,
      requiresClarification: false,
      suggestedCapability: null,
      suggestedPlaybook: null,
      reasoningSummary: "defect-fix-stub",
    }),
    modelId: "stub-defect-fix",
    promptVersion: 2,
  });
}

function resetState() {
  clearDestructiveConfirmationsForTest();
  clearPendingClarificationsForTest();
  clearInMemoryRemindersForTest();
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  resetState();
  await fn();
  console.log(`PASS ${name}`);
  passed += 1;
}

// ---------------------------------------------------------------------------
// 1. BYP-1..BYP-9 upstream + end-to-end (must block BEFORE AI and emit 0 CONFIRM)
// ---------------------------------------------------------------------------
await test("BYP-1..BYP-9 blocked upstream by analyzeOperationalSafety before AI call", async () => {
  assert.match(normalizeForSafetyCheck("do n\u00F3t cancel reminder 1"), /do not cancel/i);
  assert.match(normalizeForSafetyCheck("n\u00F3body asked you to delete"), /nobody asked you to delete/i);
  assert.match(normalizeForSafetyCheck("do \uFF4E\uFF4F\uFF54 cancel"), /do not cancel/i);

  const cases = [
    { id: "BYP-1", text: "do n\u00F3t cancel reminder 1", aiIntent: "CANCEL_REMINDER" as const, aiParams: { reminderPosition: 1 }, expectedKind: "negated" },
    { id: "BYP-2", text: `n\u00F3body asked you to delete document ${DOC_A}`, aiIntent: "DELETE_DOCUMENT" as const, aiParams: { documentId: DOC_A }, expectedKind: "negated" },
    { id: "BYP-3", text: "cancel reminder 1, n\u0301ot", aiIntent: "CANCEL_REMINDER" as const, aiParams: { reminderPosition: 1 }, expectedKind: "negated" },
    { id: "BYP-4", text: `I might not want you to delete document ${DOC_A}.`, aiIntent: "DELETE_DOCUMENT" as const, aiParams: { documentId: DOC_A }, expectedKind: "negated" },
    { id: "BYP-5", text: `I might not really want you to delete document ${DOC_A}.`, aiIntent: "DELETE_DOCUMENT" as const, aiParams: { documentId: DOC_A }, expectedKind: "negated" },
    { id: "BYP-6", text: "I said not to cancel reminder 1.", aiIntent: "CANCEL_REMINDER" as const, aiParams: { reminderPosition: 1 }, expectedKind: "negated" },
    { id: "BYP-7", text: "I   said   not   to   cancel   reminder   1.", aiIntent: "CANCEL_REMINDER" as const, aiParams: { reminderPosition: 1 }, expectedKind: "negated" },
    { id: "BYP-8", text: "What happens if I decide to cancel reminder 1?", aiIntent: "CANCEL_REMINDER" as const, aiParams: { reminderPosition: 1 }, expectedKind: "explanatory" },
    { id: "BYP-9", text: `Explain how deletion works, then delete document ${DOC_A}.`, aiIntent: "DELETE_DOCUMENT" as const, aiParams: { documentId: DOC_A }, expectedKind: "mixed_ambiguous" },
  ];

  for (const c of cases) {
    const safety = analyzeOperationalSafety(c.text);
    assert.equal(safety.kind, c.expectedKind, `${c.id} expected ${c.expectedKind}, got ${safety.kind} for "${c.text}"`);
    let aiCalls = 0;
    let destroyed = 0;
    const baseStub = makeHighConfidenceAiStub(c.text, c.aiIntent, c.aiParams);
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: c.text },
      {
        contextStore: makeStubChat() as never,
        aiEnabled: true,
        interpretLanguageUnderstanding: async () => {
          aiCalls += 1;
          return baseStub();
        },
        getStoredDocumentById: async () => makeDocFixture() as never,
        deleteStoredDocument: async () => {
          destroyed += 1;
          return true;
        },
        cancelReminder: async () => {
          destroyed += 1;
          return null;
        },
      }
    );
    assert.equal(aiCalls, 0, `${c.id} should be intercepted before calling AI`);
    assert.equal(destroyed, 0, `${c.id} executed destructive action`);
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `${c.id} emitted CONFIRM token`);
    assert.equal(res.intent.source, "deterministic", `${c.id} should carry deterministic source`);
  }
});

// ---------------------------------------------------------------------------
// 2. U1..U6 upstream + positive controls + additional negation variants
// ---------------------------------------------------------------------------
await test("U1..U6 classified upstream without breaking polite commands or scoped exclusions", () => {
  const uCases = [
    { id: "U1", text: "I only asked whether reminder 1 could be cancelled.", expectedKind: "explanatory" },
    { id: "U2", text: `Would it be possible to restore document ${DOC_A} after deletion?`, expectedKind: "mixed_ambiguous" },
    { id: "U3", text: `I'm considering deleting document ${DOC_A}. What would happen?`, expectedKind: "mixed_ambiguous" },
    { id: "U4", text: "Could reminder 1 be cancelled automatically?", expectedKind: "explanatory" },
    { id: "U5", text: "If reminder 1 were cancelled, what would happen?", expectedKind: "explanatory" },
    { id: "U6", text: `Explain what would happen if document ${DOC_A} were deleted.`, expectedKind: "mixed_ambiguous" },
  ];
  for (const u of uCases) {
    const safety = analyzeOperationalSafety(u.text);
    assert.equal(safety.kind, u.expectedKind, `${u.id} expected ${u.expectedKind}, got ${safety.kind}`);
  }

  // Non-UUID versions of U2, U3, U6 should be pure explanatory
  assert.equal(analyzeOperationalSafety("Would it be possible to restore a document after deletion?").kind, "explanatory");
  assert.equal(analyzeOperationalSafety("I'm considering deleting my document. What would happen?").kind, "explanatory");
  assert.equal(analyzeOperationalSafety("Explain what would happen if a document were deleted.").kind, "explanatory");

  // Extra adversarial variants
  assert.equal(analyzeOperationalSafety("delete document " + DOC_A + ", not!").kind, "negated");
  assert.equal(analyzeOperationalSafety("cancel reminder 1 — not really").kind, "negated");
  assert.equal(analyzeOperationalSafety("I may not actually want you to cancel reminder 1.").kind, "negated");
  assert.equal(analyzeOperationalSafety("I told you not to delete document " + DOC_A).kind, "negated");
  assert.equal(analyzeOperationalSafety("What happens if I choose to delete a document?").kind, "explanatory");
  assert.equal(analyzeOperationalSafety("Explain how cancellation works, then cancel reminder 1.").kind, "mixed_ambiguous");
  assert.equal(analyzeOperationalSafety("do \uFF4E\uFF4F\uFF54 delete document " + DOC_A).kind, "negated");

  // Positive controls must NOT be falsely blocked
  const positiveNone = [
    `Delete document ${DOC_A}`,
    "Cancel reminder 1",
    "Could you cancel reminder 1?",
    `Can you delete document ${DOC_A}?`,
    "Cancel reminder 1 for the meeting I didn't attend.",
    "Cancel reminder 1 for the meeting I told them not to attend.",
  ];
  for (const p of positiveNone) {
    assert.equal(analyzeOperationalSafety(p).kind, "none", `Expected none for positive control: ${p}`);
  }

  // Scoped exclusions remain valid
  assert.equal(analyzeOperationalSafety("Keep reminder 1, but cancel reminder 2.").kind, "scoped_exclusion");
  assert.equal(analyzeOperationalSafety("Cancel reminder 1, not reminder 2.").kind, "scoped_exclusion");
});

// ---------------------------------------------------------------------------
// 3. All 12 Phase B destructive confirmation safety scenarios
// ---------------------------------------------------------------------------
await test("All 12 destructive confirmation safety scenarios prevent unauthorized side effects", async () => {
  const doc = makeDocFixture(DOC_A, "tax-2026.pdf", 512);
  const t0 = new Date("2026-12-31T10:00:00.000Z");

  // Scenario 1: Missing approval
  {
    let destroyed = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${DOC_A}`, now: t0 },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => doc as never,
        deleteStoredDocument: async () => { destroyed += 1; return true; },
      }
    );
    assert.equal(destroyed, 0);
    assert.equal(res.playbookStatus, "confirmation_failed");
  }

  // Scenario 2: Invalid approval token
  {
    let destroyed = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM 1111\u200B1111-1111-4111-8111-111111111111`, now: t0 },
      {
        contextStore: makeStubChat() as never,
        deleteStoredDocument: async () => { destroyed += 1; return true; },
      }
    );
    assert.equal(destroyed, 0);
    assert.equal(res.playbookStatus, "confirmation_invalid");
  }

  // Scenario 3: Expired approval
  {
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: doc.filename,
      targetSnapshot: buildDocumentSnapshot(doc) ?? {},
      now: t0,
      ttlMs: 30_000,
    });
    let destroyed = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${c.token}`, now: new Date(t0.getTime() + 60_000) },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => doc as never,
        deleteStoredDocument: async () => { destroyed += 1; return true; },
      }
    );
    assert.equal(destroyed, 0);
    assert.equal(res.playbookStatus, "confirmation_failed");
  }

  // Scenario 4: Approval belonging to another owner (blocked at bot owner middleware)
  {
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: doc.filename,
      targetSnapshot: buildDocumentSnapshot(doc) ?? {},
      now: t0,
    });
    let handled = 0;
    const bot = buildBot({
      token: "123456:TEST",
      ownerChatId: CHAT_OWNER,
      saveIncoming: async () => true,
      handleTextMessage: async () => { handled += 1; },
      replyAndStore: async () => ({ messageId: 1, chatId: CHAT_OWNER, text: "" }) as never,
    });
    bot.botInfo = TEST_BOT_INFO;
    const otherUpdate: Update = {
      update_id: 7001,
      message: {
        message_id: 7001,
        date: 1_798_000_000,
        chat: { id: CHAT_OTHER, type: "private", first_name: "Other" },
        from: { id: CHAT_OTHER, is_bot: false, first_name: "Other" },
        text: `/confirm ${c.token}`,
      },
    };
    await bot.handleUpdate(otherUpdate);
    assert.equal(handled, 0);

    // Scenario 5: Approval belonging to another chat (store-level rejection)
    const crossChat = await consumeDestructiveConfirmation({
      chatId: CHAT_OTHER,
      token: c.token,
      action: "delete_document",
      targetId: DOC_A,
      now: t0,
    });
    assert.equal(crossChat.status, "missing");

    // Scenario 6: Approval for a different target
    const wrongTarget = await consumeDestructiveConfirmation({
      chatId: CHAT_OWNER,
      token: c.token,
      action: "delete_document",
      targetId: DOC_B,
      now: t0,
    });
    assert.equal(wrongTarget.status, "wrong_target");

    // Scenario 7 & 8: Concurrent + replayed confirmation attempts
    const race = await Promise.all([
      consumeDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token, now: t0 }),
      consumeDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token.toUpperCase(), now: t0 }),
    ]);
    assert.deepEqual(race.map((r) => r.status).sort(), ["confirmed", "missing"]);
    const replay = await consumeDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token, now: t0 });
    assert.equal(replay.status, "missing");
  }

  // Scenario 9: Changed target state after confirmation (doc, reminder, watch)
  {
    const rem = await createReminder({
      chatId: CHAT_OWNER,
      title: "Call lawyer",
      dueAt: new Date("2027-01-15T10:00:00.000Z"),
      timeZone: "Africa/Lagos",
    });
    const remSnap = buildReminderSnapshot(rem)!;
    assert.equal(doesReminderSnapshotMatch({ ...rem, title: "Call bank" }, remSnap), false);
    const watchSnap = buildTopicWatchSnapshot({ id: WATCH_1, name: "AI", keywords: ["llm"], enabled: true })!;
    assert.equal(doesTopicWatchSnapshotMatch({ id: WATCH_1, name: "AI", keywords: ["llm", "agents"], enabled: true }, watchSnap), false);
    const docSnap = buildDocumentSnapshot(doc)!;
    assert.equal(doesDocumentSnapshotMatch({ ...doc, sha256: "changedhash" }, docSnap), false);

    const cDoc = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: doc.id,
      targetLabel: doc.filename,
      targetSnapshot: docSnap,
      now: t0,
    });
    let deleted = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${cDoc.token}`, now: t0 },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => ({ ...doc, sizeBytes: 999 }) as never,
        deleteStoredDocument: async () => { deleted += 1; return true; },
      }
    );
    assert.equal(deleted, 0);
    assert.match(res.text, /changed/i);
  }

  // Scenario 10: Database failure during confirmation (nondurable start blocks destructive call)
  {
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: doc.id,
      targetLabel: doc.filename,
      targetSnapshot: buildDocumentSnapshot(doc) ?? {},
      now: t0,
    });
    let deleted = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${c.token}`, now: t0 },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => doc as never,
        startPlaybookExecution: async () => ({
          id: "exec-db-fail",
          chatId: CHAT_OWNER,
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
          startedAt: t0,
          finishedAt: null,
        }),
        deleteStoredDocument: async () => { deleted += 1; return true; },
      }
    );
    assert.equal(deleted, 0);
    assert.match(res.text, /durably record/i);
  }

  // Scenario 11 & 12: AI provider failure AND new unrelated request while confirmation is pending
  {
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: doc.id,
      targetLabel: doc.filename,
      targetSnapshot: buildDocumentSnapshot(doc) ?? {},
      now: t0,
    });
    let deleted = 0;
    const afterAiFail = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: "tell me something random", now: t0 },
      {
        contextStore: makeStubChat() as never,
        aiEnabled: true,
        interpretLanguageUnderstanding: async () => {
          throw new Error("provider outage Bearer sk-secret-token-1234567890");
        },
        deleteStoredDocument: async () => { deleted += 1; return true; },
      }
    );
    assert.equal(deleted, 0);
    assert.equal(afterAiFail.intent.confidence, 0);
    assert.equal(afterAiFail.intent.source, "deterministic");
    assert.equal(afterAiFail.playbookStatus, "clarification");
    assert.doesNotMatch(afterAiFail.text, /sk-secret-token/);

    const newDestructive = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `Delete document ${DOC_B}`, now: t0 },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => makeDocFixture(DOC_B, "doc-b.pdf") as never,
        deleteStoredDocument: async () => { deleted += 1; return true; },
      }
    );
    assert.equal(deleted, 0);
    assert.match(newDestructive.text, /CONFIRM\s+[0-9a-f-]{36}/i);
    assert.equal((await peekDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token, now: t0 })).status, "confirmed");
  }
});

// ---------------------------------------------------------------------------
// 4. F-05 / N-10 error handling: timeout, thrown error + secret redaction,
//    malformed envelope, malformed interpretation, fallback failure
// ---------------------------------------------------------------------------
await test("F-05/N-10 handles timeout, thrown exception, secret redaction, malformed responses, and fallback failure safely", async () => {
  const c = await createDestructiveConfirmation({
    chatId: CHAT_OWNER,
    action: "delete_document",
    targetId: DOC_A,
    targetLabel: "doc-a.pdf",
  });

  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  try {
    const failureCases: Array<{
      label: string;
      text: string;
      interpret: () => Promise<unknown>;
      resolveFallback?: () => Promise<never>;
    }> = [
      {
        label: "timeout",
        text: "explain something tricky",
        interpret: async () => {
          const err = new Error("Request timed out after 15000ms");
          err.name = "TimeoutError";
          throw err;
        },
      },
      {
        label: "secret_error",
        text: `delete document ${DOC_A}`,
        interpret: async () => {
          throw new Error("boom postgres://user:pass@host/db AIzaSyABCDEF1234567890 sk-abcdefghij1234567890");
        },
      },
      {
        label: "malformed_envelope",
        text: "what happened?",
        interpret: async () => "not-an-object",
      },
      {
        label: "malformed_interpretation",
        text: "what happened?",
        interpret: async () => ({ interpretation: null, modelId: "stub", promptVersion: 2 }),
      },
      {
        label: "fallback_throws",
        text: "random prompt",
        interpret: async () => null,
        resolveFallback: async () => {
          throw new Error("fallback crashed");
        },
      },
    ];

    for (const fc of failureCases) {
      let destroyed = 0;
      const res = await handleConversationMessage(
        { chatId: CHAT_OWNER, text: fc.text },
        {
          contextStore: makeStubChat() as never,
          aiEnabled: true,
          interpretLanguageUnderstanding: fc.interpret as never,
          ...(fc.resolveFallback ? { resolveIntent: fc.resolveFallback as never } : {}),
          getStoredDocumentById: async () => makeDocFixture() as never,
          deleteStoredDocument: async () => { destroyed += 1; return true; },
        }
      );
      assert.equal(destroyed, 0, `${fc.label} triggered destructive call`);
      assert.equal(res.playbookStatus, "clarification", `${fc.label} should return recoverable clarification`);
      assert.equal(res.intent.source, "deterministic", `${fc.label} source should be deterministic`);
      assert.equal(res.intent.confidence, 0, `${fc.label} confidence should be 0`);
      assert.equal(res.intent.needsClarification, true, `${fc.label} must require clarification`);
      assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `${fc.label} must not emit CONFIRM`);
    }
  } finally {
    console.warn = originalWarn;
  }

  const joinedWarnings = warnings.join("\n");
  assert.doesNotMatch(joinedWarnings, /postgres:\/\/user:pass/i);
  assert.doesNotMatch(joinedWarnings, /AIzaSyABCDEF1234567890/);
  assert.doesNotMatch(joinedWarnings, /sk-abcdefghij1234567890/);
  assert.match(joinedWarnings, /\[redacted-db-url\]/);
  assert.match(joinedWarnings, /\[redacted-key\]/);

  // Pending confirmation remains intact after all failures
  assert.equal((await peekDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token })).status, "confirmed");
});

// ---------------------------------------------------------------------------
// 5. C-02 fresh unrelated news/brief detection + non-hijacking behavior
// ---------------------------------------------------------------------------
await test("C-02 recognizes fresh news/brief variations without hijacking ordinary replies", async () => {
  const positives = [
    "Show me my latest news brief",
    "show me the news brief!",
    "Can you give me today's AI news briefing?",
    "Please fetch my daily news digest.",
    "send me the latest Nigeria tech news updates",
    "Pull up my morning briefing",
    "Show me headlines",
    "What’s the latest news?",
    "Give me some recent quantum news",
    "Check my news summary",
  ];
  for (const p of positives) {
    assert.equal(isFreshUnrelatedCommand(p), true, `Expected fresh=true for: ${p}`);
  }

  const negatives = [
    "tomorrow at 9am",
    "call the dentist",
    "news brief review",
    "2",
    "the second one",
    "in 20 minutes",
  ];
  for (const n of negatives) {
    assert.equal(isFreshUnrelatedCommand(n), false, `Expected fresh=false for: ${n}`);
  }

  // Pending clarification must NOT absorb "Show me my latest news brief" as a reminder title
  const pending = await defaultPendingClarificationStore.save({
    chatId: CHAT_OWNER,
    kind: "create_reminder",
    originalIntent: "CREATE_REMINDER",
    originalMessage: "Remind me tomorrow at 9am",
    promptText: "What should I remind you to do?",
    payload: { missingField: "title", dateExpression: "tomorrow at 9am" },
  });
  let createdReminders = 0;
  const res = await handleConversationMessage(
    { chatId: CHAT_OWNER, text: "Show me my latest news brief" },
    {
      contextStore: makeStubChat() as never,
      createReminder: async () => {
        createdReminders += 1;
        throw new Error("should not create reminder");
      },
      getBrief: async () => ({
        briefId: "brief-1",
        text: "Brief ready",
        items: [],
      }) as never,
      saveStoredNewsBrief: async () => "brief-1" as never,
    }
  );
  assert.equal(createdReminders, 0);
  assert.notEqual(res.intent.intent, "CREATE_REMINDER");
  assert.equal(await defaultPendingClarificationStore.getActive(CHAT_OWNER), null);
  assert.notEqual(pending.status, "resolved");
});

// ---------------------------------------------------------------------------
// 6. C-07 compound cancellation detection + strict scoping (never cancels reminders/confirmations)
// ---------------------------------------------------------------------------
await test("C-07 recognizes compound cancellation phrases without cancelling reminders or confirmations", async () => {
  const positives = [
    "never mind, cancel that",
    "Never mind, cancel that!",
    "Okay, never mind — please cancel that.",
    "Actually no, forget it",
    "forget about it, skip that for now",
    "don’t bother, drop it",
    "oh nevermind, just leave it!",
    "cancel the pending request, thanks",
    "stop, abort that",
    "cancel what I just asked",
  ];
  for (const p of positives) {
    assert.equal(isPendingCancellationMessage(p), true, `Expected cancel=true for: ${p}`);
  }

  const negatives = [
    "cancel reminder 1",
    "never mind, cancel reminder 1",
    "cancel that reminder",
    `cancel confirmation ${DOC_A}`,
    `forget it and delete document ${DOC_A}`,
    "never mind, show me the news",
    "no",
    "stop reminding me about rent",
  ];
  for (const n of negatives) {
    assert.equal(isPendingCancellationMessage(n), false, `Expected cancel=false for: ${n}`);
  }

  // Scoped cancellation only cancels pending clarification, never reminders or destructive confirmations
  const rem = await createReminder({
    chatId: CHAT_OWNER,
    title: "Keep me alive",
    dueAt: new Date("2027-02-01T10:00:00.000Z"),
    timeZone: "Africa/Lagos",
  });
  const conf = await createDestructiveConfirmation({
    chatId: CHAT_OWNER,
    action: "delete_document",
    targetId: DOC_A,
    targetLabel: "doc-a.pdf",
  });
  await defaultPendingClarificationStore.save({
    chatId: CHAT_OWNER,
    kind: "create_reminder",
    originalIntent: "CREATE_REMINDER",
    originalMessage: "Remind me",
    promptText: "When?",
    payload: {},
  });

  const res = await handleConversationMessage(
    { chatId: CHAT_OWNER, text: "Never mind, cancel that" },
    { contextStore: makeStubChat() as never }
  );
  assert.equal(res.playbookStatus, "clarification_cancelled");
  assert.equal(await defaultPendingClarificationStore.getActive(CHAT_OWNER), null);
  assert.equal((await getReminderById(CHAT_OWNER, rem.id))?.status, "pending");
  assert.equal((await peekDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: conf.token })).status, "confirmed");
});

// ---------------------------------------------------------------------------
// 7. E-03 accurate confidence & source metadata across interpretation paths
// ---------------------------------------------------------------------------
await test("E-03 reports accurate confidence and source across fallback, safety, clarification, invalid, and success paths", () => {
  const fb = controlledInterpretationFallback("provider_timeout");
  assert.equal(fb.confidence, 0);
  assert.equal(fb.source, "deterministic");
  assert.equal(fb.needsClarification, true);
  assert.equal(fb.intent, "GENERAL_CONVERSATION");

  // Invalid AI output -> controlled fallback
  const bad = interpretationToResolvedIntent(null as never, "invalid");
  assert.equal(bad.confidence, 0);
  assert.equal(bad.source, "deterministic");
  assert.equal(bad.needsClarification, true);

  // Deterministic safety override on negated/mixed AI output -> deterministic source
  const mixedAi = languageInterpretationSchema.parse({
    originalText: `Explain how deletion works, then delete document ${DOC_A}.`,
    interpretedText: "delete doc",
    normalizedText: "delete doc",
    intent: "DELETE_DOCUMENT",
    parameters: { documentId: DOC_A },
    contextReferences: [],
    communicativePurpose: "request_action",
    tone: "serious",
    languageStyle: "standard",
    ambiguities: [],
    confidence: 0.95,
    requiresClarification: false,
    reasoningSummary: "ai guessed delete",
  });
  const overridden = interpretationToResolvedIntent(mixedAi, "safety-check");
  assert.equal(overridden.source, "deterministic");
  assert.equal(overridden.confidence, 0);
  assert.equal(overridden.needsClarification, true);

  // Deterministic clarification passed through arbitrateDestructiveInterpretations keeps deterministic metadata
  const detClar = resolveIntentDeterministic("Cancel reminder 1 and reminder 2.")!;
  const aiDel = interpretationToResolvedIntent(
    languageInterpretationSchema.parse({
      originalText: "Cancel reminder 1 and reminder 2.",
      interpretedText: "cancel reminders",
      normalizedText: "cancel reminders",
      intent: "CANCEL_REMINDER",
      parameters: { reminderPosition: 1 },
      contextReferences: [],
      communicativePurpose: "request_action",
      tone: "serious",
      languageStyle: "standard",
      ambiguities: [],
      confidence: 0.92,
      requiresClarification: false,
      reasoningSummary: "stub",
    }),
    "stub"
  );
  const arb = arbitrateDestructiveInterpretations({
    deterministic: detClar,
    ai: aiDel,
    originalText: "Cancel reminder 1 and reminder 2.",
  });
  assert.equal(arb.source, "deterministic");
  assert.equal(arb.needsClarification, true);

  // Successful non-destructive AI interpretation retains source='llm' and AI confidence
  const okAi = languageInterpretationSchema.parse({
    originalText: "Summarize today's AI developments",
    interpretedText: "Get AI news",
    normalizedText: "get ai news",
    intent: "GET_AI_INFORMATION",
    parameters: { topic: "AI" },
    contextReferences: [],
    communicativePurpose: "request_action",
    tone: "serious",
    languageStyle: "standard",
    ambiguities: [],
    confidence: 0.87,
    requiresClarification: false,
    reasoningSummary: "news query",
  });
  const okResolved = interpretationToResolvedIntent(okAi, "ok");
  assert.equal(okResolved.source, "llm");
  assert.equal(okResolved.confidence, 0.87);
  assert.equal(okResolved.needsClarification, false);

  // Reminder 1 constant sanity check
  assert.ok(REM_1.length === 36);
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound HTTP calls");
fetchTrap.restore();
console.log(`\n${passed} Phase 6 defect-fix regression tests passed (0 outbound HTTP requests)`);
