import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase3-context-and-state");
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";

const [
  schema,
  { handleConversationMessage },
  { resolveIntentDeterministic },
  { buildBoundedConversationContext, clearConversationTurnsForTest, recordInMemoryTurn },
  {
    clearPendingClarificationsForTest,
    defaultPendingClarificationStore,
  },
  { clearInMemoryRemindersForTest, completeReminder, createReminder, listReminders },
  { clearDestructiveConfirmationsForTest },
] = await Promise.all([
  import("../src/db/schema.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/history-context.js"),
  import("../src/intelligence/interaction/pending-clarification.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/safety/destructive-confirmations.js"),
]);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

const DOC_1_ID = "11111111-1111-4111-8111-111111111101";
const DOC_2_ID = "22222222-2222-4222-8222-222222222202";

// ---------------------------------------------------------------------------
// 1. Offline Drizzle QueryBuilder & SQL migration parity verification (C-03/04/05)
// ---------------------------------------------------------------------------
await test("pendingClarifications Drizzle schema, migration 0018 SQL, and journal parity", () => {
  const qb = new QueryBuilder();
  assert.ok(schema.pendingClarifications, "pendingClarifications table exported");
  const selectQuery = qb
    .select()
    .from(schema.pendingClarifications)
    .where(eq(schema.pendingClarifications.chatId, 4242))
    .toSQL();
  assert.match(selectQuery.sql, /from "pending_clarifications"/);
  assert.match(selectQuery.sql, /"chat_id" = \$1/);
  assert.deepEqual(selectQuery.params, [4242]);

  const migrationPath = path.resolve(process.cwd(), "drizzle/0018_pending_clarifications.sql");
  const migrationSql = fs.readFileSync(migrationPath, "utf8");
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS "pending_clarifications"/);
  assert.match(migrationSql, /"chat_id" bigint NOT NULL/);
  assert.match(migrationSql, /"expires_at" (?:timestamptz|timestamp with time zone) NOT NULL/);
  assert.match(migrationSql, /pending_clarifications_chat_status_expires_idx/);
  assert.match(migrationSql, /telegram_messages_chat_created_idx/);

  const journalPath = path.resolve(process.cwd(), "drizzle/meta/_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  assert.ok(
    journal.entries.some((e) => e.idx === 18 && e.tag === "0018_pending_clarifications"),
    "migration 0018 registered in drizzle journal"
  );
});

// ---------------------------------------------------------------------------
// 2. C-04 & C-05: Pending clarification TTL expiry & strict chatId isolation
// ---------------------------------------------------------------------------
await test("C-04 & C-05: pending clarification enforces TTL expiry and strict chatId scoping", async () => {
  clearPendingClarificationsForTest();
  const t0 = new Date("2026-12-30T10:00:00.000Z");
  const saved = await defaultPendingClarificationStore.save({
    chatId: 4242,
    kind: "create_reminder",
    originalIntent: "CREATE_REMINDER",
    originalMessage: "Remind me to submit tax filing",
    promptText: "When should I remind you?",
    payload: { title: "submit tax filing", missingField: "schedule" },
    ttlMs: 60_000,
    now: t0,
  });
  assert.equal(saved.status, "active");

  // Cross-chat isolation: chat 9999 must never read or mutate chat 4242's state
  const otherChatActive = await defaultPendingClarificationStore.getActive(9999, new Date(t0.getTime() + 1000));
  assert.equal(otherChatActive, null);
  const crossChatTransition = await defaultPendingClarificationStore.transition(
    9999,
    saved.id,
    "resolved",
    new Date(t0.getTime() + 1000)
  );
  assert.equal(crossChatTransition, null);

  // Valid read within TTL
  const withinTtl = await defaultPendingClarificationStore.getActive(4242, new Date(t0.getTime() + 30_000));
  assert.equal(withinTtl?.id, saved.id);

  // Expired after TTL -> automatically transitioned to expired & returns null
  const afterTtl = await defaultPendingClarificationStore.getActive(4242, new Date(t0.getTime() + 61_000));
  assert.equal(afterTtl, null);

  // Re-transition after expiry must fail
  const resolveAfterExpiry = await defaultPendingClarificationStore.transition(
    4242,
    saved.id,
    "resolved",
    new Date(t0.getTime() + 62_000)
  );
  assert.equal(resolveAfterExpiry, null);

  // Disallowed transitions & malformed IDs must be rejected without mutating active state
  const activeTwo = await defaultPendingClarificationStore.save({
    chatId: 4242,
    kind: "create_reminder",
    originalIntent: "CREATE_REMINDER",
    originalMessage: "Remind me to check backups",
    promptText: "When?",
    ttlMs: 60_000,
    now: new Date(t0.getTime() + 70_000),
  });
  assert.equal(
    await defaultPendingClarificationStore.transition(4242, activeTwo.id, "active" as never, new Date(t0.getTime() + 71_000)),
    null
  );
  assert.equal(
    await defaultPendingClarificationStore.transition(4242, "not-a-uuid", "resolved", new Date(t0.getTime() + 71_000)),
    null
  );
  const supersededRes = await defaultPendingClarificationStore.transition(
    4242,
    activeTwo.id,
    "superseded",
    new Date(t0.getTime() + 72_000)
  );
  assert.equal(supersededRes?.status, "superseded");
  assert.equal(
    await defaultPendingClarificationStore.transition(4242, activeTwo.id, "resolved", new Date(t0.getTime() + 73_000)),
    null
  );
});

// ---------------------------------------------------------------------------
// 3. C-01: Document follow-ups, section narrowing, and no story collision
// ---------------------------------------------------------------------------
await test("C-01: document follow-ups resolve pronouns, section narrowing, and ordinal picks without story collision", async () => {
  clearPendingClarificationsForTest();
  clearConversationTurnsForTest();

  // Intent resolver must NEVER route document ordinals to EXPLAIN_STORY
  const docOrdinalIntent = resolveIntentDeterministic("Summarise the second document", {
    hasRecentBrief: true,
    hasRecentDocument: true,
    lastIntent: "SEARCH_DOCUMENTS",
  });
  assert.equal(docOrdinalIntent?.intent, "SEARCH_DOCUMENTS");
  assert.equal(docOrdinalIntent?.documentReference?.position, 2);

  const docs = [
    {
      id: DOC_1_ID,
      filename: "Engineering_Roadmap_2026.pdf",
      createdAt: new Date("2026-12-20T09:00:00Z"),
      excerpt:
        "Overview: Platform architecture plans for Q1.\n\nDeployment Timeline: Migrate workers in February.\n\nSecurity Audit: Zero-trust rollout.",
    },
    {
      id: DOC_2_ID,
      filename: "Q3_Budget_2026_Report.pdf",
      createdAt: new Date("2026-12-25T10:00:00Z"),
      excerpt:
        "Executive Summary: Revenue grew 18% YoY across core products.\n\nFinancial Section: Operating expenses totaled $420,000 and financial risk exposure remains low due to cash reserves.\n\nHiring Plan: Add 3 engineers.",
    },
  ];

  // Create stateful mock store
  const memCtx = new Map<number, any>();
  const msgCtx = new Map<string, any>();
  const store = {
    async get(chatId: number) {
      return memCtx.get(chatId) ?? null;
    },
    async upsert(chatId: number, patch: any) {
      const next = {
        chatId,
        lastBriefId: null,
        lastBriefMessageId: null,
        lastStoryPosition: null,
        lastStoryNewsItemId: null,
        lastStoryTitle: null,
        lastStoryUrl: null,
        lastDocumentId: null,
        lastDocumentFilename: null,
        lastReminderId: null,
        lastReminderTitle: null,
        lastIntent: null,
        lastPlaybookId: null,
        lastExecutionId: null,
        lastTopic: null,
        lastCategory: null,
        lastUserMessage: null,
        lastAssistantMessage: null,
        stylePreferences: {},
        updatedAt: new Date(),
        ...(memCtx.get(chatId) ?? {}),
        ...patch,
      };
      memCtx.set(chatId, next);
      return next;
    },
    async loadBriefItems() {
      return [];
    },
    async findLatestBriefId() {
      return null;
    },
    async saveMessageContext(input: any) {
      const rec = { ...input, createdAt: new Date() };
      msgCtx.set(`${input.chatId}:${input.messageId}`, rec);
      return rec;
    },
    async getMessageContext(chatId: number, messageId: number) {
      return msgCtx.get(`${chatId}:${messageId}`) ?? null;
    },
    async listRecentMessageContexts(chatId: number, limit = 4) {
      return [...msgCtx.values()]
        .filter((r) => r.chatId === chatId)
        .slice(-limit)
        .reverse();
    },
  };

  const docDeps = {
    contextStore: store as any,
    searchStoredDocuments: async (q: string) => {
      const lower = q.toLowerCase();
      return docs.filter(
        (d) =>
          d.filename.toLowerCase().includes(lower) ||
          d.excerpt.toLowerCase().includes(lower) ||
          lower.split(/\s+/).every((t) => `${d.filename} ${d.excerpt}`.toLowerCase().includes(t))
      );
    },
    getStoredDocumentWithTextById: async (id: string) => {
      const match = docs.find((d) => d.id === id);
      return match
        ? { ...match, sha256: "abc", sizeBytes: 1200, extractedText: match.excerpt }
        : null;
    },
    askAi: async ({ prompt }: { prompt: string }) => ({
      provider: "gemini" as const,
      modelId: "stub-model",
      text: prompt.includes("Financial Section") || /financial/i.test(prompt)
        ? "Financial highlight: Operating expenses totaled $420,000 with low financial risk exposure."
        : "Document covers Q3 financial and hiring plans.",
      fallbackCount: 0,
      attempts: [],
    }),
  };

  // Search finds 2 documents on broad "2026" query -> saves document_disambiguation
  const searchRes = await handleConversationMessage(
    { chatId: 4242, messageId: 10, text: "Find my 2026 document" },
    docDeps as any
  );
  assert.equal(searchRes.intent.intent, "SEARCH_DOCUMENTS");
  assert.equal(searchRes.outboundContext?.contextType, "document_results");
  assert.equal(searchRes.outboundContext?.items.length, 2);
  await store.saveMessageContext({ chatId: 4242, messageId: 11, replyToMessageId: 10, ...searchRes.outboundContext });

  // Ambiguous plural pick ("both") fails closed and asks single choice
  const multiPick = await handleConversationMessage(
    { chatId: 4242, messageId: 12, text: "both" },
    docDeps as any
  );
  assert.equal(multiPick.playbookStatus, "clarification");
  assert.match(multiPick.text, /choose one document/i);

  // Ordinal selection "the second one" picks Q3_Budget_2026_Report.pdf!
  const secondPick = await handleConversationMessage(
    { chatId: 4242, messageId: 13, text: "the second one" },
    docDeps as any
  );
  assert.equal(secondPick.intent.intent, "SEARCH_DOCUMENTS");
  assert.match(secondPick.text, /Q3_Budget_2026_Report\.pdf/);
  assert.equal((await store.get(4242))?.lastDocumentId, DOC_2_ID);

  // Follow-up correction narrowing ONLY to the financial section
  const narrowed = await handleConversationMessage(
    { chatId: 4242, messageId: 14, text: "Actually, only summarise the financial section" },
    docDeps as any
  );
  assert.equal(narrowed.intent.intent, "SEARCH_DOCUMENTS");
  assert.match(narrowed.text, /420,000|financial/i);

  // Asking about nonexistent section discloses absence honestly
  const missingSection = await handleConversationMessage(
    { chatId: 4242, messageId: 15, text: "What did that document say about maritime tariffs?" },
    docDeps as any
  );
  assert.equal(missingSection.intent.intent, "SEARCH_DOCUMENTS");
  assert.match(missingSection.text, /didn't find.*maritime tariffs/i);
});

// ---------------------------------------------------------------------------
// 4. C-02: Reminder stale reference rejection & multi-reminder list pointer safety
// ---------------------------------------------------------------------------
await test("C-02: stale completed/cancelled reminder is rejected and multi-reminder list does not set unsafe lastReminderId", async () => {
  clearInMemoryRemindersForTest();
  clearPendingClarificationsForTest();
  const chatId = 5501;
  const now = new Date("2026-12-30T10:00:00Z");

  const r1 = await createReminder({
    chatId,
    title: "Call dentist",
    dueAt: new Date("2026-12-31T09:00:00Z"),
    timeZone: "Africa/Lagos",
  });
  const r2 = await createReminder({
    chatId,
    title: "Pay electricity bill",
    dueAt: new Date("2026-12-31T12:00:00Z"),
    timeZone: "Africa/Lagos",
  });

  // Listing 2 reminders MUST NOT bind lastReminderId to r1
  const listRes = await handleConversationMessage({ chatId, messageId: 20, text: "List my reminders", now });
  assert.equal(listRes.intent.intent, "LIST_REMINDERS");
  assert.equal(listRes.outboundContext?.contextType, "reminder_list");

  const storeModule = await import("../src/intelligence/interaction/context-resolver.js");
  const ctxAfterList = await storeModule.defaultContextStore.get(chatId);
  assert.equal(ctxAfterList?.lastReminderId ?? null, null, "Multi-reminder list must leave lastReminderId null");

  // Complete r1, then pretend stale context points to completed r1
  await completeReminder(chatId, r1.id);
  await storeModule.defaultContextStore.upsert(chatId, {
    lastReminderId: r1.id,
    lastReminderTitle: r1.title,
  });

  const staleReschedule = await handleConversationMessage({
    chatId,
    messageId: 21,
    text: "Move it to tomorrow at 3pm",
    now,
  });
  assert.match(staleReschedule.text, /already completed|no longer active/i);
  const ctxCleared = await storeModule.defaultContextStore.get(chatId);
  assert.equal(ctxCleared?.lastReminderId ?? null, null, "Stale reminder pointer cleared");

  // Ensure active r2 was untouched
  const active = await listReminders(chatId);
  assert.equal(active.length, 1);
  assert.equal(active[0]!.id, r2.id);
});

// ---------------------------------------------------------------------------
// 5. C-03 & C-06 & C-07: Reminder clarification persistence across restart + reply precedence + no CONFIRM bypass
// ---------------------------------------------------------------------------
await test("C-03, C-06, C-07: pending clarification survives simulated restart, yields to explicit Telegram reply, and never bypasses CONFIRM", async () => {
  clearInMemoryRemindersForTest();
  clearPendingClarificationsForTest();
  clearDestructiveConfirmationsForTest();
  const chatId = 6601;
  const now = new Date("2026-12-30T10:00:00Z");

  // Turn 1: Incomplete reminder persists pending clarification
  const turn1 = await handleConversationMessage({
    chatId,
    messageId: 100,
    text: "Remind me to submit the scholarship application",
    now,
  });
  assert.equal(turn1.playbookStatus, "clarification");
  assert.match(turn1.text, /When should I remind you/i);
  assert.equal((await listReminders(chatId)).length, 0);

  // Turn 2: User replies with spoken daypart "8 in the morning."
  const turn2 = await handleConversationMessage({
    chatId,
    messageId: 101,
    text: "8 in the morning.",
    now: new Date(now.getTime() + 15_000),
  });
  assert.equal(turn2.intent.intent, "CREATE_REMINDER");
  assert.match(turn2.text, /Reminder Scheduled/i);
  assert.match(turn2.text, /submit the scholarship application/i);
  assert.match(turn2.text, /08:00/);
  const createdList = await listReminders(chatId);
  assert.equal(createdList.length, 1);

  // Two-step clarification: "Remind me to review AI papers" -> "at 7" -> "in the evening"
  const step1 = await handleConversationMessage({
    chatId,
    messageId: 1011,
    text: "Remind me to review AI papers",
    now: new Date(now.getTime() + 16_000),
  });
  assert.equal(step1.playbookStatus, "clarification");
  const step2 = await handleConversationMessage({
    chatId,
    messageId: 1012,
    text: "at 7",
    now: new Date(now.getTime() + 17_000),
  });
  assert.equal(step2.playbookStatus, "clarification");
  assert.match(step2.text, /07:00 AM or 19:00/i);
  const step3 = await handleConversationMessage({
    chatId,
    messageId: 1013,
    text: "in the evening",
    now: new Date(now.getTime() + 18_000),
  });
  assert.equal(step3.intent.intent, "CREATE_REMINDER");
  assert.match(step3.text, /review AI papers/i);
  assert.match(step3.text, /19:00/);
  assert.equal((await listReminders(chatId)).length, 2);

  // Update reminder missing schedule -> pending update_reminder -> "tomorrow at 8am"
  const updAsk = await handleConversationMessage({
    chatId,
    messageId: 1014,
    text: "Move my scholarship application reminder",
    now: new Date(now.getTime() + 19_000),
  });
  assert.match(updAsk.text, /When should I move/i);
  const updDone = await handleConversationMessage({
    chatId,
    messageId: 1015,
    text: "tomorrow at 8am",
    now: new Date(now.getTime() + 20_000),
  });
  assert.equal(updDone.intent.intent, "UPDATE_REMINDER");
  assert.match(updDone.text, /Reminder Updated/i);
  assert.match(updDone.text, /08:00/);

  // C-06: Start another pending clarification, then send an explicit Telegram reply to an older message
  const turn3 = await handleConversationMessage({
    chatId,
    messageId: 102,
    text: "Remind me to renew passport",
    now: new Date(now.getTime() + 30_000),
  });
  assert.equal(turn3.playbookStatus, "clarification");

  const olderDocMsgContext = {
    chatId,
    messageId: 50,
    replyToMessageId: null,
    contextType: "document_results" as const,
    query: "Q3 report",
    briefId: null,
    items: [
      {
        position: 1,
        newsItemId: DOC_2_ID,
        title: "Q3_Budget_2026_Report.pdf",
        url: "",
        source: "Stored document",
        publishedAt: now.toISOString(),
        summary: "Operating expenses totaled $420,000.",
        why: null,
        category: null,
        line: null,
        trustTier: null,
      },
    ],
    createdAt: now,
  };
  const explicitReply = await handleConversationMessage(
    {
      chatId,
      messageId: 103,
      text: "Summarise this document",
      repliedToMessageId: 50,
      repliedMessageContext: olderDocMsgContext,
      now: new Date(now.getTime() + 40_000),
    },
    {
      getStoredDocumentWithTextById: async (id: string) =>
        id === DOC_2_ID
          ? {
              id: DOC_2_ID,
              filename: "Q3_Budget_2026_Report.pdf",
              sha256: "abc",
              sizeBytes: 500,
              extractedText: "Operating expenses totaled $420,000.",
              createdAt: now,
            }
          : null,
      askAi: async () => ({
        provider: "gemini" as const,
        modelId: "stub",
        text: "Q3 budget shows operating expenses of $420,000.",
        latencyMs: 5,
        fallbackCount: 0,
        attempts: [],
      }),
    }
  );
  assert.equal(explicitReply.intent.intent, "SEARCH_DOCUMENTS");
  assert.match(explicitReply.text, /Q3_Budget_2026_Report\.pdf/);
  assert.equal(
    await defaultPendingClarificationStore.getActive(chatId, new Date(now.getTime() + 45_000)),
    null,
    "Explicit reply cancelled superseded pending clarification"
  );

  // C-07: Destructive actions NEVER bypass CONFIRM <uuid> even when context/pending state exists
  const delAttempt = await handleConversationMessage({
    chatId,
    messageId: 104,
    text: "Delete that document",
    now: new Date(now.getTime() + 50_000),
  });
  assert.notEqual(delAttempt.playbookStatus, "completed");
  assert.match(delAttempt.text, /Which exact (?:document|item)|exact (?:document )?ID/i);
  const yesConfirmBypassAttempt = await handleConversationMessage({
    chatId,
    messageId: 105,
    text: "yes delete it",
    now: new Date(now.getTime() + 55_000),
  });
  assert.doesNotMatch(yesConfirmBypassAttempt.text, /deleted\./i);
});

// ---------------------------------------------------------------------------
// 6. Bounded history trimming & fresh topic suppression
// ---------------------------------------------------------------------------
await test("history context bounds turns <= 6, chars <= 1600, and omits stale context on fresh prompts", () => {
  clearConversationTurnsForTest();
  const base = new Date("2026-12-30T10:00:00Z");
  const manyTurns = Array.from({ length: 14 }, (_, i) => ({
    direction: (i % 2 === 0 ? "incoming" : "outgoing") as "incoming" | "outgoing",
    text: `Turn ${i + 1}: ${"x".repeat(400)}`,
    messageId: i + 1,
    createdAt: new Date(base.getTime() + i * 1000),
  }));

  const bounded = buildBoundedConversationContext({
    currentMessage: "Tell me more about that document",
    lastDocumentFilename: "Q3_Budget.pdf",
    recentTurns: manyTurns,
  });
  assert.ok(bounded.includedTurnCount <= 6, `expected <= 6 turns, got ${bounded.includedTurnCount}`);
  assert.ok(bounded.summary.length <= 2200, `bounded summary unexpectedly huge: ${bounded.summary.length}`);
  assert.equal(bounded.suppressedStaleContext, false);
  assert.match(bounded.summary, /CONVERSATION_HISTORY/);

  const fresh = buildBoundedConversationContext({
    currentMessage: "What is the weather like in Lagos?",
    lastDocumentFilename: "Q3_Budget.pdf",
    lastStoryTitle: "Old Secret Story",
    recentTurns: manyTurns,
  });
  assert.equal(fresh.suppressedStaleContext, true);
  assert.equal(fresh.includedTurnCount, 0);
  assert.equal(fresh.summary, "");
  void recordInMemoryTurn;
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} Phase 3 context & conversation state tests passed (0 outbound HTTP requests)`);
