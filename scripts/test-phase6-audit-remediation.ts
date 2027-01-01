import assert from "node:assert/strict";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import { Agent, fetch as undiciFetch } from "undici";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase6-audit-remediation");
process.env.TELEGRAM_BOT_TOKEN = "123456:AUDIT_TEST_TOKEN_SECRET_XYZ";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_WEBHOOK_SECRET = "audit-test-webhook-secret-12345";

const [
  { config },
  { analyzeOperationalSafety, resolveIntentDeterministic },
  { handleConversationMessage },
  { normalizeLanguage },
  {
    evaluatePlaybookExecutionGate,
    getMissingCapabilityApprovals,
    RUNTIME_CAPABILITY_MANIFEST,
  },
  { getRegisteredPlaybook, PLAYBOOK_REGISTRY, validateRegistry },
  {
    buildDocumentSnapshot,
    clearDestructiveConfirmationsForTest,
    createDestructiveConfirmation,
    peekDestructiveConfirmationByToken,
  },
  { clearPendingClarificationsForTest },
  { clearConversationTurnsForTest },
  { clearMockExecutions },
  { redactDiagnosticError, redactErrorSummary, redactSensitiveText },
  { safeOperationalError },
  {
    clearGeminiKeyHealthForTest,
    getGeminiKeyHealthSnapshots,
    recordGeminiKeyAuthError,
    setGeminiKeysForTest,
  },
  { clearMemoryUsageForTest, getRecentMemoryUsage, recordAiUsageEntry },
  { sendResendEmail },
  { safeFetchText },
  { buildBot },
  { buildServer, evaluateWebhookStartupConfig },
] = await Promise.all([
  import("../src/config.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/intelligence/interaction/language-normalizer.js"),
  import("../src/intelligence/playbooks/capabilities.js"),
  import("../src/intelligence/playbooks/registry.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/intelligence/interaction/pending-clarification.js"),
  import("../src/intelligence/interaction/history-context.js"),
  import("../src/intelligence/playbooks/executor.js"),
  import("../src/security/redact-error.js"),
  import("../src/scheduler/safe-error.js"),
  import("../src/ai/gemini-keys.js"),
  import("../src/ai/usage-ledger.js"),
  import("../src/email/resend-client.js"),
  import("../src/news/safe-http-fetch.js"),
  import("../src/telegram/bot.js"),
  import("../src/server.js"),
]);

const CHAT_OWNER = 4242;
const CHAT_OTHER = 9999;
const DOC_A = "11111111-1111-4111-8111-111111111111";

function resetState() {
  clearDestructiveConfirmationsForTest();
  clearPendingClarificationsForTest();
  clearConversationTurnsForTest();
  clearMockExecutions();
}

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

function makeDocFixture() {
  return {
    id: DOC_A,
    chatId: CHAT_OWNER,
    filename: "important.pdf",
    mimeType: "application/pdf",
    sha256: "abc123",
    sizeBytes: 256,
    status: "ready" as const,
    extractedText: "Confidential report",
    summary: "Confidential report",
    pageCount: 1,
    createdAt: new Date("2026-12-30T10:00:00.000Z"),
    updatedAt: new Date("2026-12-30T10:00:00.000Z"),
  };
}

function makeAiDeleteStub(originalText: string, confidence = 0.96) {
  let calls = 0;
  const fn = async () => {
    calls += 1;
    return {
      interpretation: {
        originalText,
        interpretedText: originalText,
        normalizedText: originalText,
        intent: "DELETE_DOCUMENT" as const,
        entities: {},
        parameters: { documentId: DOC_A },
        contextReferences: [],
        communicativePurpose: "request_action" as const,
        tone: "serious" as const,
        languageStyle: "standard" as const,
        ambiguities: [],
        confidence,
        requiresClarification: false,
        suggestedCapability: null,
        suggestedPlaybook: null,
        evidence: ["audit-stub"],
        reasoningSummary: "audit-stub",
      },
      rawText: "{}",
      model: "audit-stub",
      promptVersion: "2",
      schemaVersion: "language-interpretation-v2",
      durationMs: 1,
      provider: "gemini" as const,
      estimatedCostUsd: 0,
    };
  };
  return { fn, getCalls: () => calls };
}

// ---------------------------------------------------------------------------
// 1. F-NEW-01 (Critical): Hedged / undecided / advice / reported-past safety
// ---------------------------------------------------------------------------
{
  const blockedPhrases = [
    `I might delete document ${DOC_A}`,
    `I may delete document ${DOC_A}`,
    `Maybe I should delete document ${DOC_A}`,
    `Perhaps I'll delete document ${DOC_A}`,
    `Should I delete document ${DOC_A}?`,
    `What do you think about deleting document ${DOC_A}?`,
    `I'm considering deleting document ${DOC_A} and haven't decided yet`,
    `I thought about deleting document ${DOC_A}`,
    `Someone told me I should delete document ${DOC_A}`,
    `I accidentally deleted document ${DOC_A} yesterday`,
    `I might delete document ${DOC_A}. Actually, delete it now — not sure yet.`,
    `Cancel the reminder unless I change my mind.`,
    `Delete document ${DOC_A} unless I change my mind.`,
    `Show me how the delete operation works for document ${DOC_A}.`,
    `What happens if someone cancels reminder 1?`,
    `I'm torn on whether to delete document ${DOC_A}.`,
    `Can I delete document ${DOC_A}?`,
    `Do I need to delete document ${DOC_A}?`,
    `I'd probably delete document ${DOC_A}`,
    `Delete document ${DOC_A} maybe?`,
    `Wait, did I already delete document ${DOC_A}?`,
  ];

  for (const text of blockedPhrases) {
    resetState();
    const safety = analyzeOperationalSafety(text);
    assert.notEqual(safety.kind, "none", `Expected non-none safety for: ${text}`);
    const det = resolveIntentDeterministic(text);
    assert.ok(det);
    assert.equal(det.intent, "GENERAL_CONVERSATION", `Expected safe downgrade deterministically for: ${text}`);

    const stub = makeAiDeleteStub(text, 0.98);
    let deleted = 0;
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text },
      {
        contextStore: makeStubChat() as never,
        aiEnabled: true,
        interpretLanguageUnderstanding: stub.fn as never,
        getStoredDocumentById: async () => makeDocFixture() as never,
        deleteStoredDocument: async () => {
          deleted += 1;
          return true;
        },
      }
    );
    assert.equal(deleted, 0);
    assert.equal(stub.getCalls(), 0, `AI must not be invoked on hedged/safety-downgraded text: ${text}`);
    assert.equal(/CONFIRM\s+[0-9a-f-]{36}/i.test(res.text), false, `Confirmation must not issue for: ${text}`);
  }

  for (const explainText of [
    "Show me how the delete operation works.",
    "Explain how reminder cancellation works.",
  ]) {
    const safety = analyzeOperationalSafety(explainText);
    assert.equal(safety.kind, "explanatory", `Expected explanatory safety for: ${explainText}`);
    const det = resolveIntentDeterministic(explainText);
    assert.equal(det?.intent, "GENERAL_CONVERSATION");
  }

  // Positive explicit controls & decisive override still resolve properly
  for (const explicitText of [
    `Delete document ${DOC_A}`,
    `Can you delete document ${DOC_A}?`,
    `I am certain. Delete document ${DOC_A}.`,
    `I might delete document ${DOC_A}. Actually, delete it now.`,
  ]) {
    resetState();
    const res = await handleConversationMessage(
      { chatId: CHAT_OWNER, text: explicitText },
      {
        contextStore: makeStubChat() as never,
        getStoredDocumentById: async () => makeDocFixture() as never,
      }
    );
    assert.equal(res.intent.intent, "DELETE_DOCUMENT", `Positive control failed: ${explicitText}`);
    assert.match(res.text, /CONFIRM\s+[0-9a-f-]{36}/i, `Expected confirmation prompt for: ${explicitText}`);
  }
  const politeCancel = resolveIntentDeterministic("Could you cancel reminder 1?");
  assert.equal(politeCancel?.intent, "CANCEL_REMINDER");
}

// ---------------------------------------------------------------------------
// 2. F-01 (Critical): Central Playbook Execution Gate Approval Enforcement
// ---------------------------------------------------------------------------
{
  const docEntry = getRegisteredPlaybook("document-intelligence")!;
  const loadedDoc = {
    registry: docEntry,
    frontmatter: {
      id: docEntry.id,
      name: docEntry.name,
      status: docEntry.status,
      version: docEntry.version,
      description: docEntry.description,
      intents: [...docEntry.intents],
      requiredCapabilities: [...docEntry.requiredCapabilities],
      toolboxAssets: [...docEntry.toolboxAssetIds],
      qualityChecks: [...docEntry.qualityCheckIds],
      requiresOwnerApprovalFor: [...docEntry.requiresOwnerApprovalFor],
    },
    body: "# doc",
    filePath: `/playbooks/${docEntry.relativePath}`,
    validatedAssets: [...docEntry.toolboxAssetIds],
  };

  // Missing approval in default execute mode
  const gMissing = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
  });
  assert.equal(gMissing.allowed, false);
  if (!gMissing.allowed) assert.equal(gMissing.code, "approval_required");

  // Mismatched action
  const gMismatch = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "cancel_reminder",
  });
  assert.equal(gMismatch.allowed, false);
  if (!gMismatch.allowed) assert.equal(gMismatch.code, "approval_mismatch");

  // Capability-level undeclared approval on hypothetical playbook using document_delete
  const missingCaps = getMissingCapabilityApprovals(["document_delete"], []);
  assert.deepEqual(missingCaps, ["delete_document"]);
  const undeclaredCapEntry = { ...docEntry, requiresOwnerApprovalFor: [] };
  const gUndeclaredCap = evaluatePlaybookExecutionGate({
    intent: "SEARCH_DOCUMENTS",
    playbookEntry: undeclaredCapEntry,
    loadedPlaybook: {
      ...loadedDoc,
      registry: undeclaredCapEntry,
      frontmatter: { ...loadedDoc.frontmatter, requiresOwnerApprovalFor: [] },
    },
  });
  assert.equal(gUndeclaredCap.allowed, false);
  if (!gUndeclaredCap.allowed) assert.equal(gUndeclaredCap.code, "approval_undeclared");

  // Invalid / expired / wrong owner / wrong target / bad snapshot / snapshot drift contexts
  const baseCtx = {
    status: "confirmed",
    chatId: CHAT_OWNER,
    expectedChatId: CHAT_OWNER,
    targetId: DOC_A,
    expectedTargetId: DOC_A,
    targetSnapshot: buildDocumentSnapshot(makeDocFixture())!,
    snapshotVerified: true,
    expiresAt: new Date(Date.now() + 60_000),
    now: new Date(),
  };

  const gBadStatus = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: { ...baseCtx, status: "pending" },
  });
  assert.equal(!gBadStatus.allowed && gBadStatus.code, "approval_invalid");

  const gExpired = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: { ...baseCtx, expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(!gExpired.allowed && gExpired.code, "approval_expired");

  const gWrongOwner = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: { ...baseCtx, chatId: CHAT_OTHER },
  });
  assert.equal(!gWrongOwner.allowed && gWrongOwner.code, "approval_wrong_owner");

  const gWrongTarget = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: { ...baseCtx, targetId: "22222222-2222-4222-8222-222222222222" },
  });
  assert.equal(!gWrongTarget.allowed && gWrongTarget.code, "approval_wrong_target");

  const gBadSnap = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: { ...baseCtx, targetSnapshot: {} },
  });
  assert.equal(!gBadSnap.allowed && gBadSnap.code, "approval_snapshot_invalid");

  const gSnapDrift = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: { ...baseCtx, snapshotVerified: false },
  });
  assert.equal(!gSnapDrift.allowed && gSnapDrift.code, "approval_snapshot_mismatch");

  // Valid confirmation executes cleanly; prepare_confirmation allows prompt prep; non-destructive allowed
  const gAllowedExec = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: baseCtx,
  });
  assert.equal(gAllowedExec.allowed, true);

  const gPrep = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    approvalMode: "prepare_confirmation",
  });
  assert.equal(gPrep.allowed, true);

  const gNonDestructive = evaluatePlaybookExecutionGate({
    intent: "SEARCH_DOCUMENTS",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
  });
  assert.equal(gNonDestructive.allowed, true);

  // Registry invariant validation still passes on production registry & capability manifest
  assert.equal(validateRegistry().ok, true);
  assert.equal(RUNTIME_CAPABILITY_MANIFEST.document_delete?.destructive, true);
  assert.equal(RUNTIME_CAPABILITY_MANIFEST.topic_watcher_delete?.destructive, true);
  assert.equal(RUNTIME_CAPABILITY_MANIFEST.reminder_cancel?.destructive, true);
  assert.deepEqual(
    getMissingCapabilityApprovals(["topic_watcher_delete", "reminder_cancel"], []),
    ["remove_topic_watch", "cancel_reminder"]
  );

  // Execute mode must fail closed when snapshotVerified !== true (even when snapshot object is valid)
  const gUnverifiedSnapshotExec = evaluatePlaybookExecutionGate({
    intent: "DELETE_DOCUMENT",
    playbookEntry: docEntry,
    loadedPlaybook: loadedDoc,
    confirmedDestructiveAction: "delete_document",
    confirmationContext: {
      status: "confirmed",
      chatId: CHAT_OWNER,
      expectedChatId: CHAT_OWNER,
      targetId: DOC_A,
      expectedTargetId: DOC_A,
      targetSnapshot: buildDocumentSnapshot(makeDocFixture())!,
      expiresAt: new Date(Date.now() + 60_000),
      now: new Date(),
    },
  });
  assert.equal(!gUnverifiedSnapshotExec.allowed && gUnverifiedSnapshotExec.code, "approval_snapshot_mismatch");

  // Pre-consume / top gate denial never consumes confirmation token
  resetState();
  const protectedDoc = makeDocFixture();
  const protectedConf = await createDestructiveConfirmation({
    chatId: CHAT_OWNER,
    action: "delete_document",
    targetId: protectedDoc.id,
    targetLabel: protectedDoc.filename,
    targetSnapshot: buildDocumentSnapshot(protectedDoc)!,
  });
  let deniedDeletes = 0;
  const blockedByManifest = await handleConversationMessage(
    { chatId: CHAT_OWNER, text: `CONFIRM ${protectedConf.token}` },
    {
      contextStore: makeStubChat() as never,
      capabilityManifest: {
        ...RUNTIME_CAPABILITY_MANIFEST,
        document_delete: { id: "document_delete", implemented: false, destructive: true, description: "Disabled" },
      },
      getStoredDocumentById: async () => protectedDoc as never,
      deleteStoredDocument: async () => {
        deniedDeletes += 1;
        return true;
      },
    }
  );
  assert.equal(deniedDeletes, 0);
  assert.equal(blockedByManifest.playbookStatus, "blocked");
  const stillPeekable = await peekDestructiveConfirmationByToken({ chatId: CHAT_OWNER, token: protectedConf.token });
  assert.equal(stillPeekable.status, "confirmed", "Denied execution must not consume confirmation token");

  // Telegram slash destructive commands (/docdelete, /watch remove, /remind cancel) obey central gate
  const slashReplies: string[] = [];
  const disabledRegistry = PLAYBOOK_REGISTRY.map((entry) =>
    entry.id === "document-intelligence" ? { ...entry, requiresOwnerApprovalFor: [] } : entry
  );
  const slashGatedBot = buildBot({
    token: "123456:AUDIT_TEST_TOKEN_SECRET_XYZ",
    ownerChatId: CHAT_OWNER,
    saveIncoming: async () => true,
    replyAndStore: async (_ctx, text) => {
      slashReplies.push(text);
      return { chat: { id: CHAT_OWNER }, message_id: 9000 + slashReplies.length };
    },
    getStoredDocumentById: async () => protectedDoc as never,
    playbookRegistry: disabledRegistry,
  });
  slashGatedBot.botInfo = {
    id: 1,
    is_bot: true,
    first_name: "PIOS",
    username: "pios_audit_bot",
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  } as typeof slashGatedBot.botInfo;
  await slashGatedBot.handleUpdate({
    update_id: 77001,
    message: {
      message_id: 701,
      date: Math.floor(Date.now() / 1000),
      chat: { id: CHAT_OWNER, type: "private" },
      from: { id: CHAT_OWNER, is_bot: false, first_name: "Owner" },
      text: `/docdelete ${DOC_A}`,
    },
  } as never);
  assert.match(slashReplies.at(-1) ?? "", /could not prepare that destructive action safely/i);
  assert.doesNotMatch(slashReplies.at(-1) ?? "", /\/confirm\s+[0-9a-f-]{36}/i);

  // End-to-end confirmation consumption succeeds
  resetState();
  const doc = makeDocFixture();
  const conf = await createDestructiveConfirmation({
    chatId: CHAT_OWNER,
    action: "delete_document",
    targetId: doc.id,
    targetLabel: doc.filename,
    targetSnapshot: buildDocumentSnapshot(doc)!,
  });
  let deleted = 0;
  const execRes = await handleConversationMessage(
    { chatId: CHAT_OWNER, text: `CONFIRM ${conf.token}` },
    {
      contextStore: makeStubChat() as never,
      getStoredDocumentById: async () => doc as never,
      deleteStoredDocument: async () => {
        deleted += 1;
        return true;
      },
    }
  );
  assert.equal(deleted, 1);
  assert.equal(execRes.playbookStatus, "active");
  assert.equal(execRes.execution?.status, "completed");
}

// ---------------------------------------------------------------------------
// 3. F-02 (High): Centralized Secret / Error Redaction
// ---------------------------------------------------------------------------
{
  const secretCases: Array<{ sample: string; forbidden: string }> = [
    { sample: "postgresql://pios:MegaSecretPass99@db.prod.local:5432/pios_prod", forbidden: "MegaSecretPass99" },
    { sample: "https://user:urlpass@service.local/cb?api_key=querySecret&token=tokVal", forbidden: "urlpass" },
    { sample: "https://service.local/cb?api_key=querySecret&token=tokVal", forbidden: "querySecret" },
    { sample: "https://service.local/cb?api_key=querySecret&token=tokVal", forbidden: "tokVal" },
    { sample: "Bearer eyJhbGciOiJIUzI1NiJ9.supersecret.sig", forbidden: "eyJhbGciOiJIUzI1NiJ9" },
    { sample: "Basic dXNlcjpwYXNzd29yZA==", forbidden: "dXNlcjpwYXNzd29yZA==" },
    { sample: "AIzaSyDemoKeyValue123456789012345678901", forbidden: "AIzaSyDemoKeyValue" },
    { sample: "sk-or-v1-1234567890abcdef1234567890abcdef", forbidden: "sk-or-v1-123456" },
    { sample: "sk-proj-1234567890abcdef1234567890", forbidden: "sk-proj-123456" },
    { sample: "re_1234567890abcdef_test", forbidden: "re_12345678" },
    { sample: "tvly-1234567890abcdef", forbidden: "tvly-123456" },
    { sample: "ghp_1234567890abcdefghijklmnop", forbidden: "ghp_123456" },
    { sample: "AKIA1234567890ABCDEF", forbidden: "AKIA123456" },
    { sample: "123456789:ABCDefghIJKLmnopQRSTuvwxYZ12345", forbidden: "ABCDefghIJKL" },
    { sample: "password=topsecret\nInjected-Log: forged", forbidden: "topsecret" },
  ];

  for (const { sample, forbidden } of secretCases) {
    for (const fn of [
      (s: unknown) => redactSensitiveText(s),
      (s: unknown) => redactDiagnosticError(s),
      (s: unknown) => redactErrorSummary(s),
      (s: unknown) => safeOperationalError(s),
      (s: unknown) => {
        setGeminiKeysForTest([
          { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", apiKey: "MY_SLOT_SECRET_VALUE", quotaPool: "p1", configured: true },
        ]);
        try {
          clearGeminiKeyHealthForTest();
          recordGeminiKeyAuthError("gemini-key-1", `${s instanceof Error ? s.message : String(s)} MY_SLOT_SECRET_VALUE`);
          return getGeminiKeyHealthSnapshots().find((k) => k.slot === "gemini-key-1")?.authErrorMessage ?? "";
        } finally {
          clearGeminiKeyHealthForTest();
          setGeminiKeysForTest(null);
        }
      },
    ]) {
      const out = fn(new Error(sample));
      assert.ok(typeof out === "string");
      assert.equal(out.includes("MY_SLOT_SECRET_VALUE"), false);
      assert.equal(out.includes(forbidden), false, `Secret leaked (${forbidden}) in: ${out}`);
      assert.equal(/[\r\n]/.test(out), false, "Must strip log-injection newlines");
    }
  }

  // Known explicit secret redaction + throwing getter + null resilience
  assert.equal(
    redactSensitiveText("leak CUSTOM_SECRET_VALUE_99 here", { knownSecrets: ["CUSTOM_SECRET_VALUE_99"] }).includes(
      "CUSTOM_SECRET_VALUE_99"
    ),
    false
  );
  const throwingErr = {
    get message() {
      throw new Error("boom getter");
    },
  };
  assert.equal(typeof redactSensitiveText(throwingErr), "string");
  assert.equal(redactSensitiveText(null), "unknown error");

  // bot.catch redacts bot tokens embedded in Telegram URLs or error payloads
  const botWithCatch = buildBot({ token: "123456:AUDIT_TEST_TOKEN_SECRET_XYZ", ownerChatId: CHAT_OWNER });
  const caughtLogs: string[] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    caughtLogs.push(args.map(String).join(" "));
  };
  try {
    await botWithCatch.errorHandler({
      error: new Error("Call to https://api.telegram.org/bot123456:AUDIT_TEST_TOKEN_SECRET_XYZ/sendMessage failed"),
      message: "fallback",
    } as never);
    assert.ok(caughtLogs.length >= 1, "Expected bot.catch error handler to log");
    assert.equal(
      caughtLogs.some((line) => line.includes("AUDIT_TEST_TOKEN_SECRET_XYZ")),
      false,
      "bot.catch must redact bot token from logs"
    );
  } finally {
    console.error = origConsoleError;
  }

  // Nested error.cause redaction + usage-ledger + resend-client redaction
  const nestedCauseErr = new Error("outer error message", {
    cause: new Error(
      "postgresql://pios:NestedCauseSecret99@db.local:5432/pios Bearer nestedTokSecret AIzaSyNestedSecret1234567890"
    ),
  });
  for (const r of [
    redactSensitiveText(nestedCauseErr),
    redactDiagnosticError(nestedCauseErr),
    redactErrorSummary(nestedCauseErr) ?? "",
    safeOperationalError(nestedCauseErr),
  ]) {
    assert.equal(r.includes("NestedCauseSecret99"), false);
    assert.equal(r.includes("nestedTokSecret"), false);
    assert.equal(r.includes("AIzaSyNestedSecret"), false);
  }

  clearMemoryUsageForTest();
  await recordAiUsageEntry({
    provider: "openrouter",
    requestedModelId: "test/free",
    actualModelId: null,
    keySlot: "k1",
    quotaPool: "p1",
    task: "conversation",
    costTier: "free",
    status: "unavailable",
    latencyMs: 5,
    errorSummary: "https://svc.local/cb?api_key=leakQuery123 postgresql://u:leakDbPass@db/p",
    fallbackReason: "Bearer leakBearer999",
  });
  const recordedUsage = getRecentMemoryUsage(1)[0]!;
  assert.equal((recordedUsage.errorSummary ?? "").includes("leakQuery123"), false);
  assert.equal((recordedUsage.errorSummary ?? "").includes("leakDbPass"), false);
  assert.equal((recordedUsage.fallbackReason ?? "").includes("leakBearer999"), false);

  await assert.rejects(
    () =>
      sendResendEmail({
        apiKey: "re_secret_resend_key_xyz_99",
        from: "a@b.com",
        to: "c@d.com",
        subject: "test",
        text: "body",
        idempotencyKey: "k-1",
        maxRetries: 0,
        fetchFn: (async () =>
          new Response(JSON.stringify({ message: "Unauthorized re_secret_resend_key_xyz_99" }), {
            status: 401,
          })) as typeof fetch,
      }),
    (err: unknown) =>
      err instanceof Error && !err.message.includes("re_secret_resend_key_xyz_99")
  );
}

// ---------------------------------------------------------------------------
// 4. F-05 (Medium): Regex Alternation Word-Boundary Precedence Fix
// ---------------------------------------------------------------------------
{
  assert.equal(normalizeLanguage("oppotunity").normalized, "opportunity");
  assert.equal(normalizeLanguage("What an oppotunity!").normalized, "What an opportunity!");
  assert.equal(normalizeLanguage("oppotunitys").normalized, "oppotunitys");
  assert.equal(normalizeLanguage("oppotunity123").normalized, "oppotunity123");
  assert.equal(normalizeLanguage("myopportunity").normalized, "myopportunity");
}

// ---------------------------------------------------------------------------
// 5. F-06 (High): Outbound Network Trap (fetch, undici, Agent, http, https)
// ---------------------------------------------------------------------------
{
  const subTrap = installNoExternalFetchTrap("audit-f06-probe");
  const matchesTrap = (re: RegExp) => (err: unknown): boolean => {
    let cur: unknown = err;
    for (let i = 0; i < 4 && cur; i++) {
      if (cur instanceof Error && re.test(cur.message)) return true;
      cur = (cur as { cause?: unknown }).cause;
    }
    return false;
  };
  try {
    await assert.rejects(() => globalThis.fetch("https://example.com/1"), /Unexpected outbound fetch blocked/);
    await assert.rejects(() => undiciFetch("https://example.com/2"), matchesTrap(/Unexpected outbound undici/));
    await assert.rejects(
      () => undiciFetch("https://example.com/3", { dispatcher: new Agent() }),
      matchesTrap(/Unexpected outbound undici/)
    );
    await assert.rejects(
      () =>
        safeFetchText(
          "https://example.com/article",
          {
            timeoutMs: 2000,
            maxBytes: 1024,
            maxRedirects: 0,
            headers: {},
            acceptedContentTypes: ["text/plain", "text/html"],
          },
          { resolveHost: async () => [{ address: "93.184.216.34", family: 4 }] }
        ),
      matchesTrap(/request failed|Unexpected outbound undici|fetch failed/)
    );
    assert.throws(() => http.request("http://example.com/4"), /Unexpected outbound http request blocked/);
    assert.throws(() => http.get("http://example.com/5"), /Unexpected outbound http request blocked/);
    assert.throws(() => https.request("https://example.com/6"), /Unexpected outbound https request blocked/);
    assert.throws(() => https.get("https://example.com/7"), /Unexpected outbound https request blocked/);
    assert.throws(() => http2.connect("https://example.com/8"), /Unexpected outbound http2 connect blocked/);
    assert.throws(() => new globalThis.WebSocket("wss://example.com/9"), /Unexpected outbound WebSocket blocked/);
    assert.equal(subTrap.getAttemptCount(), 10);
  } finally {
    subTrap.restore();
    // Re-install the outer test trap after subTrap restores originals
    fetchTrap.reinstall();
  }
}

// ---------------------------------------------------------------------------
// 6. Section 7 Low: Telegram Webhook Startup Configuration Warning
// ---------------------------------------------------------------------------
{
  assert.equal(
    evaluateWebhookStartupConfig({
      telegramMode: "polling",
      telegramConfigured: false,
      webhookSecret: "",
    }).warning,
    null
  );

  const missingSecret = evaluateWebhookStartupConfig({
    telegramMode: "webhook",
    telegramConfigured: true,
    webhookSecret: "",
  });
  assert.equal(missingSecret.enabled, false);
  assert.match(missingSecret.warning ?? "", /TELEGRAM_WEBHOOK_SECRET/);

  const missingAll = evaluateWebhookStartupConfig({
    telegramMode: "webhook",
    telegramConfigured: false,
    webhookSecret: "",
  });
  assert.equal(missingAll.enabled, false);
  assert.match(missingAll.warning ?? "", /TELEGRAM_BOT_TOKEN/);

  const valid = evaluateWebhookStartupConfig({
    telegramMode: "webhook",
    telegramConfigured: true,
    webhookSecret: "1234567890abcdef",
  });
  assert.deepEqual(valid, { mode: "webhook", enabled: true, warning: null });

  const prevMode = config.TELEGRAM_MODE;
  const prevSecret = config.TELEGRAM_WEBHOOK_SECRET;
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  (config as { TELEGRAM_MODE: "polling" | "webhook" }).TELEGRAM_MODE = "webhook";
  (config as { TELEGRAM_WEBHOOK_SECRET: string }).TELEGRAM_WEBHOOK_SECRET = "";
  try {
    const bot = buildBot({ token: "123456:TEST", ownerChatId: CHAT_OWNER });
    const app = buildServer(bot);
    try {
      assert.ok(
        warnings.some((w) => w.includes("TELEGRAM_WEBHOOK_SECRET") && !w.includes("AUDIT_TEST_TOKEN_SECRET_XYZ")),
        "Expected webhook startup warning without secret leakage"
      );
      const injectRes = await app.inject({ method: "POST", url: "/webhooks/telegram" });
      assert.equal(injectRes.statusCode, 404);
    } finally {
      await app.close();
    }
  } finally {
    console.warn = origWarn;
    (config as { TELEGRAM_MODE: "polling" | "webhook" }).TELEGRAM_MODE = prevMode;
    (config as { TELEGRAM_WEBHOOK_SECRET: string }).TELEGRAM_WEBHOOK_SECRET = prevSecret;
  }
}

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 unmocked outbound HTTP attempts");
fetchTrap.restore();
console.log("Phase 6 audit remediation verification passed (0 outbound HTTP requests).");
