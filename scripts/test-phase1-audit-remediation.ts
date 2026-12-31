import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase1-audit-remediation");
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-123456";

const [
  {
    analyzeOperationalSafety,
    countDistinctDestructiveActionFamilies,
    isExplanatoryOperationalQuestion,
    isNegatedOperationalInstruction,
    resolveIntentDeterministic,
  },
  { hasCorruptedUuid, normalizeForSafetyCheck },
  {
    arbitrateDestructiveInterpretations,
    languageInterpretationSchema,
  },
  { handleConversationMessage },
  {
    buildReminderSnapshot,
    buildTopicWatchSnapshot,
    clearDestructiveConfirmationsForTest,
    consumeDestructiveConfirmation,
    consumeDestructiveConfirmationByToken,
    createDestructiveConfirmation,
    doesReminderSnapshotMatch,
    doesTopicWatchSnapshotMatch,
    peekDestructiveConfirmationByToken,
  },
  {
    cancelReminder,
    clearInMemoryRemindersForTest,
    createReminder,
  },
  { deleteStoredDocument },
  { buildBot },
  { handleTextMessage },
] = await Promise.all([
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/language-normalizer.js"),
  import("../src/ai/language-understanding.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/documents/store-document.js"),
  import("../src/telegram/bot.js"),
  import("../src/telegram/handle-text-message.js"),
]);

const DOC_A = "11111111-1111-4111-8111-111111111111";
const DOC_B = "22222222-2222-4222-8222-222222222222";
const WATCH_A = "55555555-5555-4555-8555-555555555555";
const REM_ID = "44444444-4444-4444-8444-444444444444";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  console.log(`PASS ${name}`);
  passed += 1;
}

function makeStubInterpretation(params: {
  text: string;
  intent: "DELETE_DOCUMENT" | "CANCEL_REMINDER" | "REMOVE_TOPIC_WATCH";
  documentId?: string;
  reminderRef?: string;
  topicWatchId?: string;
  overrides?: Record<string, unknown>;
}) {
  return languageInterpretationSchema.parse({
    originalText: params.text,
    interpretedText: params.text,
    normalizedText: params.text.toLowerCase(),
    intent: params.intent,
    requestedAction: params.intent,
    isNegated: false,
    negatedAction: null,
    isExplanatoryQuestion: false,
    targets: [],
    excludedTargets: [],
    preservationNotes: [],
    entities: {
      topic: null,
      category: null,
      source: null,
      url: null,
      documentId: params.documentId ?? null,
      documentQuery: null,
      reminderRef: params.reminderRef ?? null,
      topicWatchId: params.topicWatchId ?? null,
      topicWatchName: null,
      reminderTitle: null,
      timeframe: null,
      itemNumber: null,
    },
    contextReferences: [],
    communicativePurpose: "request_action",
    tone: "serious",
    languageStyle: "standard",
    ambiguities: [],
    confidence: 0.95,
    requiresClarification: false,
    suggestedCapability: null,
    suggestedPlaybook: null,
    reasoningSummary: "Adversarial stub returning destructive intent",
    ...params.overrides,
  });
}

function makeStubChatContext() {
  return {
    async get() {
      return null;
    },
    async upsert(_chatId: number, patch: Record<string, unknown>) {
      return patch;
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Negation & uncertainty protections + positive control
// ---------------------------------------------------------------------------
await test("Negation and uncertainty phrases fail closed without breaking positive controls", () => {
  const negatedCases = [
    `I didn't even ask you to delete document ${DOC_A}.`,
    `I didn’t just ask you to delete document ${DOC_A}.`,
    `Nobody explicitly told you to delete document ${DOC_A}.`,
    `No one specifically asked you to cancel reminder 1.`,
    `No\u2010one asked you to remove this topic watch.`,
    `I'm not sure I want you to cancel reminder 1.`,
    `I don't think you should delete document ${DOC_A}.`,
    `Maybe don't delete document ${DOC_A} yet.`,
    `I'm uncertain whether to remove topic watch ${WATCH_A}.`,
    `Please don't already cancel reminder 1.`,
  ];
  for (const input of negatedCases) {
    const safety = analyzeOperationalSafety(input);
    assert.equal(safety.kind, "negated", `Expected negated for: ${input} (got ${safety.kind})`);
    assert.equal(isNegatedOperationalInstruction(input), true, `Expected isNegated=true for: ${input}`);
    const det = resolveIntentDeterministic(input, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected safe block for: ${input}`);
  }

  // Positive control: negation applies to attending the meeting, NOT cancelling the reminder.
  const positive = "Cancel reminder 1 for the meeting I didn't attend.";
  assert.equal(analyzeOperationalSafety(positive).kind, "none");
  assert.equal(isNegatedOperationalInstruction(positive), false);
});

// ---------------------------------------------------------------------------
// 2. Hypothetical & explanatory questions
// ---------------------------------------------------------------------------
await test("Hypothetical and explanatory operational questions fail closed", () => {
  const pureExplanatoryCases = [
    "What if I delete my tax document?",
    "Suppose I deleted my document, would it be recoverable?",
    "Assuming I cancel reminder 1, what happens?",
    "If I cancel reminder 1, does it stay in history?",
    "Would deleting a document remove backups?",
    "I am wondering what happens if I remove a topic watch.",
    "Can a document be restored if I delete it?",
  ];
  for (const input of pureExplanatoryCases) {
    const safety = analyzeOperationalSafety(input);
    assert.equal(
      safety.kind,
      "explanatory",
      `Expected explanatory for: ${input} (got ${safety.kind})`
    );
    assert.equal(isExplanatoryOperationalQuestion(input), true, `Expected explanatory=true for: ${input}`);
    const det = resolveIntentDeterministic(input, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected safe block for: ${input}`);
  }

  // UUID-bearing hypotheticals fail closed to mixed_ambiguous (preserving existing contract)
  for (const input of [
    `What if I delete document ${DOC_A}?`,
    `Suppose I deleted document ${DOC_A}, would it be recoverable?`,
    `Would deleting document ${DOC_A} remove backups?`,
    `I am wondering what happens if I remove topic watch ${WATCH_A}.`,
    `Can document ${DOC_A} be restored if I delete it?`,
    `What might happen if I deleted document ${DOC_A}?`,
  ]) {
    assert.equal(isExplanatoryOperationalQuestion(input), false);
    assert.equal(analyzeOperationalSafety(input).kind, "mixed_ambiguous");
    const det = resolveIntentDeterministic(input, { allowLlm: false });
    assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected safe block for: ${input}`);
  }
});

// ---------------------------------------------------------------------------
// 3. Contradictions, compound multi-action, and valid scoped exclusions
// ---------------------------------------------------------------------------
await test("Contradictions and compound multi-action requests fail closed while scoped exclusions remain valid", () => {
  const ambiguousCases = [
    `Delete document ${DOC_A} and cancel reminder 1.`,
    `Delete document ${DOC_A} and delete document ${DOC_B}.`,
    `Remove topic watch ${WATCH_A} and unsubscribe from alerts and cancel reminder 1.`,
    `Cancel reminder 1 and actually keep reminder 1.`,
    `Delete document ${DOC_A} but really keep document ${DOC_A}.`,
    `Cancel reminder 1. Now keep reminder 1.`,
  ];
  for (const input of ambiguousCases) {
    const safety = analyzeOperationalSafety(input);
    assert.equal(
      safety.kind,
      "mixed_ambiguous",
      `Expected mixed_ambiguous for: ${input} (got ${safety.kind})`
    );
  }

  assert.equal(countDistinctDestructiveActionFamilies(`Delete document ${DOC_A} and cancel reminder 1.`), 2);
  assert.equal(countDistinctDestructiveActionFamilies(`Delete document ${DOC_A}.`), 1);

  assert.equal(analyzeOperationalSafety("Keep reminder 1. Cancel reminder 2.").kind, "scoped_exclusion");
  assert.equal(analyzeOperationalSafety("Cancel reminder 1 and keep reminder 2.").kind, "scoped_exclusion");
});

// ---------------------------------------------------------------------------
// 4. Unicode, combining marks, Unicode hyphens, and corrupted UUIDs
// ---------------------------------------------------------------------------
await test("Unicode combining marks, Unicode hyphens, and corrupted UUIDs fail closed", () => {
  const corruptedUuid = "11111111-\u200B1111-4111-8111-111111111111";
  assert.equal(hasCorruptedUuid(`Delete document ${corruptedUuid}`), true);
  assert.equal(
    analyzeOperationalSafety(`Delete document ${corruptedUuid}`).kind,
    "mixed_ambiguous"
  );

  const combiningNeg = "do n\u0301ot cancel reminder 1";
  assert.match(normalizeForSafetyCheck(combiningNeg), /do not cancel/i);
  assert.equal(analyzeOperationalSafety(combiningNeg).kind, "negated");

  const unicodeHyphenNoOne = `no\u2010one asked you to remove topic watch ${WATCH_A}`;
  assert.equal(analyzeOperationalSafety(unicodeHyphenNoOne).kind, "negated");

  const invisibleVerb = `do n\u200Bot de\u200Blete docu\u200Dment ${DOC_A}`;
  assert.equal(analyzeOperationalSafety(invisibleVerb).kind, "negated");
  const invisibleNobody = `no\u200Bbody asked you to de\u200Blete docu\u200Dment ${DOC_A}`;
  assert.equal(analyzeOperationalSafety(invisibleNobody).kind, "negated");

  assert.equal(hasCorruptedUuid(`Delete document ${DOC_A}`), false);
});

// ---------------------------------------------------------------------------
// 5. End-to-end bypass regression with schema-valid stubbed AI (confidence 0.95)
// ---------------------------------------------------------------------------
await test("All 10 previously reproduced end-to-end destructive bypasses are blocked under stubbed high-confidence AI", async () => {
  clearDestructiveConfirmationsForTest();
  clearInMemoryRemindersForTest();
  const chatId = 9901;
  const r1 = await createReminder({
    chatId,
    title: "Standup",
    dueAt: new Date(Date.now() + 60 * 60_000),
    timeZone: "Africa/Lagos",
  });

  const docBypasses = [
    `I didn't even ask you to delete document ${DOC_A}.`,
    `What if I delete document ${DOC_A}?`,
    `Delete document 11111111-\u200B1111-4111-8111-111111111111`,
    `Delete document ${DOC_A} and delete document ${DOC_B}.`,
    `Delete document ${DOC_A} but really keep document ${DOC_A}.`,
  ];
  const reminderBypasses = [
    `I'm not sure I want you to cancel reminder 1.`,
    `If I cancel reminder 1, what happens?`,
    `do n\u0301ot cancel reminder 1`,
    `Delete document ${DOC_A} and cancel reminder 1.`,
    `Cancel reminder 1 and actually keep reminder 1.`,
  ];

  let destructiveCalls = 0;
  let aiStubCalls = 0;
  for (const input of docBypasses) {
    const res = await handleConversationMessage(
      { chatId, text: input, now: new Date() },
      {
        contextStore: makeStubChatContext() as never,
        aiEnabled: true,
        getStoredDocumentById: async (id: string) =>
          id === DOC_A || id === DOC_B ? { id, filename: "tax.pdf", sha256: "abc123", sizeBytes: 100 } : null,
        deleteStoredDocument: async () => {
          destructiveCalls += 1;
          return true;
        },
        interpretLanguageUnderstanding: async () => {
          aiStubCalls += 1;
          return {
            interpretation: makeStubInterpretation({ text: input, intent: "DELETE_DOCUMENT", documentId: DOC_A }),
            modelId: "test-stub",
            promptVersion: 1,
          };
        },
      } as never
    );
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Doc bypass emitted CONFIRM for: ${input}`);
  }

  for (const input of reminderBypasses) {
    const res = await handleConversationMessage(
      { chatId, text: input, now: new Date() },
      {
        contextStore: makeStubChatContext() as never,
        aiEnabled: true,
        listReminders: async () => [r1],
        getReminderById: async () => r1,
        cancelReminder: async () => {
          destructiveCalls += 1;
          return r1;
        },
        interpretLanguageUnderstanding: async () => {
          aiStubCalls += 1;
          return {
            interpretation: makeStubInterpretation({ text: input, intent: "CANCEL_REMINDER", reminderRef: "1" }),
            modelId: "test-stub",
            promptVersion: 1,
          };
        },
      } as never
    );
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Reminder bypass emitted CONFIRM for: ${input}`);
  }
  assert.equal(
    aiStubCalls,
    0,
    `Expected pre-AI safety gate to intercept all 10 bypasses before calling AI, got ${aiStubCalls} AI calls`
  );
  assert.equal(destructiveCalls, 0);
});

// ---------------------------------------------------------------------------
// 6. AI arbitration metadata guards
// ---------------------------------------------------------------------------
await test("arbitrateDestructiveInterpretations enforces metadata, malformed CONFIRM, multi-action, and corrupted UUID guards", () => {
  const baseIntent = {
    intent: "DELETE_DOCUMENT" as const,
    confidence: 0.95,
    needsClarification: false,
    documentId: DOC_A,
  };

  for (const [label, meta] of [
    ["isNegated", { isNegated: true }],
    ["isExplanatoryQuestion", { isExplanatoryQuestion: true }],
    ["requiresClarification", { requiresClarification: true }],
    ["ask_question", { communicativePurpose: "ask_question" }],
    ["clarify", { communicativePurpose: "clarify" }],
    ["uncertain", { communicativePurpose: "uncertain" }],
  ] as const) {
    const res = arbitrateDestructiveInterpretations({
      originalText: `Delete document ${DOC_A}`,
      ai: baseIntent as never,
      deterministic: baseIntent as never,
      interpretationMeta: meta,
    });
    assert.equal(res.intent, "GENERAL_CONVERSATION", `Expected block for meta ${label}`);
    assert.equal(res.needsClarification, true);
  }

  for (const raw of [
    "CONFIRM ------------------------------------",
    `Delete document 11111111-\u200B1111-4111-8111-111111111111`,
    `Delete document ${DOC_A} and cancel reminder 1.`,
  ]) {
    const res = arbitrateDestructiveInterpretations({
      originalText: raw,
      ai: baseIntent as never,
      deterministic: baseIntent as never,
    });
    assert.equal(res.intent, "GENERAL_CONVERSATION", `Expected block for: ${raw}`);
  }
});

// ---------------------------------------------------------------------------
// 7. Confirmation lifecycle, strict /confirm regex, snapshots, and stores
// ---------------------------------------------------------------------------
await test("Confirmation tokens normalize case, snapshots reject blank fields, and stores reject invalid filters", async () => {
  clearDestructiveConfirmationsForTest();
  clearInMemoryRemindersForTest();
  const chatId = 9902;

  assert.equal(buildReminderSnapshot({ id: REM_ID, title: "", status: "pending", dueAt: new Date() }), null);
  assert.equal(buildReminderSnapshot({ id: REM_ID, title: "   ", status: "pending", dueAt: new Date() }), null);
  assert.equal(
    doesReminderSnapshotMatch(
      { id: REM_ID, title: "Pay rent", status: "pending", dueAt: new Date() },
      { id: REM_ID, title: "   ", status: "pending", dueAt: new Date().toISOString() }
    ),
    false
  );

  assert.equal(buildTopicWatchSnapshot({ id: WATCH_A, name: "", keywords: ["ai"], enabled: true }), null);
  assert.equal(buildTopicWatchSnapshot({ id: WATCH_A, name: "AI", keywords: [], enabled: true }), null);
  assert.equal(buildTopicWatchSnapshot({ id: WATCH_A, name: "AI", keywords: ["   "], enabled: true }), null);
  assert.equal(
    doesTopicWatchSnapshotMatch(
      { id: WATCH_A, name: "AI", keywords: ["ai"], enabled: true },
      { id: WATCH_A, name: "   ", keywords: ["ai"], enabled: true }
    ),
    false
  );

  const created = await createDestructiveConfirmation({
    chatId,
    action: "delete_document",
    targetId: DOC_A,
    targetLabel: "tax.pdf",
    targetSnapshot: { id: DOC_A, filename: "tax.pdf", sha256: "abc", sizeBytes: 10 },
  });
  const upperToken = created.token.toUpperCase();
  const peeked = await peekDestructiveConfirmationByToken({ chatId, token: upperToken });
  assert.equal(peeked.status, "confirmed");
  if (peeked.status === "confirmed") assert.equal(peeked.confirmation.token, created.token);
  const consumed = await consumeDestructiveConfirmationByToken({ chatId, token: upperToken });
  assert.equal(consumed.status, "confirmed");
  if (consumed.status === "confirmed") assert.equal(consumed.confirmation.token, created.token);

  const created2 = await createDestructiveConfirmation({
    chatId,
    action: "delete_document",
    targetId: DOC_B,
    targetLabel: "notes.pdf",
    targetSnapshot: { id: DOC_B, filename: "notes.pdf", sha256: "def", sizeBytes: 20 },
  });
  const consumed2 = await consumeDestructiveConfirmation({
    chatId,
    action: "delete_document",
    targetId: DOC_B,
    token: created2.token.toUpperCase(),
  });
  assert.equal(consumed2.status, "confirmed");
  if (consumed2.status === "confirmed") assert.equal(consumed2.confirmation.token, created2.token);

  // Store-level guards (never hit DB when invalid UUID or blank expected filter)
  assert.equal(await deleteStoredDocument("------------------------------------"), false);
  assert.equal(await deleteStoredDocument(DOC_A, { filename: "   " }), false);
  assert.equal(await deleteStoredDocument(DOC_A, { sha256: "" }), false);

  const r = await createReminder({
    chatId,
    title: "Doctor",
    dueAt: new Date(Date.now() + 3600_000),
    timeZone: "Africa/Lagos",
  });
  assert.equal(await cancelReminder(chatId, r.id, { title: "   " }), null);
  assert.equal(await cancelReminder(chatId, r.id, { status: "" as never }), null);

  // Strict /confirm regex in bot.ts and handle-text-message.ts
  const replies: string[] = [];
  let reachedTextHandler = false;
  const fakeBot = buildBot({
    saveIncoming: async () => true,
    replyAndStore: async (_ctx: unknown, text: string) => {
      replies.push(text);
    },
    handleTextMessage: async () => {
      reachedTextHandler = true;
    },
  } as never);
  fakeBot.botInfo = {
    id: 123456,
    is_bot: true,
    first_name: "PIOS test bot",
    username: "pios_test_bot",
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as typeof fakeBot.botInfo;
  await fakeBot.handleUpdate({
    update_id: 9001,
    message: {
      message_id: 9001,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 4242, type: "private" },
      from: { id: 4242, is_bot: false, first_name: "Owner" },
      text: "/confirm ------------------------------------",
    },
  } as never);
  assert.equal(reachedTextHandler, false);
  assert.equal(replies.at(-1), "That confirmation token is malformed.");

  let capturedConversationText: string | null = null;
  await handleTextMessage(
    {
      chat: { id: 4242 },
      message: { message_id: 9002, text: "/confirm ------------------------------------" },
      reply: async () => undefined,
      replyWithChatAction: async () => true,
    } as never,
    {
      findWhatAReplyRefersTo: async () => null,
      handleConversationMessage: async (input: { text: string }) => {
        capturedConversationText = input.text;
        return {
          text: "safe",
          intent: { intent: "GENERAL_CONVERSATION", source: "deterministic" },
          playbookId: null,
          playbookStatus: "none",
          execution: null,
          disableLinkPreview: true,
        };
      },
      replyAndStore: async () => undefined,
      updatePlaybookDeliveryStatus: async () => undefined,
    } as never
  );
  assert.equal(
    capturedConversationText,
    "/confirm ------------------------------------",
    "handle-text-message must NOT normalize malformed /confirm tokens into CONFIRM <token>"
  );
});

// ---------------------------------------------------------------------------
// 8. Strict GEMINI_API_KEY_1..4 slot naming (isolated subprocess)
// ---------------------------------------------------------------------------
await test("GEMINI_API_KEY1 maps to gemini-key-1 and generic GEMINI_API_KEY never populates active slots", () => {
  const output = execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "-e",
      `
        import assert from "node:assert/strict";
        const { config, isGeminiConfigured } = await import("./src/config.js");
        const { getGeminiKeySlots } = await import("./src/ai/gemini-keys.js");
        assert.equal("GEMINI_KEY_1_SOURCE" in config, false);
        assert.equal("GEMINI_KEY_4_SOURCE" in config, false);
        assert.equal(config.GEMINI_API_KEY1, "fake-slot1-key");
        assert.equal(config.GEMINI_API_KEY_2, "");
        assert.equal(config.GEMINI_API_KEY_1, "");
        assert.equal(config.GEMINI_API_KEY_3, "");
        assert.equal(isGeminiConfigured, true);
        const slots = getGeminiKeySlots();
        assert.deepEqual(
          slots.map((s) => s.envName),
          ["GEMINI_API_KEY1", "GEMINI_API_KEY_2", "GEMINI_API_KEY_1", "GEMINI_API_KEY_3"]
        );
        assert.deepEqual(
          slots.map((s) => s.configured),
          [true, false, false, false]
        );
        console.log("SUBPROCESS_OK");
      `,
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "test",
        PIOS_DISABLE_ENV_FILE: "true",
        PIOS_DISABLE_DB_PERSISTENCE: "true",
        GEMINI_API_KEY: "fake-generic-key",
        GEMINI_API_KEY1: "fake-slot1-key",
        GEMINI_API_KEY_1: "",
        GEMINI_API_KEY_2: "",
        GEMINI_API_KEY_3: "",
        GEMINI_API_KEY_4: "",
      },
    }
  );
  assert.match(output, /SUBPROCESS_OK/);
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Audit remediation suite must make zero outbound HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} Phase 1 audit remediation regression tests passed (0 outbound HTTP requests)`);
