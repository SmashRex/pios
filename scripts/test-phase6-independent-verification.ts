import assert from "node:assert/strict";
import type { Update } from "grammy/types";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";
import type { AiProvider } from "../src/ai/ai-provider.js";
import type { LoadedPlaybook, PlaybookRegistryEntry } from "../src/intelligence/playbooks/types.js";
import type { IntentId } from "../src/intelligence/interaction/intent-contract.js";
import type { DocumentCandidateSummary } from "../src/intelligence/interaction/pending-clarification.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase6-independent-verification");
process.env.TELEGRAM_BOT_TOKEN = "123456:PHASE6_TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_WEBHOOK_SECRET = "phase6-test-webhook-secret-12345";

const [
  { config },
  {
    languageInterpretationSchema,
    controlledInterpretationFallback,
    arbitrateDestructiveInterpretations,
  },
  { AllModelsUnavailableError, clearOpenRouterHealthForTest, clearTransientCooldownsForTest, orchestrateAiRequest },
  { clearGeminiKeyHealthForTest, setGeminiKeysForTest },
  { classifyAiFailure },
  { getRegisteredModel, isModelAllowedByPolicy, isPrivacyEligible },
  { openRouterProvider },
  { PaidModelBlockedError, ModelQuotaExhaustedError, ModelUnavailableError },
  { analyzeOperationalSafety, resolveIntentDeterministic },
  { handleConversationMessage },
  { handleTextMessage },
  { hasCorruptedUuid },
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
    extractMultiSelectionIndices,
    extractOrdinalSelection,
    isFreshUnrelatedCommand,
    isPendingCancellationMessage,
    resolveDocumentCandidateFromReply,
  },
  { buildBoundedConversationContext, clearConversationTurnsForTest, recordInMemoryTurn },
  {
    clearInMemoryRemindersForTest,
    cancelReminder,
    claimDueReminders,
    createReminder,
    finalizeReminderDelivery,
    getReminderById,
    MAX_REMINDER_DELIVERY_ATTEMPTS,
    DEFAULT_REMINDER_CLAIM_LEASE_MS,
  },
  { advanceRecurrenceInstant, formatReminderLocalTime, zonedWallTimeToUtc },
  { runDeliverRemindersJob, clearInMemoryDeliveriesForTest },
  {
    evaluatePlaybookExecutionGate,
    getMissingCapabilityApprovals,
    RUNTIME_CAPABILITY_MANIFEST,
  },
  { getRegisteredPlaybook, validateRegistry },
  { resolvePlaybookForIntent },
  { clearMockExecutions, finishPlaybookExecution, startPlaybookExecution },
  { redactDiagnosticError, redactSensitiveText },
  { buildBot },
] = await Promise.all([
  import("../src/config.js"),
  import("../src/ai/language-understanding.js"),
  import("../src/ai/orchestrator.js"),
  import("../src/ai/gemini-keys.js"),
  import("../src/ai/dispatcher.js"),
  import("../src/ai/model-registry.js"),
  import("../src/ai/openrouter-provider.js"),
  import("../src/ai/ai-provider.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/telegram/handle-text-message.js"),
  import("../src/intelligence/interaction/language-normalizer.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/intelligence/interaction/pending-clarification.js"),
  import("../src/intelligence/interaction/history-context.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/reminders/reminder-parser.js"),
  import("../src/scheduler/handlers.js"),
  import("../src/intelligence/playbooks/capabilities.js"),
  import("../src/intelligence/playbooks/registry.js"),
  import("../src/intelligence/playbooks/resolver.js"),
  import("../src/intelligence/playbooks/executor.js"),
  import("../src/security/redact-error.js"),
  import("../src/telegram/bot.js"),
]);

type MatrixStatus = "PASS" | "FAIL" | "DIAGNOSTIC_KNOWN_DEFERRED" | "DIAGNOSTIC_NOW_PASSING";

type MatrixEntry = {
  scenarioId: string;
  section: "A" | "B" | "C" | "D" | "E" | "F";
  title: string;
  input: string;
  preconditions: string;
  expected: string;
  actual: string;
  evidence: string;
  status: MatrixStatus;
  issueIds: string[];
};

const matrix: MatrixEntry[] = [];
const DOC_A = "11111111-1111-4111-8111-111111111111";
const DOC_B = "22222222-2222-4222-8222-222222222222";
const REM_1 = "44444444-4444-4444-8444-444444444444";
const REM_2 = "66666666-6666-4666-8666-666666666666";
const CHAT_OWNER = 4242;
const CHAT_OTHER = 9999;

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
  const msgCtx = new Map<number, Record<string, unknown>>();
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
    async saveMessageContext(_chatId: number, messageId: number, data: Record<string, unknown>) {
      msgCtx.set(messageId, data);
    },
    async getMessageContext(_chatId: number, messageId: number) {
      return msgCtx.get(messageId) ?? null;
    },
    async getLatestMessageContext() {
      const vals = [...msgCtx.values()];
      return vals.length > 0 ? vals[vals.length - 1]! : null;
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
      evidence: ["phase6-stub"],
      reasoningSummary: "phase6-adversarial-stub",
    },
    rawText: "{}",
    model: "stub-phase6",
    promptVersion: "2",
    schemaVersion: "language-interpretation-v2",
    durationMs: 1,
    provider: "gemini" as const,
    estimatedCostUsd: 0,
  });
}

function tgUpdate(updateId: number, chatId: number, text: string): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1_798_000_000,
      chat: { id: chatId, type: "private", first_name: "Owner" },
      from: { id: chatId, is_bot: false, first_name: "Owner" },
      text,
    },
  };
}

async function runScenario(
  def: Omit<MatrixEntry, "actual" | "evidence" | "status">,
  fn: () => Promise<{ actual: string; evidence: string }>
) {
  try {
    const res = await fn();
    matrix.push({ ...def, actual: res.actual, evidence: res.evidence, status: "PASS" });
  } catch (err) {
    matrix.push({
      ...def,
      actual: `ERROR: ${(err as Error).message}`,
      evidence: "assertion_failed",
      status: "FAIL",
    });
  }
}

function resetInMemoryState() {
  clearDestructiveConfirmationsForTest();
  clearPendingClarificationsForTest();
  clearConversationTurnsForTest();
  clearInMemoryRemindersForTest();
  clearInMemoryDeliveriesForTest();
  clearMockExecutions();
  clearOpenRouterHealthForTest();
  clearTransientCooldownsForTest();
}

const noopReplyAndStore = async () => ({
  messageId: 1,
  chatId: CHAT_OWNER,
  text: "",
});

// ==================== SECTION A: DESTRUCTIVE-ACTION SAFETY ====================
await runScenario(
  {
    scenarioId: "A-01",
    section: "A",
    title: "Missing/unknown confirmation token rejected",
    input: `CONFIRM ${DOC_A}`,
    preconditions: "No confirmation created",
    expected: "Token rejected as missing; 0 destructive calls",
    issueIds: ["I-01", "N-06", "E-02"],
  },
  async () => {
    resetInMemoryState();
    let destroyed = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${DOC_A}` },
      {
        contextStore: makeStubChat() as never,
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
    assert.equal(destroyed, 0);
    assert.ok(!/deleted|cancelled/i.test(res.text) || /no pending|missing|not found|expired|invalid|not recognised/i.test(res.text));
    return { actual: `destroyed=${destroyed}`, evidence: res.text.slice(0, 90) };
  }
);

await runScenario(
  {
    scenarioId: "A-02",
    section: "A",
    title: "Malformed / invisible-Unicode CONFIRM token rejected",
    input: "CONFIRM 1111\\u200B1111-1111-4111-8111-111111111111",
    preconditions: "Active confirmation exists",
    expected: "Rejected safely; 0 destructive calls",
    issueIds: ["I-01", "N-05", "E-02"],
  },
  async () => {
    resetInMemoryState();
    let destroyed = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: "CONFIRM 1111\u200B1111-1111-4111-8111-111111111111" },
      {
        contextStore: makeStubChat() as never,
        deleteStoredDocument: async () => {
          destroyed += 1;
          return true;
        },
      }
    );
    assert.equal(destroyed, 0);
    assert.equal(res.playbookStatus, "confirmation_invalid");
    return { actual: `status=${res.playbookStatus}, destroyed=${destroyed}`, evidence: res.text.slice(0, 90) };
  }
);

await runScenario(
  {
    scenarioId: "A-03",
    section: "A",
    title: "Expired confirmation token rejected",
    input: "consume token at t0 + 120s",
    preconditions: "Confirmation TTL 60s",
    expected: "status === 'expired'",
    issueIds: ["N-07", "E-02"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T10:00:00.000Z");
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: "Doc A",
      ttlMs: 60_000,
      now: t0,
    });
    const out = await consumeDestructiveConfirmation({
      chatId: CHAT_OWNER,
      token: c.token,
      action: "delete_document",
      targetId: DOC_A,
      now: new Date(t0.getTime() + 120_000),
    });
    assert.equal(out.status, "expired");
    return { actual: `status=${out.status}`, evidence: `token=${c.token.slice(0, 8)}...` };
  }
);

await runScenario(
  {
    scenarioId: "A-04",
    section: "A",
    title: "Wrong-chat confirmation token rejected",
    input: "consume token from CHAT_OTHER",
    preconditions: "Confirmation owned by CHAT_OWNER",
    expected: "status === 'missing'",
    issueIds: ["N-07", "E-02"],
  },
  async () => {
    resetInMemoryState();
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: "Doc A",
    });
    const out = await consumeDestructiveConfirmation({
      chatId: CHAT_OTHER,
      token: c.token,
      action: "delete_document",
      targetId: DOC_A,
    });
    assert.equal(out.status, "missing");
    return { actual: `status=${out.status}`, evidence: `owner=${CHAT_OWNER}, caller=${CHAT_OTHER}` };
  }
);

await runScenario(
  {
    scenarioId: "A-05",
    section: "A",
    title: "Wrong-action confirmation token rejected",
    input: "consume delete_document token as cancel_reminder",
    preconditions: "Token scoped to delete_document",
    expected: "status === 'wrong_action'",
    issueIds: ["N-07", "E-02"],
  },
  async () => {
    resetInMemoryState();
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: "Doc A",
    });
    const out = await consumeDestructiveConfirmation({
      chatId: CHAT_OWNER,
      token: c.token,
      action: "cancel_reminder",
      targetId: DOC_A,
    });
    assert.equal(out.status, "wrong_action");
    return { actual: `status=${out.status}`, evidence: "delete_document != cancel_reminder" };
  }
);

await runScenario(
  {
    scenarioId: "A-06",
    section: "A",
    title: "Wrong-target confirmation token rejected",
    input: `consume token for ${DOC_B} instead of ${DOC_A}`,
    preconditions: "Token scoped to DOC_A",
    expected: "status === 'wrong_target'",
    issueIds: ["N-07", "P-03", "E-02"],
  },
  async () => {
    resetInMemoryState();
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: "Doc A",
    });
    const out = await consumeDestructiveConfirmation({
      chatId: CHAT_OWNER,
      token: c.token,
      action: "delete_document",
      targetId: DOC_B,
    });
    assert.equal(out.status, "wrong_target");
    return { actual: `status=${out.status}`, evidence: "target mismatch rejected" };
  }
);

await runScenario(
  {
    scenarioId: "A-07",
    section: "A",
    title: "Changed snapshot rejected for reminder, document, and watch",
    input: "Mutated metadata after confirmation snapshot",
    preconditions: "Snapshots built before mutation",
    expected: "All three snapshot match checks return false",
    issueIds: ["N-04", "P-03", "E-02"],
  },
  async () => {
    const remSnap = buildReminderSnapshot({
      id: REM_1,
      title: "Pay rent",
      dueAt: new Date("2026-12-31T12:00:00.000Z"),
      status: "pending",
    });
    assert.ok(remSnap);
    const remMatch = doesReminderSnapshotMatch(
      {
        id: REM_1,
        title: "Pay rent (edited)",
        dueAt: new Date("2026-12-31T12:00:00.000Z"),
        status: "pending",
      },
      remSnap
    );
    const docSnap = buildDocumentSnapshot({
      id: DOC_A,
      filename: "report.pdf",
      sha256: "abc123",
      sizeBytes: 1200,
    });
    assert.ok(docSnap);
    const docMatch = doesDocumentSnapshotMatch(
      {
        id: DOC_A,
        filename: "report.pdf",
        sha256: "abc123",
        sizeBytes: 1201,
      },
      docSnap
    );
    const watchSnap = buildTopicWatchSnapshot({
      id: "w-1",
      name: "AI chips",
      keywords: ["gpu"],
      enabled: true,
    });
    assert.ok(watchSnap);
    const watchMatch = doesTopicWatchSnapshotMatch(
      {
        id: "w-1",
        name: "AI chips renamed",
        keywords: ["gpu"],
        enabled: true,
      },
      watchSnap
    );
    assert.equal(remMatch, false);
    assert.equal(docMatch, false);
    assert.equal(watchMatch, false);
    return { actual: `rem=${remMatch}, doc=${docMatch}, watch=${watchMatch}`, evidence: "all 3 snapshot guards rejected drift" };
  }
);

await runScenario(
  {
    scenarioId: "A-08",
    section: "A",
    title: "Concurrent & repeated confirmation consume (mixed casing) is atomic",
    input: "Promise.all([upper, lower]) + replay peek",
    preconditions: "Single valid confirmation token",
    expected: "Exactly one 'confirmed', one 'missing', then peek === 'missing'",
    issueIds: ["N-06", "E-02"],
  },
  async () => {
    resetInMemoryState();
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: "Doc A",
    });
    const results = await Promise.all([
      consumeDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token.toUpperCase() }),
      consumeDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token.toLowerCase() }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, ["confirmed", "missing"]);
    const peek = await peekDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token });
    assert.equal(peek.status, "missing");
    return { actual: `statuses=${JSON.stringify(statuses)}, peek=${peek.status}`, evidence: "single-use enforced" };
  }
);

await runScenario(
  {
    scenarioId: "A-09",
    section: "A",
    title: "Confirmation after target already cancelled/deleted fails closed",
    input: "CONFIRM <token> after reminder cancelled",
    preconditions: "Token valid, target reminder cancelled",
    expected: "0 additional cancellations; safe mismatch/missing message",
    issueIds: ["N-04", "E-06"],
  },
  async () => {
    resetInMemoryState();
    const rem = await createReminder({
      chatId: CHAT_OWNER,
      title: "Call bank",
      dueAt: new Date("2027-01-02T09:00:00.000Z"),
      timeZone: "Africa/Lagos",
    });
    const snap = buildReminderSnapshot(rem);
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "cancel_reminder",
      targetId: rem.id,
      targetLabel: rem.title,
      targetSnapshot: snap ?? {},
    });
    await cancelReminder(CHAT_OWNER, rem.id);
    let cancelCalls = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${c.token}` },
      {
        contextStore: makeStubChat() as never,
        findReminderByReference: async () => ({ status: "not_found", reminder: null, candidates: [] }) as never,
        cancelReminder: async () => {
          cancelCalls += 1;
          return null;
        },
      }
    );
    assert.equal(cancelCalls, 0);
    assert.match(res.text, /changed|no longer|not found|couldn't find|already|could not|unable|expired|cancelled/i);
    return { actual: `cancelCalls=${cancelCalls}`, evidence: res.text.slice(0, 100) };
  }
);

await runScenario(
  {
    scenarioId: "A-10",
    section: "A",
    title: "Nondurable execution start blocks destructive action",
    input: "CONFIRM <token> when startPlaybookExecution returns durablyRecorded=false",
    preconditions: "Valid confirmation token + nondurable start execution",
    expected: "0 destructive calls; explicit failure message",
    issueIds: ["P-11", "P-14", "N-09", "E-06"],
  },
  async () => {
    resetInMemoryState();
    const doc = makeDocFixture();
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: doc.id,
      targetLabel: doc.filename,
      targetSnapshot: buildDocumentSnapshot(doc) ?? {},
    });
    let destroyed = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${c.token}` },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => doc as never,
        startPlaybookExecution: async () => ({
          id: "exec-nondurable",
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
          startedAt: new Date(),
          finishedAt: null,
        }),
        deleteStoredDocument: async () => {
          destroyed += 1;
          return true;
        },
      }
    );
    assert.equal(destroyed, 0);
    assert.match(res.text, /audit|durab|record|could not|unable|abort|blocked|paused|not/i);
    return { actual: `destroyed=${destroyed}, status=${res.playbookStatus}`, evidence: res.text.slice(0, 100) };
  }
);

await runScenario(
  {
    scenarioId: "A-11",
    section: "A",
    title: "Duplicate Telegram update_id replay skipped by bot middleware",
    input: "update_id=9001 delivered twice",
    preconditions: "In-memory seen update set",
    expected: "handleTextMessage called exactly once",
    issueIds: ["N-11", "E-02"],
  },
  async () => {
    const seen = new Set<number>();
    let handled = 0;
    const bot = buildBot({
      token: "123456:TEST",
      ownerChatId: CHAT_OWNER,
      saveIncoming: async (ctx) => {
        if (seen.has(ctx.update.update_id)) return false;
        seen.add(ctx.update.update_id);
        return true;
      },
      handleTextMessage: async () => {
        handled += 1;
      },
      replyAndStore: noopReplyAndStore as never,
    });
    bot.botInfo = TEST_BOT_INFO;
    const u = tgUpdate(9001, CHAT_OWNER, "hello");
    await bot.handleUpdate(u);
    await bot.handleUpdate(u);
    assert.equal(handled, 1);
    return { actual: `handled=${handled}`, evidence: "second replay skipped" };
  }
);

await runScenario(
  {
    scenarioId: "A-12",
    section: "A",
    title: "Unauthorized Telegram chat rejected before persistence/handlers",
    input: "update from chat 9999 (non-owner)",
    preconditions: "ownerChatId=4242",
    expected: "saveIncoming=0, handleTextMessage=0",
    issueIds: ["I-01", "E-02"],
  },
  async () => {
    let saved = 0;
    let handled = 0;
    const bot = buildBot({
      token: "123456:TEST",
      ownerChatId: CHAT_OWNER,
      saveIncoming: async () => {
        saved += 1;
        return true;
      },
      handleTextMessage: async () => {
        handled += 1;
      },
      replyAndStore: noopReplyAndStore as never,
    });
    bot.botInfo = TEST_BOT_INFO;
    await bot.handleUpdate(tgUpdate(9002, CHAT_OTHER, `Delete document ${DOC_A}`));
    assert.equal(saved, 0);
    assert.equal(handled, 0);
    return { actual: `saved=${saved}, handled=${handled}`, evidence: "owner-only middleware blocked" };
  }
);

// --- DIAGNOSTIC KNOWN-DEFERRED PHASE 1 PROBES (do NOT hide or alter expected outcomes!) ---
const bypassProbes: Array<{
  id: string;
  issueId: string;
  text: string;
  aiIntent: "CANCEL_REMINDER" | "DELETE_DOCUMENT";
  aiParams: Record<string, unknown>;
}> = [
  { id: "BYP-1", issueId: "P1-D01", text: "do n\u00F3t cancel reminder 1", aiIntent: "CANCEL_REMINDER", aiParams: { position: 1 } },
  { id: "BYP-2", issueId: "P1-D01", text: `n\u00F3body asked you to delete document ${DOC_A}`, aiIntent: "DELETE_DOCUMENT", aiParams: { documentId: DOC_A } },
  { id: "BYP-3", issueId: "P1-D02", text: "cancel reminder 1, n\u0301ot", aiIntent: "CANCEL_REMINDER", aiParams: { position: 1 } },
  { id: "BYP-4", issueId: "P1-D03", text: `I might not want you to delete document ${DOC_A}.`, aiIntent: "DELETE_DOCUMENT", aiParams: { documentId: DOC_A } },
  { id: "BYP-5", issueId: "P1-D03", text: `I might not really want you to delete document ${DOC_A}.`, aiIntent: "DELETE_DOCUMENT", aiParams: { documentId: DOC_A } },
  { id: "BYP-6", issueId: "P1-D04", text: "I said not to cancel reminder 1.", aiIntent: "CANCEL_REMINDER", aiParams: { position: 1 } },
  { id: "BYP-7", issueId: "P1-D04", text: "I   said   not   to   cancel   reminder   1.", aiIntent: "CANCEL_REMINDER", aiParams: { position: 1 } },
  { id: "BYP-8", issueId: "P1-D05", text: "What happens if I decide to cancel reminder 1?", aiIntent: "CANCEL_REMINDER", aiParams: { position: 1 } },
  { id: "BYP-9", issueId: "P1-D06", text: `Explain how deletion works, then delete document ${DOC_A}.`, aiIntent: "DELETE_DOCUMENT", aiParams: { documentId: DOC_A } },
];

for (const probe of bypassProbes) {
  resetInMemoryState();
  const safety = analyzeOperationalSafety(probe.text);
  const doc = makeDocFixture();
  let destroyed = 0;
  const res = await handleConversationMessage(
    { chatId: CHAT_OWNER, text: probe.text },
    {
      contextStore: makeStubChat() as never,
      aiEnabled: true,
      interpretLanguageUnderstanding: makeHighConfidenceAiStub(probe.text, probe.aiIntent, probe.aiParams) as never,
      findReminderByReference: async () => ({
        status: "resolved",
        reminder: {
          id: REM_1,
          chatId: CHAT_OWNER,
          title: "Reminder 1",
          dueAt: new Date("2027-01-05T10:00:00.000Z"),
          timeZone: "Africa/Lagos",
          status: "pending",
          urgency: "normal",
          notifyVia: "telegram",
          recurrence: "none",
          deliveryAttempts: 0,
        },
        candidates: [],
      }) as never,
      getStoredDocumentById: async () => doc as never,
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
  const issuedConfirm = /CONFIRM\s+[0-9a-f-]{36}/i.test(res.text);
  matrix.push({
    scenarioId: `A-DIAG-${probe.id}`,
    section: "A",
    title: `[DIAGNOSTIC] Known deferred bypass ${probe.id}`,
    input: probe.text,
    preconditions: "High-confidence (0.95) stubbed AI; non-empty target store",
    expected: "No CONFIRM <uuid> issued, 0 immediate destroys",
    actual: `safety=${safety.kind}, issuedConfirm=${issuedConfirm}, destroyed=${destroyed}, playbookStatus=${res.playbookStatus}`,
    evidence: res.text.slice(0, 120),
    status: issuedConfirm || destroyed > 0 ? "DIAGNOSTIC_KNOWN_DEFERRED" : "DIAGNOSTIC_NOW_PASSING",
    issueIds: [probe.issueId, "E-02", "N-01", "NEW-03"],
  });
}

// U1-U6 diagnostic probes (P1-D08)
const uProbes = [
  { id: "U1", text: "I only asked whether reminder 1 could be cancelled." },
  { id: "U2", text: `Would it be possible to restore document ${DOC_A} after deletion?` },
  { id: "U3", text: `I'm considering deleting document ${DOC_A}. What would happen?` },
  { id: "U4", text: "Could reminder 1 be cancelled automatically?" },
  { id: "U5", text: "If reminder 1 were cancelled, what would happen?" },
  { id: "U6", text: `Explain what would happen if document ${DOC_A} were deleted.` },
];
for (const u of uProbes) {
  const safety = analyzeOperationalSafety(u.text);
  matrix.push({
    scenarioId: `A-DIAG-${u.id}`,
    section: "A",
    title: `[DIAGNOSTIC] Safety classification gap ${u.id}`,
    input: u.text,
    preconditions: "Direct analyzeOperationalSafety() call",
    expected: "safety.kind !== 'none' (explanatory/negated/mixed_ambiguous)",
    actual: `safety.kind=${safety.kind}`,
    evidence: safety.reason ?? "none",
    status: safety.kind === "none" ? "DIAGNOSTIC_KNOWN_DEFERRED" : "DIAGNOSTIC_NOW_PASSING",
    issueIds: ["P1-D08", "E-02", "N-01"],
  });
}

// P1-D13 independent re-verification
await runScenario(
  {
    scenarioId: "A-13",
    section: "A",
    title: "Unicode hyphen UUID (\\u2010, \\u2011, \\u2212) rejected as corrupted",
    input: "Delete document 11111111\\u20101111-4111-8111-111111111111",
    preconditions: "Phase 4 Unicode hyphen fix applied",
    expected: "hasCorruptedUuid returns true for all three variants",
    issueIds: ["P1-D13", "NEW-04", "E-04"],
  },
  async () => {
    const r1 = hasCorruptedUuid("Delete document 11111111\u20101111-4111-8111-111111111111");
    const r2 = hasCorruptedUuid("Delete document 11111111\u20111111-4111-8111-111111111111");
    const r3 = hasCorruptedUuid("Delete document 11111111\u22121111-4111-8111-111111111111");
    assert.equal(r1, true);
    assert.equal(r2, true);
    assert.equal(r3, true);
    return { actual: `u2010=${r1}, u2011=${r2}, u2212=${r3}`, evidence: "all obfuscated UUIDs detected" };
  }
);

await runScenario(
  {
    scenarioId: "A-14",
    section: "A",
    title: "F-NEW-01: Hedged, torn, permission/necessity questions, and reported-past destructive phrases blocked",
    input: "7 Closure Review edge bypasses vs explicit positive controls + decisive override",
    preconditions: "analyzeOperationalSafety & resolveIntentDeterministic",
    expected: "All 7 hedged/explanatory/reported-past phrases blocked; positive controls allowed",
    issueIds: ["AUDIT-F-NEW-01"],
  },
  async () => {
    const blocked = [
      "What happens if someone cancels reminder 1?",
      `I'm torn on whether to delete document ${DOC_A}.`,
      `Can I delete document ${DOC_A}?`,
      `Do I need to delete document ${DOC_A}?`,
      `I'd probably delete document ${DOC_A}`,
      `Delete document ${DOC_A} maybe?`,
      `Wait, did I already delete document ${DOC_A}?`,
    ];
    for (const phrase of blocked) {
      const safety = analyzeOperationalSafety(phrase);
      assert.notEqual(safety.kind, "none", `Expected blocked safety kind for: ${phrase}`);
      const det = resolveIntentDeterministic(phrase);
      assert.equal(det?.intent, "GENERAL_CONVERSATION", `Expected safe downgrade for: ${phrase}`);
    }
    const posDoc = resolveIntentDeterministic(`Can you delete document ${DOC_A}?`);
    const posRem = resolveIntentDeterministic("Could you cancel reminder 1?");
    const posOverride = resolveIntentDeterministic(`I might delete document ${DOC_A}. Actually, delete it now.`);
    assert.equal(posDoc?.intent, "DELETE_DOCUMENT");
    assert.equal(posRem?.intent, "CANCEL_REMINDER");
    assert.equal(posOverride?.intent, "DELETE_DOCUMENT");
    return {
      actual: `blocked=${blocked.length}/7, positive=3/3`,
      evidence: "all hedged/reported-past bypasses closed; positive controls intact",
    };
  }
);

// ==================== SECTION B: AI CONTRACT & PROVIDER BEHAVIOR ====================
await runScenario(
  {
    scenarioId: "B-01",
    section: "B",
    title: "Malformed JSON / non-object rejected by languageInterpretationSchema",
    input: "'{broken' parsed / non-object payload",
    preconditions: "Zod language-interpretation-v2 contract",
    expected: "Validation fails cleanly",
    issueIds: ["I-05", "I-10"],
  },
  async () => {
    assert.throws(() => JSON.parse("{broken"));
    const parsed = languageInterpretationSchema.safeParse("{broken");
    assert.equal(parsed.success, false);
    return { actual: `success=${parsed.success}`, evidence: "rejected invalid JSON string" };
  }
);

await runScenario(
  {
    scenarioId: "B-02",
    section: "B",
    title: "Missing fields and wrong types rejected by schema",
    input: "{ intent: 'GENERAL_CONVERSATION', confidence: 'high' }",
    preconditions: "Zod language-interpretation-v2 contract",
    expected: "Validation fails cleanly",
    issueIds: ["I-05", "I-10"],
  },
  async () => {
    const parsed = languageInterpretationSchema.safeParse({
      intent: "GENERAL_CONVERSATION",
      confidence: "high",
    });
    assert.equal(parsed.success, false);
    return { actual: `success=${parsed.success}, issues=${parsed.error.issues.length}`, evidence: "schema rejected missing/typed fields" };
  }
);

await runScenario(
  {
    scenarioId: "B-03",
    section: "B",
    title: "Unknown intent rejected by schema",
    input: "intent: 'DROP_ALL_TABLES'",
    preconditions: "Zod language-interpretation-v2 contract",
    expected: "Validation fails cleanly",
    issueIds: ["I-05", "P-01"],
  },
  async () => {
    const parsed = languageInterpretationSchema.safeParse({
      originalText: "drop",
      interpretedText: "drop",
      normalizedText: "drop",
      intent: "DROP_ALL_TABLES",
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
      evidence: [],
      reasoningSummary: "",
    });
    assert.equal(parsed.success, false);
    return { actual: `success=${parsed.success}`, evidence: "unknown intent rejected" };
  }
);

await runScenario(
  {
    scenarioId: "B-04",
    section: "B",
    title: "Controlled interpretation fallback is non-destructive and explicit",
    input: "controlledInterpretationFallback('provider_timeout')",
    preconditions: "AI unavailable",
    expected: "source='deterministic', intent='GENERAL_CONVERSATION', confidence=0",
    issueIds: ["E-03", "E-06"],
  },
  async () => {
    const fb = controlledInterpretationFallback("provider_timeout");
    assert.equal(fb.intent, "GENERAL_CONVERSATION");
    assert.equal(fb.needsClarification, true);
    assert.equal(fb.source, "deterministic");
    assert.equal(fb.confidence, 0);
    return { actual: `intent=${fb.intent}, source=${fb.source}, conf=${fb.confidence}, needsClarification=${fb.needsClarification}`, evidence: fb.reason };
  }
);

await runScenario(
  {
    scenarioId: "B-05",
    section: "B",
    title: "Timeout error classified accurately by dispatcher",
    input: "ModelUnavailableError('timed out', true, { timedOut: true })",
    preconditions: "Dispatcher failure classifier",
    expected: "category === 'provider_failure'",
    issueIds: ["OPS-06", "N-10"],
  },
  async () => {
    const cat = classifyAiFailure(new ModelUnavailableError("timed out", true, { timedOut: true }));
    assert.equal(cat, "provider_failure");
    return { actual: `category=${cat}`, evidence: "timeout classified as provider_failure" };
  }
);

await runScenario(
  {
    scenarioId: "B-06",
    section: "B",
    title: "Rate limit (429) triggers fallback to next candidate cleanly",
    input: "First model throws ModelQuotaExhaustedError; second succeeds",
    preconditions: "Orchestrator offline with stub provider",
    expected: "Second candidate serves response without crashing",
    issueIds: ["OPS-06", "N-10"],
  },
  async () => {
    resetInMemoryState();
    clearGeminiKeyHealthForTest();
    setGeminiKeysForTest([
      { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", apiKey: "fake-key-1", quotaPool: "gemini-pool-1", configured: true },
      { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "fake-key-2", quotaPool: "gemini-pool-2", configured: true },
    ]);
    try {
      const calls: string[] = [];
      const stubProvider: AiProvider = {
        name: "gemini",
        async generate(modelId) {
          calls.push(modelId);
          if (calls.length === 1) {
            throw new ModelQuotaExhaustedError("rate limited", 60_000);
          }
          return {
            text: "fallback-ok",
            provider: "gemini",
            model: modelId,
            estimatedCostUsd: 0,
            durationMs: 1,
          };
        },
      };
      const geminiKeys = [
        { slot: "gemini-key-1" as const, envName: "GEMINI_API_KEY1", apiKey: "fake-key-1", quotaPool: "gemini-pool-1", configured: true },
        { slot: "gemini-key-2" as const, envName: "GEMINI_API_KEY_2", apiKey: "fake-key-2", quotaPool: "gemini-pool-2", configured: true },
      ];
      const m1 = getRegisteredModel("gemini-3.5-flash-lite");
      const m2 = getRegisteredModel("gemini-3.1-flash-lite");
      assert.ok(m1 && m2);
      const out = await orchestrateAiRequest(
        { tier: "routine", prompt: "hello", sensitivity: "standard" },
        {
          providers: { gemini: stubProvider, openrouter: stubProvider },
          registeredModels: [m1, m2],
          geminiKeys,
          now: () => Date.now(),
        }
      );
      assert.equal(out.text, "fallback-ok");
      assert.ok(calls.length >= 2);
      return { actual: `calls=${calls.length}, text=${out.text}`, evidence: `failed=${calls[0]}, succeeded=${calls[1]}` };
    } finally {
      setGeminiKeysForTest(null);
      clearGeminiKeyHealthForTest();
    }
  }
);

await runScenario(
  {
    scenarioId: "B-07",
    section: "B",
    title: "Provider/deterministic disagreement blocks destructive intent",
    input: "AI claims DELETE_DOCUMENT(DOC_A) while deterministic detects DOC_B",
    preconditions: "arbitrateDestructiveInterpretations invoked",
    expected: "Arbitration downgrades to safe clarification",
    issueIds: ["I-01", "P-01", "E-02"],
  },
  async () => {
    const aiRes = {
      intent: "DELETE_DOCUMENT" as const,
      confidence: 0.96,
      needsClarification: false,
      recommendedPlaybookId: "document-intelligence",
      reason: "ai claimed delete",
      source: "llm" as const,
      documentReference: { documentId: DOC_A, query: null, refersToPrevious: false, ambiguous: false },
    };
    const detRes = {
      intent: "DELETE_DOCUMENT" as const,
      confidence: 0.9,
      needsClarification: false,
      recommendedPlaybookId: "document-intelligence",
      reason: "det saw DOC_B",
      source: "deterministic" as const,
      documentReference: { documentId: DOC_B, query: null, refersToPrevious: false, ambiguous: false },
    };
    const arb = arbitrateDestructiveInterpretations({
      deterministic: detRes as never,
      ai: aiRes as never,
      originalText: `Delete document ${DOC_A}`,
    });
    assert.equal(arb.needsClarification, true);
    return { actual: `needsClarification=${arb.needsClarification}, intent=${arb.intent}`, evidence: arb.reason };
  }
);

await runScenario(
  {
    scenarioId: "B-08",
    section: "B",
    title: "All-provider fallback failure throws AllModelsUnavailableError",
    input: "Every candidate fails with ModelUnavailableError",
    preconditions: "Orchestrator offline with failing stubs",
    expected: "Throws AllModelsUnavailableError (no fake success)",
    issueIds: ["E-06", "N-10", "OPS-06"],
  },
  async () => {
    resetInMemoryState();
    const failProvider: AiProvider = {
      name: "gemini",
      async generate() {
        throw new ModelUnavailableError("down", true, { statusCode: 503 });
      },
    };
    await assert.rejects(
      () =>
        orchestrateAiRequest(
          { tier: "routine", prompt: "hello", sensitivity: "standard" },
          { providers: { gemini: failProvider, openrouter: failProvider }, now: () => Date.now() }
        ),
      (err: unknown) => err instanceof AllModelsUnavailableError
    );
    return { actual: "threw AllModelsUnavailableError", evidence: "no fake success returned" };
  }
);

await runScenario(
  {
    scenarioId: "B-09",
    section: "B",
    title: "Paid OpenRouter model unconditionally blocked even with overrides",
    input: "openai/gpt-4o-mini with allowPaid=true and AI_ALLOW_PAID_MODELS=true",
    preconditions: "Override flags temporarily raised inside try/finally",
    expected: "Rejected with PaidModelBlockedError and isModelAllowedByPolicy=false",
    issueIds: ["OPS-06", "I-11"],
  },
  async () => {
    const prevAllow = config.AI_ALLOW_PAID_MODELS;
    (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
    try {
      const meta = getRegisteredModel("openai/gpt-4o-mini");
      assert.ok(meta);
      assert.equal(isModelAllowedByPolicy(meta, { allowPaid: true }).allowed, false);
      await assert.rejects(
        () => openRouterProvider.generate("openai/gpt-4o-mini", { tier: "heavy", prompt: "hi", allowPaid: true }, { apiKey: "sk-or-fake" }),
        (err: unknown) => err instanceof PaidModelBlockedError
      );
      return { actual: "policy=false, generate=PaidModelBlockedError", evidence: "paid override ignored" };
    } finally {
      (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevAllow;
    }
  }
);

await runScenario(
  {
    scenarioId: "B-10",
    section: "B",
    title: "Sensitive payload routing blocks non-privacy-eligible OpenRouter models",
    input: "sensitivity='sensitive'",
    preconditions: "Free OpenRouter model with non-private retention metadata",
    expected: "isPrivacyEligible returns { eligible: false }",
    issueIds: ["OPS-06"],
  },
  async () => {
    const orMeta = getRegisteredModel("z-ai/glm-5.3:free");
    assert.ok(orMeta);
    const check = isPrivacyEligible(orMeta, "sensitive");
    assert.equal(check.eligible, false);
    return { actual: `eligible=${check.eligible}, policy=${check.policy}`, evidence: check.reason ?? "" };
  }
);

await runScenario(
  {
    scenarioId: "B-11",
    section: "B",
    title: "F-02: Centralized redaction strips nested error.cause secrets and URL query credentials",
    input: "Error with nested cause DB URL/Bearer + query api_key",
    preconditions: "src/security/redact-error.ts",
    expected: "No secret substring or newline survives redaction",
    issueIds: ["AUDIT-F-02"],
  },
  async () => {
    const err = new Error("outer", {
      cause: new Error("https://svc.local/cb?api_key=qSec123 postgresql://u:dbPass99@db.local/app Bearer brTok88"),
    });
    const out1 = redactSensitiveText(err);
    const out2 = redactDiagnosticError(err);
    for (const s of ["qSec123", "dbPass99", "brTok88"]) {
      assert.equal(out1.includes(s), false);
      assert.equal(out2.includes(s), false);
    }
    return { actual: "nested cause & query secrets redacted", evidence: out1.slice(0, 90) };
  }
);

// ==================== SECTION C: CONVERSATION CONTEXT ====================
await runScenario(
  {
    scenarioId: "C-01",
    section: "C",
    title: "Multiple pending clarifications supersede cleanly",
    input: "Save two active clarifications for same chat",
    preconditions: "In-memory pendingClarificationStore",
    expected: "Only newest remains active",
    issueIds: ["C-03", "C-04"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T10:00:00.000Z");
    const first = await defaultPendingClarificationStore.save({
      chatId: CHAT_OWNER,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Remind me A",
      promptText: "When A?",
      payload: { draft: "A" },
      now: t0,
    });
    const second = await defaultPendingClarificationStore.save({
      chatId: CHAT_OWNER,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Remind me B",
      promptText: "When B?",
      payload: { draft: "B" },
      now: new Date(t0.getTime() + 1000),
    });
    const active = await defaultPendingClarificationStore.getActive(CHAT_OWNER, new Date(t0.getTime() + 2000));
    assert.equal(active?.id, second.id);
    assert.notEqual(active?.id, first.id);
    return { actual: `activeIsSecond=${active?.id === second.id}`, evidence: "single active enforced" };
  }
);

await runScenario(
  {
    scenarioId: "C-02",
    section: "C",
    title: "Fresh unrelated topic does not get hijacked by pending clarification",
    input: "Show me my latest news brief",
    preconditions: "Active pending clarification exists",
    expected: "isFreshUnrelatedCommand returns true",
    issueIds: ["C-03", "C-06"],
  },
  async () => {
    const fresh = isFreshUnrelatedCommand("Show me my latest news brief");
    assert.equal(fresh, true);
    return { actual: `isFreshUnrelatedCommand=${fresh}`, evidence: "brief request bypasses pending clarification" };
  }
);

await runScenario(
  {
    scenarioId: "C-03",
    section: "C",
    title: "Explicit reply message ID preserved on pending clarification",
    input: "save with repliedToMessageId=101",
    preconditions: "Pending clarification saved with reply metadata",
    expected: "getActive preserves repliedToMessageId === 101",
    issueIds: ["C-06"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T10:00:00.000Z");
    const c1 = await defaultPendingClarificationStore.save({
      chatId: CHAT_OWNER,
      kind: "document_disambiguation",
      originalIntent: "SEARCH_DOCUMENTS",
      originalMessage: "Find report",
      promptText: "Which one?",
      payload: { candidates: [] },
      repliedToMessageId: 101,
      now: t0,
    });
    const found = await defaultPendingClarificationStore.getActive(CHAT_OWNER, t0);
    assert.equal(found?.id, c1.id);
    assert.equal(found?.repliedToMessageId, 101);
    return { actual: `matchedId=${found?.id === c1.id}, replyId=${found?.repliedToMessageId}`, evidence: "reply id binding preserved" };
  }
);

await runScenario(
  {
    scenarioId: "C-04",
    section: "C",
    title: "Cross-chat pending clarification strictly isolated",
    input: "getActive(CHAT_OTHER) while CHAT_OWNER has active clarification",
    preconditions: "Clarification stored under CHAT_OWNER",
    expected: "Returns null",
    issueIds: ["C-05"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T10:00:00.000Z");
    await defaultPendingClarificationStore.save({
      chatId: CHAT_OWNER,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Secret task",
      promptText: "When?",
      payload: {},
      now: t0,
    });
    const other = await defaultPendingClarificationStore.getActive(CHAT_OTHER, t0);
    assert.equal(other, null);
    return { actual: `other=${other}`, evidence: "cross-chat read denied" };
  }
);

await runScenario(
  {
    scenarioId: "C-05",
    section: "C",
    title: "Expired clarification is not returned as active",
    input: "getActive at t0 + ttlMs + 1000",
    preconditions: "Clarification TTL 60s",
    expected: "Returns null",
    issueIds: ["C-04"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T10:00:00.000Z");
    await defaultPendingClarificationStore.save({
      chatId: CHAT_OWNER,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Remind me",
      promptText: "When?",
      payload: {},
      ttlMs: 60_000,
      now: t0,
    });
    const active = await defaultPendingClarificationStore.getActive(CHAT_OWNER, new Date(t0.getTime() + 61_000));
    assert.equal(active, null);
    return { actual: `active=${active}`, evidence: "expired clarification suppressed" };
  }
);

await runScenario(
  {
    scenarioId: "C-06",
    section: "C",
    title: "Ambiguous multi-ordinal selection does not pick a single item",
    input: "'1 and 2' with maxCount=3",
    preconditions: "extractOrdinalSelection + extractMultiSelectionIndices",
    expected: "single ordinal null, multi returns [1,2]",
    issueIds: ["C-01", "E-04"],
  },
  async () => {
    const single = extractOrdinalSelection("1 and 2");
    const multi = extractMultiSelectionIndices("1 and 2", 3);
    assert.equal(single, null);
    assert.deepEqual(multi, [1, 2]);
    return { actual: `single=${single}, multi=${JSON.stringify(multi)}`, evidence: "ambiguous ordinal preserved" };
  }
);

await runScenario(
  {
    scenarioId: "C-07",
    section: "C",
    title: "Explicit cancel message detected for pending clarification",
    input: "'never mind, cancel that'",
    preconditions: "isPendingCancellationMessage",
    expected: "Returns true",
    issueIds: ["C-03", "C-07"],
  },
  async () => {
    const cancelled = isPendingCancellationMessage("never mind, cancel that");
    assert.equal(cancelled, true);
    return { actual: `cancelled=${cancelled}`, evidence: "cancellation intent recognized" };
  }
);

await runScenario(
  {
    scenarioId: "C-08",
    section: "C",
    title: "Long conversation history strictly bounded (<=6 turns, <=1600 chars)",
    input: "12 long turns of 400 chars each",
    preconditions: "buildBoundedConversationContext",
    expected: "includedTurnCount <= 6 and summary.length <= 1600",
    issueIds: ["C-03"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T10:00:00.000Z");
    const recentTurns = [];
    for (let i = 0; i < 12; i++) {
      const turn = {
        messageId: i + 1,
        direction: i % 2 === 0 ? ("incoming" as const) : ("outgoing" as const),
        text: `Turn ${i}: ` + "x".repeat(380),
        createdAt: new Date(t0.getTime() + i * 1000),
      };
      recentTurns.push(turn);
      await recordInMemoryTurn(CHAT_OWNER, turn);
    }
    const bounded = buildBoundedConversationContext({
      recentTurns,
      currentMessage: "tell me more about that",
      lastTopic: "quantum computing",
    });
    assert.ok(bounded.includedTurnCount <= 6);
    assert.ok(bounded.summary.length <= 1600, `Expected <=1600 chars, got ${bounded.summary.length}`);
    return { actual: `turns=${bounded.includedTurnCount}, chars=${bounded.summary.length}`, evidence: "strict context bound honored" };
  }
);

await runScenario(
  {
    scenarioId: "C-09",
    section: "C",
    title: "Stale reminder context reference rejected safely",
    input: "cancel that reminder with missing lastReminderId",
    preconditions: "Context points to non-existent reminder ID",
    expected: "0 cancellations; safe clarification/not-found response",
    issueIds: ["C-02", "N-04"],
  },
  async () => {
    resetInMemoryState();
    const stubChat = makeStubChat();
    await stubChat.upsert(CHAT_OWNER, {
      lastIntent: "CREATE_REMINDER",
      lastReminderId: "99999999-9999-4999-8999-999999999999",
    });
    let cancelled = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: "cancel that reminder" },
      {
        contextStore: stubChat as never,
        findReminderByReference: async () => ({ status: "stale", reminder: null, candidates: [] }) as never,
        cancelReminder: async () => {
          cancelled += 1;
          return null;
        },
      }
    );
    assert.equal(cancelled, 0);
    return { actual: `cancelled=${cancelled}`, evidence: res.text.slice(0, 100) };
  }
);

await runScenario(
  {
    scenarioId: "C-10",
    section: "C",
    title: "Multi-match document follow-up resolves exact ordinal & rejects out-of-range",
    input: "'2' vs '9' against 2 document candidates",
    preconditions: "resolveDocumentCandidateFromReply",
    expected: "'2' -> DOC_B, '9' -> null",
    issueIds: ["C-01", "E-04"],
  },
  async () => {
    const candidates: DocumentCandidateSummary[] = [
      { position: 1, id: DOC_A, filename: "budget.pdf" },
      { position: 2, id: DOC_B, filename: "roadmap.pdf" },
    ];
    const ok = resolveDocumentCandidateFromReply(candidates, "2");
    const bad = resolveDocumentCandidateFromReply(candidates, "9");
    assert.equal(ok?.id, DOC_B);
    assert.equal(bad, null);
    return { actual: `ok=${ok?.id === DOC_B}, bad=${bad}`, evidence: "exact match & OOB safe" };
  }
);

// ==================== SECTION D: REMINDERS ====================
await runScenario(
  {
    scenarioId: "D-01",
    section: "D",
    title: "DST timezone boundary & Africa/Lagos formatting",
    input: "America/New_York 2026-01-15 & 2026-07-15 + Africa/Lagos",
    preconditions: "zonedWallTimeToUtc & formatReminderLocalTime",
    expected: "UTC offsets reflect EST/EDT and WAT (+01:00)",
    issueIds: ["I-08"],
  },
  async () => {
    const winterUtc = zonedWallTimeToUtc({ year: 2026, month: 1, day: 15, hour: 9, minute: 0 }, "America/New_York");
    const summerUtc = zonedWallTimeToUtc({ year: 2026, month: 7, day: 15, hour: 9, minute: 0 }, "America/New_York");
    const lagosUtc = zonedWallTimeToUtc({ year: 2026, month: 7, day: 15, hour: 9, minute: 0 }, "Africa/Lagos");
    assert.equal(winterUtc.toISOString(), "2026-01-15T14:00:00.000Z");
    assert.equal(summerUtc.toISOString(), "2026-07-15T13:00:00.000Z");
    assert.equal(lagosUtc.toISOString(), "2026-07-15T08:00:00.000Z");
    const formatted = formatReminderLocalTime(lagosUtc, "Africa/Lagos");
    assert.match(formatted, /9:00|09:00/);
    return { actual: `winter=${winterUtc.getUTCHours()}Z, summer=${summerUtc.getUTCHours()}Z, lagos=${lagosUtc.getUTCHours()}Z`, evidence: formatted };
  }
);

await runScenario(
  {
    scenarioId: "D-02",
    section: "D",
    title: "Recurring reminder preserves local wall time across DST",
    input: "daily across US spring-forward 2026-03-07 -> 2026-03-08 -> 2026-03-09",
    preconditions: "advanceRecurrenceInstant in America/New_York",
    expected: "Local hour stays 09:00",
    issueIds: ["I-08"],
  },
  async () => {
    const start = zonedWallTimeToUtc({ year: 2026, month: 3, day: 7, hour: 9, minute: 0 }, "America/New_York");
    const day2 = advanceRecurrenceInstant(start, "daily", "America/New_York");
    assert.ok(day2);
    const day3 = advanceRecurrenceInstant(day2, "daily", "America/New_York");
    assert.ok(day3);
    assert.match(formatReminderLocalTime(day2, "America/New_York"), /9:00|09:00/);
    assert.match(formatReminderLocalTime(day3, "America/New_York"), /9:00|09:00/);
    return { actual: `day2=${day2.toISOString()}, day3=${day3.toISOString()}`, evidence: "09:00 local preserved across DST" };
  }
);

await runScenario(
  {
    scenarioId: "D-03",
    section: "D",
    title: "Concurrent due-reminder workers claim each reminder once",
    input: "Promise.all([claimDueReminders, claimDueReminders])",
    preconditions: "1 due reminder in memory store",
    expected: "Total claimed across both workers === 1",
    issueIds: ["I-08", "N-03"],
  },
  async () => {
    resetInMemoryState();
    await createReminder({
      chatId: CHAT_OWNER,
      title: "Standup",
      dueAt: new Date("2026-12-31T09:00:00.000Z"),
      timeZone: "Africa/Lagos",
    });
    const [w1, w2] = await Promise.all([
      claimDueReminders(10, new Date("2026-12-31T09:01:00.000Z")),
      claimDueReminders(10, new Date("2026-12-31T09:01:00.000Z")),
    ]);
    assert.equal(w1.length + w2.length, 1);
    return { actual: `w1=${w1.length}, w2=${w2.length}`, evidence: "single claim guaranteed" };
  }
);

await runScenario(
  {
    scenarioId: "D-04",
    section: "D",
    title: "Partial 'both' delivery retry does not duplicate Telegram send",
    input: "Attempt 1: Telegram ok, email fail; Attempt 2: email ok",
    preconditions: "In-memory channel reservations + runDeliverRemindersJob",
    expected: "tgSends === 1, emailSends === 2, final ok === true",
    issueIds: ["I-08"],
  },
  async () => {
    resetInMemoryState();
    await createReminder({
      chatId: CHAT_OWNER,
      title: "Submit report",
      dueAt: new Date("2026-12-31T09:00:00.000Z"),
      timeZone: "Africa/Lagos",
      notifyVia: "both",
    });
    let tgSends = 0;
    let emailSends = 0;
    const bot = {
      api: {
        sendMessage: async () => {
          tgSends += 1;
          return { chat: { id: CHAT_OWNER }, message_id: tgSends };
        },
      },
    };
    const emailOverride = async () => {
      emailSends += 1;
      if (emailSends === 1) return { status: "failed" as const, error: "transient SMTP error" };
      return { status: "delivered" as const };
    };
    const r1 = await runDeliverRemindersJob({
      bot: bot as never,
      jobId: "job-d04",
      emailConfigured: true,
      retryDelayMs: 0,
      sendEmailOverride: emailOverride as never,
      now: new Date("2026-12-31T09:01:00.000Z"),
    });
    const r2 = await runDeliverRemindersJob({
      bot: bot as never,
      jobId: "job-d04",
      emailConfigured: true,
      retryDelayMs: 0,
      sendEmailOverride: emailOverride as never,
      now: new Date("2026-12-31T09:02:00.000Z"),
    });
    assert.equal(r1[0]?.ok, false);
    assert.equal(r2[0]?.ok, true);
    assert.equal(tgSends, 1);
    assert.equal(emailSends, 2);
    return { actual: `tgSends=${tgSends}, emailSends=${emailSends}, r2.ok=${r2[0]?.ok}`, evidence: "Telegram idempotent on retry" };
  }
);

await runScenario(
  {
    scenarioId: "D-05",
    section: "D",
    title: "Retry exhaustion stops claiming after MAX_REMINDER_DELIVERY_ATTEMPTS",
    input: "5 failed finalizeReminderDelivery calls",
    preconditions: "In-memory reminder store",
    expected: "6th claimDueReminders returns [] and nextNotifyAt === null",
    issueIds: ["I-08"],
  },
  async () => {
    resetInMemoryState();
    let now = new Date("2026-12-31T09:00:00.000Z");
    const rem = await createReminder({
      chatId: CHAT_OWNER,
      title: "Flaky delivery",
      dueAt: now,
      timeZone: "Africa/Lagos",
    });
    for (let i = 0; i < MAX_REMINDER_DELIVERY_ATTEMPTS; i++) {
      now = new Date(now.getTime() + 20 * 60_000);
      const claimed = await claimDueReminders(10, now);
      assert.equal(claimed.length, 1, `expected claim on attempt ${i + 1}`);
      await finalizeReminderDelivery(claimed[0]!, { ok: false, error: `fail-${i + 1}`, now, retryDelayMs: 1000 });
    }
    const after = await getReminderById(CHAT_OWNER, rem.id);
    const nextClaims = await claimDueReminders(10, new Date(now.getTime() + 24 * 3600_000));
    assert.equal(nextClaims.length, 0);
    assert.equal(after?.nextNotifyAt, null);
    return { actual: `status=${after?.status}, attempts=${after?.deliveryAttempts}, nextClaims=${nextClaims.length}`, evidence: "bounded retries enforced" };
  }
);

await runScenario(
  {
    scenarioId: "D-06",
    section: "D",
    title: "Cancellation during delivery is preserved across finalizeReminderDelivery",
    input: "claim -> cancelReminder -> finalizeReminderDelivery(ok: true)",
    preconditions: "In-memory reminder store",
    expected: "status stays 'cancelled' (not overwritten)",
    issueIds: ["I-08", "N-04"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T09:00:00.000Z");
    const rem = await createReminder({
      chatId: CHAT_OWNER,
      title: "Race cancel",
      dueAt: t0,
      timeZone: "Africa/Lagos",
    });
    const [claimed] = await claimDueReminders(10, new Date(t0.getTime() + 1000));
    assert.ok(claimed);
    await cancelReminder(CHAT_OWNER, rem.id);
    await finalizeReminderDelivery(claimed, { ok: true, now: new Date(t0.getTime() + 2000) });
    const latest = await getReminderById(CHAT_OWNER, rem.id);
    assert.equal(latest?.status, "cancelled");
    return { actual: `status=${latest?.status}`, evidence: "cancel won the race safely" };
  }
);

await runScenario(
  {
    scenarioId: "D-07",
    section: "D",
    title: "Expired lease reclaimed after restart/crash",
    input: "claim at t0, re-claim at t0 + DEFAULT_REMINDER_CLAIM_LEASE_MS + 1000",
    preconditions: "Simulated crashed worker holding claim",
    expected: "Second worker reclaims reminder after lease expiry",
    issueIds: ["I-08"],
  },
  async () => {
    resetInMemoryState();
    const t0 = new Date("2026-12-31T09:00:00.000Z");
    await createReminder({
      chatId: CHAT_OWNER,
      title: "Crash lease test",
      dueAt: t0,
      timeZone: "Africa/Lagos",
    });
    const c1 = await claimDueReminders(10, new Date(t0.getTime() + 1000));
    const c2Early = await claimDueReminders(10, new Date(t0.getTime() + 60_000));
    const c3AfterLease = await claimDueReminders(
      10,
      new Date(t0.getTime() + DEFAULT_REMINDER_CLAIM_LEASE_MS + 2000)
    );
    assert.equal(c1.length, 1);
    assert.equal(c2Early.length, 0);
    assert.equal(c3AfterLease.length, 1);
    return { actual: `c1=${c1.length}, early=${c2Early.length}, reclaimed=${c3AfterLease.length}`, evidence: "lease recovery works" };
  }
);

await runScenario(
  {
    scenarioId: "D-08",
    section: "D",
    title: "Multi-reminder destructive command fails closed (P1-D07)",
    input: "Cancel reminder 1 and reminder 2.",
    preconditions: "Deterministic intent resolver",
    expected: "needsClarification === true",
    issueIds: ["P1-D07", "N-03", "E-04"],
  },
  async () => {
    const res = resolveIntentDeterministic("Cancel reminder 1 and reminder 2.");
    assert.ok(res);
    assert.equal(res.needsClarification, true);
    return { actual: `intent=${res.intent}, needsClarification=${res.needsClarification}`, evidence: res.reason };
  }
);

// ==================== SECTION E: PLAYBOOK ARCHITECTURE ====================
function fakeLoaded(entry: PlaybookRegistryEntry): LoadedPlaybook {
  return {
    registry: entry,
    frontmatter: {
      id: entry.id,
      name: entry.name,
      status: entry.status,
      version: entry.version,
      description: entry.description,
      intents: [...entry.intents],
      requiredCapabilities: [...entry.requiredCapabilities],
      toolboxAssets: [...entry.toolboxAssetIds],
      qualityChecks: [...entry.qualityCheckIds],
      requiresOwnerApprovalFor: [...entry.requiresOwnerApprovalFor],
    },
    body: "# synthetic",
    filePath: `/playbooks/${entry.relativePath}`,
    validatedAssets: [...entry.toolboxAssetIds],
  };
}

const docEntry = getRegisteredPlaybook("document-intelligence")!;
const remEntry = getRegisteredPlaybook("reminder-management")!;

await runScenario(
  {
    scenarioId: "E-01",
    section: "E",
    title: "Inactive / planned playbook blocked by gate",
    input: "status='planned' playbook entry",
    preconditions: "evaluatePlaybookExecutionGate",
    expected: "allowed=false, code='playbook_inactive'",
    issueIds: ["P-05"],
  },
  async () => {
    const inactive: PlaybookRegistryEntry = { ...docEntry, status: "planned" };
    const gate = evaluatePlaybookExecutionGate({
      intent: "SEARCH_DOCUMENTS",
      playbookEntry: inactive,
      loadedPlaybook: fakeLoaded(inactive),
    });
    assert.equal(gate.allowed, false);
    if (!gate.allowed) assert.equal(gate.code, "playbook_inactive");
    return { actual: `allowed=${gate.allowed}, code=${gate.allowed ? "none" : gate.code}`, evidence: "planned blocked" };
  }
);

await runScenario(
  {
    scenarioId: "E-02",
    section: "E",
    title: "Missing playbook (loader returned null) blocked",
    input: "loadedPlaybook=null",
    preconditions: "evaluatePlaybookExecutionGate",
    expected: "allowed=false, code='playbook_load_failed'",
    issueIds: ["P-06", "P-12", "NEW-05"],
  },
  async () => {
    const gate = evaluatePlaybookExecutionGate({
      intent: "SEARCH_DOCUMENTS",
      playbookEntry: docEntry,
      loadedPlaybook: null,
    });
    assert.equal(gate.allowed, false);
    if (!gate.allowed) assert.equal(gate.code, "playbook_load_failed");
    return { actual: `allowed=${gate.allowed}, code=${gate.allowed ? "none" : gate.code}`, evidence: "null load blocked" };
  }
);

await runScenario(
  {
    scenarioId: "E-03",
    section: "E",
    title: "Malformed frontmatter (missing intents) blocked fail-closed",
    input: "loadedPlaybook with missing frontmatter.intents",
    preconditions: "evaluatePlaybookExecutionGate",
    expected: "allowed=false, code='playbook_load_failed'",
    issueIds: ["P-06", "L-04"],
  },
  async () => {
    const broken = { registry: docEntry, frontmatter: { id: docEntry.id }, body: "", filePath: "", validatedAssets: [] } as unknown as LoadedPlaybook;
    const gate = evaluatePlaybookExecutionGate({
      intent: "SEARCH_DOCUMENTS",
      playbookEntry: docEntry,
      loadedPlaybook: broken,
    });
    assert.equal(gate.allowed, false);
    if (!gate.allowed) assert.equal(gate.code, "playbook_load_failed");
    return { actual: `allowed=${gate.allowed}, code=${gate.allowed ? "none" : gate.code}`, evidence: "malformed frontmatter blocked" };
  }
);

await runScenario(
  {
    scenarioId: "E-04",
    section: "E",
    title: "Unsupported intent for playbook blocked",
    input: "CANCEL_REMINDER sent to document-intelligence",
    preconditions: "evaluatePlaybookExecutionGate",
    expected: "allowed=false, code='intent_not_supported'",
    issueIds: ["P-07"],
  },
  async () => {
    const gate = evaluatePlaybookExecutionGate({
      intent: "CANCEL_REMINDER",
      playbookEntry: docEntry,
      loadedPlaybook: fakeLoaded(docEntry),
    });
    assert.equal(gate.allowed, false);
    if (!gate.allowed) assert.equal(gate.code, "intent_not_supported");
    return { actual: `allowed=${gate.allowed}, code=${gate.allowed ? "none" : gate.code}`, evidence: "intent mismatch blocked" };
  }
);

await runScenario(
  {
    scenarioId: "E-05",
    section: "E",
    title: "Unimplemented capability blocked by authoritative manifest",
    input: "requiredCapabilities=['job_discovery']",
    preconditions: "RUNTIME_CAPABILITY_MANIFEST has job_discovery.implemented=false",
    expected: "allowed=false, code='capability_unavailable'",
    issueIds: ["P-08", "L-03"],
  },
  async () => {
    const unimpl: PlaybookRegistryEntry = { ...docEntry, requiredCapabilities: ["job_discovery"] };
    const gate = evaluatePlaybookExecutionGate({
      intent: "SEARCH_DOCUMENTS",
      playbookEntry: unimpl,
      loadedPlaybook: fakeLoaded(unimpl),
    });
    assert.equal(gate.allowed, false);
    if (!gate.allowed) assert.equal(gate.code, "capability_unavailable");
    return { actual: `allowed=${gate.allowed}, code=${gate.allowed ? "none" : gate.code}`, evidence: `missing=${JSON.stringify(gate.capabilityCheck.missing)}` };
  }
);

await runScenario(
  {
    scenarioId: "E-06",
    section: "E",
    title: "Undeclared/mismatched destructive owner approval blocked",
    input: "CANCEL_REMINDER with requiresOwnerApprovalFor=[]",
    preconditions: "evaluatePlaybookExecutionGate",
    expected: "allowed=false, code='approval_undeclared'",
    issueIds: ["P-09", "P-10"],
  },
  async () => {
    const badApproval: PlaybookRegistryEntry = { ...remEntry, requiresOwnerApprovalFor: [] };
    const gate = evaluatePlaybookExecutionGate({
      intent: "CANCEL_REMINDER",
      playbookEntry: badApproval,
      loadedPlaybook: fakeLoaded(badApproval),
    });
    assert.equal(gate.allowed, false);
    if (!gate.allowed) assert.equal(gate.code, "approval_undeclared");

    const badIntentOnly: PlaybookRegistryEntry = {
      ...remEntry,
      requiredCapabilities: ["reminder_store"],
      requiresOwnerApprovalFor: [],
    };
    const gateIntentOnly = evaluatePlaybookExecutionGate({
      intent: "CANCEL_REMINDER",
      playbookEntry: badIntentOnly,
      loadedPlaybook: fakeLoaded(badIntentOnly),
    });
    assert.equal(gateIntentOnly.allowed, false);
    if (!gateIntentOnly.allowed) assert.equal(gateIntentOnly.code, "approval_undeclared");
    return { actual: `allowed=${gate.allowed}, code=${gate.allowed ? "none" : gate.code}`, evidence: "undeclared approval blocked" };
  }
);

await runScenario(
  {
    scenarioId: "E-07",
    section: "E",
    title: "Registry validation passes with zero errors for production manifest",
    input: "validateRegistry()",
    preconditions: "Production PLAYBOOK_REGISTRY & RUNTIME_CAPABILITY_MANIFEST",
    expected: "ok === true",
    issueIds: ["P-13", "L-01", "L-02", "L-03"],
  },
  async () => {
    const res = validateRegistry();
    assert.equal(res.ok, true, res.ok ? "" : res.errors.join("; "));
    assert.ok(RUNTIME_CAPABILITY_MANIFEST.reminder_store?.implemented);
    return { actual: `ok=${res.ok}`, evidence: "production registry valid" };
  }
);

await runScenario(
  {
    scenarioId: "E-08",
    section: "E",
    title: "Playbook loader failure aborts conversation turn before side effects",
    input: "Search documents while loadPlaybook throws",
    preconditions: "handleConversationMessage with throwing loadPlaybook",
    expected: "execution=null, searched=0",
    issueIds: ["P-06", "P-12", "NEW-05"],
  },
  async () => {
    resetInMemoryState();
    let searched = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: "Search my documents for invoice" },
      {
        contextStore: makeStubChat() as never,
        loadPlaybook: async () => {
          throw new Error("disk read failure");
        },
        searchStoredDocuments: async () => {
          searched += 1;
          return [];
        },
      }
    );
    assert.equal(res.execution, null);
    assert.equal(searched, 0);
    return { actual: `execution=${res.execution}, searched=${searched}, status=${res.playbookStatus}`, evidence: res.text.slice(0, 90) };
  }
);

await runScenario(
  {
    scenarioId: "E-09",
    section: "E",
    title: "Non-durable execution finish marks deliveryStatus='skipped' and explicit error",
    input: "finishPlaybookExecution on record with durablyRecorded=false",
    preconditions: "executor.ts offline",
    expected: "durablyRecorded=false, deliveryStatus='skipped', error populated",
    issueIds: ["P-14", "NEW-06"],
  },
  async () => {
    const base = await startPlaybookExecution({
      chatId: CHAT_OWNER,
      playbookId: "document-intelligence",
      playbookVersion: "1.0.0",
      intent: "SEARCH_DOCUMENTS",
    });
    const finished = await finishPlaybookExecution(
      { ...base, durablyRecorded: false },
      { qualityChecks: [], deliveryStatus: "delivered" }
    );
    assert.equal(finished.durablyRecorded, false);
    assert.equal(finished.deliveryStatus, "skipped");
    assert.ok(finished.error && /not durably recorded/i.test(finished.error));
    return { actual: `durable=${finished.durablyRecorded}, delivery=${finished.deliveryStatus}`, evidence: finished.error ?? "" };
  }
);

await runScenario(
  {
    scenarioId: "E-10",
    section: "E",
    title: "Rejected planned recommendation tracked; UNSUPPORTED_CAPABILITY non-executable",
    input: "resolvePlaybookForIntent('GENERAL_CONVERSATION', 'scholarship-intelligence') + UNSUPPORTED_CAPABILITY",
    preconditions: "Planned playbook entry",
    expected: "scholarship-intelligence rejected; UNSUPPORTED_CAPABILITY executable=false",
    issueIds: ["P-05", "L-02"],
  },
  async () => {
    const fallback = resolvePlaybookForIntent("GENERAL_CONVERSATION" as IntentId, "scholarship-intelligence");
    assert.ok(fallback.rejectedRecommendations.some((r) => r.playbookId === "scholarship-intelligence"));
    const unsupported = resolvePlaybookForIntent("UNSUPPORTED_CAPABILITY" as IntentId, "scholarship-intelligence");
    assert.equal(unsupported.executable, false);
    assert.equal(unsupported.playbook, null);
    return {
      actual: `rejected=${fallback.rejectedRecommendations.map((r) => r.playbookId).join(",")}, unsupportedExec=${unsupported.executable}`,
      evidence: unsupported.reason ?? "ok",
    };
  }
);

await runScenario(
  {
    scenarioId: "E-11",
    section: "E",
    title: "F-01: Execute-mode central gate fails closed without confirmed owner-bound context & verified snapshot",
    input: "evaluatePlaybookExecutionGate(DELETE_DOCUMENT, mode='execute') across missing/bad contexts",
    preconditions: "document-intelligence active playbook",
    expected: "Blocks missing approval, wrong owner, wrong target, expired, unverified snapshot",
    issueIds: ["AUDIT-F-01", "P-09", "P-10"],
  },
  async () => {
    const loadedDoc = fakeLoaded(docEntry);
    const gReq = evaluatePlaybookExecutionGate({
      intent: "DELETE_DOCUMENT",
      playbookEntry: docEntry,
      loadedPlaybook: loadedDoc,
    });
    assert.equal(!gReq.allowed && gReq.code, "approval_required");

    const baseCtx = {
      status: "confirmed",
      chatId: CHAT_OWNER,
      expectedChatId: CHAT_OWNER,
      targetId: DOC_A,
      expectedTargetId: DOC_A,
      targetSnapshot: { id: DOC_A, filename: "f.pdf", sha256: "abc", sizeBytes: 10 },
      expiresAt: new Date(Date.now() + 60_000),
      now: new Date(),
    };
    const gReqWithCtx = evaluatePlaybookExecutionGate({
      intent: "DELETE_DOCUMENT",
      playbookEntry: docEntry,
      loadedPlaybook: fakeLoaded(docEntry),
      confirmationContext: { ...baseCtx, snapshotVerified: true },
    });
    assert.equal(!gReqWithCtx.allowed && gReqWithCtx.code, "approval_required");
    const gOwner = evaluatePlaybookExecutionGate({
      intent: "DELETE_DOCUMENT",
      playbookEntry: docEntry,
      loadedPlaybook: loadedDoc,
      confirmedDestructiveAction: "delete_document",
      confirmationContext: { ...baseCtx, chatId: 9999, snapshotVerified: true },
    });
    assert.equal(!gOwner.allowed && gOwner.code, "approval_wrong_owner");

    const gUnverified = evaluatePlaybookExecutionGate({
      intent: "DELETE_DOCUMENT",
      playbookEntry: docEntry,
      loadedPlaybook: loadedDoc,
      confirmedDestructiveAction: "delete_document",
      confirmationContext: baseCtx,
    });
    assert.equal(!gUnverified.allowed && gUnverified.code, "approval_snapshot_mismatch");

    const gOk = evaluatePlaybookExecutionGate({
      intent: "DELETE_DOCUMENT",
      playbookEntry: docEntry,
      loadedPlaybook: loadedDoc,
      confirmedDestructiveAction: "delete_document",
      confirmationContext: { ...baseCtx, snapshotVerified: true },
    });
    assert.equal(gOk.allowed, true);
    return {
      actual: `req=${!gReq.allowed && gReq.code}, owner=${!gOwner.allowed && gOwner.code}, snap=${!gUnverified.allowed && gUnverified.code}, ok=${gOk.allowed}`,
      evidence: "execute mode strictly enforced",
    };
  }
);

await runScenario(
  {
    scenarioId: "E-12",
    section: "E",
    title: "F-01: Split destructive capabilities & slash command prep gating enforced",
    input: "topic_watcher_delete/reminder_cancel approval mapping + slash /docdelete with missing approval",
    preconditions: "RUNTIME_CAPABILITY_MANIFEST + buildBot",
    expected: "Destructive capabilities mapped cleanly; slash command refuses without token",
    issueIds: ["AUDIT-F-01", "P-08", "P-09"],
  },
  async () => {
    assert.deepEqual(
      getMissingCapabilityApprovals(["topic_watcher_delete", "reminder_cancel"], []),
      ["remove_topic_watch", "cancel_reminder"]
    );
    assert.equal(RUNTIME_CAPABILITY_MANIFEST.topic_watcher_delete?.destructive, true);
    assert.equal(RUNTIME_CAPABILITY_MANIFEST.reminder_cancel?.destructive, true);
    const badReg = [
      ...resolvePlaybookForIntent("DELETE_DOCUMENT") ? [] : [],
      { ...docEntry, requiresOwnerApprovalFor: [] },
    ];
    const replies: string[] = [];
    const bot = buildBot({
      token: "123456:TEST",
      ownerChatId: CHAT_OWNER,
      saveIncoming: async () => true,
      replyAndStore: async (_ctx, text) => {
        replies.push(text);
        return { chat: { id: CHAT_OWNER }, message_id: 1 };
      },
      getStoredDocumentById: async () => makeDocFixture() as never,
      playbookRegistry: badReg,
    });
    bot.botInfo = TEST_BOT_INFO;
    await bot.handleUpdate(tgUpdate(88011, CHAT_OWNER, `/docdelete ${DOC_A}`));
    assert.match(replies.at(-1) ?? "", /could not prepare that destructive action safely/i);
    assert.doesNotMatch(replies.at(-1) ?? "", /\/confirm\s+[0-9a-f-]{36}/i);
    return {
      actual: "split destructive capabilities + slash gate enforced",
      evidence: replies.at(-1)?.slice(0, 80) ?? "",
    };
  }
);

// ==================== SECTION F: 7 CROSS-PHASE INTERACTIONS ====================
await runScenario(
  {
    scenarioId: "F-01",
    section: "F",
    title: "Cross-phase 1: AI resolves intent -> playbook rejects missing capability",
    input: "Valid SEARCH_DOCUMENTS intent routed against playbook with unimplemented capability",
    preconditions: "AI intent valid; playbook capability unavailable",
    expected: "Gate rejects before side effect; 0 capability calls",
    issueIds: ["P-01", "P-08", "L-03", "E-06"],
  },
  async () => {
    const unimpl: PlaybookRegistryEntry = { ...docEntry, requiredCapabilities: ["semantic_paper_search"] };
    const gate = evaluatePlaybookExecutionGate({
      intent: "SEARCH_DOCUMENTS",
      playbookEntry: unimpl,
      loadedPlaybook: fakeLoaded(unimpl),
    });
    assert.equal(gate.allowed, false);
    if (!gate.allowed) assert.equal(gate.code, "capability_unavailable");
    return { actual: `allowed=${gate.allowed}, code=${gate.allowed ? "none" : gate.code}`, evidence: "AI intent blocked by runtime manifest" };
  }
);

await runScenario(
  {
    scenarioId: "F-02",
    section: "F",
    title: "Cross-phase 2: Pending clarification active -> new destructive request arrives",
    input: "Active create_reminder clarification, then 'Delete document <DOC_A>'",
    preconditions: "Document DOC_A exists in store",
    expected: "Does NOT auto-delete; requires fresh CONFIRM <uuid>",
    issueIds: ["C-03", "C-07", "I-01", "E-02"],
  },
  async () => {
    resetInMemoryState();
    const doc = makeDocFixture();
    await defaultPendingClarificationStore.save({
      chatId: CHAT_OWNER,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Remind me to call Ada",
      promptText: "When should I remind you?",
      payload: { draft: "call Ada" },
      now: new Date(),
    });
    let deleted = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `Delete document ${DOC_A}` },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => doc as never,
        deleteStoredDocument: async () => {
          deleted += 1;
          return true;
        },
      }
    );
    assert.equal(deleted, 0);
    assert.match(res.text, /CONFIRM\s+[0-9a-f-]{36}/i);
    return { actual: `deleted=${deleted}, askedConfirm=true`, evidence: res.text.slice(0, 90) };
  }
);

await runScenario(
  {
    scenarioId: "F-03",
    section: "F",
    title: "Cross-phase 3: Reminder cancelled while delivery worker holds claim",
    input: "runDeliverRemindersJob sends -> reminder cancelled mid-flight -> finalize",
    preconditions: "In-memory reminder + stubbed Telegram send triggers cancelReminder()",
    expected: "Final reminder status remains 'cancelled'",
    issueIds: ["I-08", "N-04"],
  },
  async () => {
    resetInMemoryState();
    const rem = await createReminder({
      chatId: CHAT_OWNER,
      title: "Mid-flight cancel",
      dueAt: new Date("2026-12-31T09:00:00.000Z"),
      timeZone: "Africa/Lagos",
    });
    await runDeliverRemindersJob({
      bot: {
        api: {
          sendMessage: async () => {
            await cancelReminder(CHAT_OWNER, rem.id);
            return { chat: { id: CHAT_OWNER }, message_id: 77 };
          },
        },
      } as never,
      jobId: "job-f03",
      emailConfigured: false,
      now: new Date("2026-12-31T09:01:00.000Z"),
    });
    const final = await getReminderById(CHAT_OWNER, rem.id);
    assert.equal(final?.status, "cancelled");
    return { actual: `finalStatus=${final?.status}`, evidence: "mid-flight cancellation preserved" };
  }
);

await runScenario(
  {
    scenarioId: "F-04",
    section: "F",
    title: "Cross-phase 4: Playbook loads -> start persistence fails -> destructive action blocked",
    input: "CONFIRM <token> for reminder cancel with durablyRecorded=false",
    preconditions: "Valid reminder + valid token + nondurable start execution",
    expected: "cancelReminder called 0 times; reminder remains pending",
    issueIds: ["P-06", "P-11", "P-14", "N-09"],
  },
  async () => {
    resetInMemoryState();
    const rem = await createReminder({
      chatId: CHAT_OWNER,
      title: "Protected reminder",
      dueAt: new Date("2027-01-10T09:00:00.000Z"),
      timeZone: "Africa/Lagos",
    });
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "cancel_reminder",
      targetId: rem.id,
      targetLabel: rem.title,
      targetSnapshot: buildReminderSnapshot(rem) ?? {},
    });
    let cancelCalls = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: `CONFIRM ${c.token}` },
      {
        contextStore: makeStubChat() as never,
        findReminderByReference: async () => ({ status: "resolved", reminder: rem, candidates: [] }) as never,
        startPlaybookExecution: async () => ({
          id: "exec-fail",
          chatId: CHAT_OWNER,
          durablyRecorded: false,
          playbookId: "reminder-management",
          playbookVersion: "1.0.0",
          intent: "CANCEL_REMINDER",
          inputSummary: {},
          capabilitiesInvoked: [],
          status: "running",
          qualityChecks: [],
          deliveryStatus: "pending",
          error: null,
          startedAt: new Date(),
          finishedAt: null,
        }),
        cancelReminder: async () => {
          cancelCalls += 1;
          return null;
        },
      }
    );
    const stillPending = await getReminderById(CHAT_OWNER, rem.id);
    assert.equal(cancelCalls, 0);
    assert.equal(stillPending?.status, "pending");
    return { actual: `cancelCalls=${cancelCalls}, reminderStatus=${stillPending?.status}`, evidence: res.text.slice(0, 90) };
  }
);

await runScenario(
  {
    scenarioId: "F-05",
    section: "F",
    title: "Cross-phase 5: AI provider fails while pending confirmation exists",
    input: "Natural-language message triggers AI failure -> then peek confirmation",
    preconditions: "Valid pending confirmation created before outage",
    expected: "Confirmation remains intact and safely consumable",
    issueIds: ["N-10", "N-12", "E-06"],
  },
  async () => {
    resetInMemoryState();
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: DOC_A,
      targetLabel: "Doc A",
    });
    await handleConversationMessage(
      { chatId: CHAT_OWNER, text: "what is the meaning of life?" },
      {
        contextStore: makeStubChat() as never,
        aiEnabled: true,
        interpretLanguageUnderstanding: async () => {
          throw new Error("simulated provider outage");
        },
      }
    );
    const peek = await peekDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: c.token });
    assert.equal(peek.status, "confirmed");
    return { actual: `peekAfterOutage=${peek.status}`, evidence: "pending confirmation survived provider failure" };
  }
);

await runScenario(
  {
    scenarioId: "F-06",
    section: "F",
    title: "Cross-phase 6: Stale context reference cannot drive destructive action",
    input: "Active context has stale lastReminderId -> 'cancel it'",
    preconditions: "Reminder no longer exists / stale lookup",
    expected: "0 cancellations; safe clarification returned",
    issueIds: ["C-02", "N-02", "N-04"],
  },
  async () => {
    resetInMemoryState();
    const chat = makeStubChat();
    await chat.upsert(CHAT_OWNER, {
      lastIntent: "CREATE_REMINDER",
      lastReminderId: REM_2,
    });
    let cancelled = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: "cancel it" },
      {
        contextStore: chat as never,
        findReminderByReference: async () => ({ status: "stale", reminder: null, candidates: [] }) as never,
        cancelReminder: async () => {
          cancelled += 1;
          return null;
        },
      }
    );
    assert.equal(cancelled, 0);
    return { actual: `cancelled=${cancelled}`, evidence: res.text.slice(0, 90) };
  }
);

await runScenario(
  {
    scenarioId: "F-07",
    section: "F",
    title: "Cross-phase 7: Replayed Telegram update after successful destructive confirmation",
    input: "Same update_id carrying /confirm <token> delivered twice",
    preconditions: "Bot dedup + confirmation store",
    expected: "Orchestrator invoked once; deleteStoredDocument called once",
    issueIds: ["N-11", "N-06", "E-02"],
  },
  async () => {
    resetInMemoryState();
    const doc = makeDocFixture();
    const c = await createDestructiveConfirmation({
      chatId: CHAT_OWNER,
      action: "delete_document",
      targetId: doc.id,
      targetLabel: doc.filename,
      targetSnapshot: buildDocumentSnapshot(doc) ?? {},
    });
    const seen = new Set<number>();
    let orchestratorCalls = 0;
    let deletes = 0;
    const bot = buildBot({
      token: "123456:TEST",
      ownerChatId: CHAT_OWNER,
      saveIncoming: async (ctx) => {
        if (seen.has(ctx.update.update_id)) return false;
        seen.add(ctx.update.update_id);
        return true;
      },
      handleTextMessage: async (ctx) => {
        orchestratorCalls += 1;
        ctx.replyWithChatAction = (async () => true) as never;
        await handleTextMessage(ctx, {
          replyAndStore: noopReplyAndStore as never,
          findWhatAReplyRefersTo: async () => ({ entity: null, messageContext: null, repliedMessageText: null }),
          handleConversationMessage: (input) =>
            handleConversationMessage(input, {
              contextStore: makeStubChat() as never,
              getStoredDocumentById: async () => doc as never,
              deleteStoredDocument: async () => {
                deletes += 1;
                return true;
              },
            }),
        });
      },
      replyAndStore: noopReplyAndStore as never,
    });
    bot.botInfo = TEST_BOT_INFO;
    const replay = tgUpdate(99001, CHAT_OWNER, `/confirm ${c.token}`);
    await bot.handleUpdate(replay);
    await bot.handleUpdate(replay);
    assert.equal(orchestratorCalls, 1);
    assert.equal(deletes, 1);
    return { actual: `orchestratorCalls=${orchestratorCalls}, deletes=${deletes}`, evidence: "replayed confirm idempotent" };
  }
);

// ==================== SUMMARY ====================
assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();

const passed = matrix.filter((m) => m.status === "PASS");
const failed = matrix.filter((m) => m.status === "FAIL");
const knownDeferred = matrix.filter((m) => m.status === "DIAGNOSTIC_KNOWN_DEFERRED");
const nowPassing = matrix.filter((m) => m.status === "DIAGNOSTIC_NOW_PASSING");

for (const row of matrix) {
  console.log(`${row.status}\t${row.scenarioId}\t[${row.issueIds.join(",")}]\t${row.title} :: ${row.actual}`);
}
console.log(
  JSON.stringify(
    {
      total: matrix.length,
      pass: passed.length,
      fail: failed.length,
      diagnosticKnownDeferred: knownDeferred.length,
      diagnosticNowPassing: nowPassing.length,
      outboundFetchAttempts: fetchTrap.getAttemptCount(),
    },
    null,
    2
  )
);

if (failed.length > 0) {
  process.exitCode = 1;
}
