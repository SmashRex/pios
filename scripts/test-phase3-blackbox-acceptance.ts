import assert from "node:assert/strict";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase3-blackbox-acceptance");
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";

const [
  { handleConversationMessage },
  { clearInMemoryRemindersForTest, listReminders },
  { clearPendingClarificationsForTest, defaultPendingClarificationStore },
  { clearConversationTurnsForTest },
  { clearDestructiveConfirmationsForTest },
] = await Promise.all([
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/intelligence/interaction/pending-clarification.js"),
  import("../src/intelligence/interaction/history-context.js"),
  import("../src/safety/destructive-confirmations.js"),
]);

const DOC_ALPHA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const DOC_BETA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";

type PersistedBlob = {
  chatContexts: Record<string, any>;
  messageContexts: Record<string, any>;
  pendingClarifications: Record<string, any>;
};

// Simulates real PostgreSQL persistence serialized as JSON across simulated process restarts
function createRestartableStore(blobRef: { json: string | null }) {
  function read(): PersistedBlob {
    if (!blobRef.json) {
      return { chatContexts: {}, messageContexts: {}, pendingClarifications: {} };
    }
    return JSON.parse(blobRef.json) as PersistedBlob;
  }
  function write(data: PersistedBlob) {
    blobRef.json = JSON.stringify(data);
  }

  return {
    async get(chatId: number) {
      const rec = read().chatContexts[String(chatId)];
      return rec ? { ...rec, updatedAt: new Date(rec.updatedAt) } : null;
    },
    async upsert(chatId: number, patch: any) {
      const data = read();
      const prev = data.chatContexts[String(chatId)] ?? {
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
      };
      const updated = { ...prev, ...patch, chatId, updatedAt: new Date().toISOString() };
      data.chatContexts[String(chatId)] = updated;
      write(data);
      return { ...updated, updatedAt: new Date(updated.updatedAt) };
    },
    async loadBriefItems() {
      return [];
    },
    async findLatestBriefId() {
      return null;
    },
    async saveMessageContext(input: any) {
      const data = read();
      const rec = { ...input, createdAt: (input.createdAt ?? new Date()).toISOString() };
      data.messageContexts[`${input.chatId}:${input.messageId}`] = rec;
      write(data);
      return { ...rec, createdAt: new Date(rec.createdAt) };
    },
    async getMessageContext(chatId: number, messageId: number) {
      const rec = read().messageContexts[`${chatId}:${messageId}`];
      return rec ? { ...rec, createdAt: new Date(rec.createdAt) } : null;
    },
    async listRecentMessageContexts(chatId: number, limit = 4) {
      return Object.values(read().messageContexts)
        .filter((r: any) => r.chatId === chatId)
        .map((r: any) => ({ ...r, createdAt: new Date(r.createdAt) }))
        .sort((a: any, b: any) => b.createdAt.getTime() - a.createdAt.getTime() || b.messageId - a.messageId)
        .slice(0, limit);
    },
    async getPendingClarification(chatId: number, now = new Date()) {
      const data = read();
      let changed = false;
      let newest: any = null;
      for (const [id, rec] of Object.entries(data.pendingClarifications)) {
        if (rec.chatId !== chatId || rec.status !== "active") continue;
        if (new Date(rec.expiresAt).getTime() <= now.getTime()) {
          data.pendingClarifications[id] = { ...rec, status: "expired", updatedAt: now.toISOString(), resolvedAt: now.toISOString() };
          changed = true;
          continue;
        }
        if (!newest || new Date(rec.createdAt).getTime() > new Date(newest.createdAt).getTime()) {
          newest = rec;
        }
      }
      if (changed) write(data);
      if (!newest) return null;
      return {
        ...newest,
        createdAt: new Date(newest.createdAt),
        updatedAt: new Date(newest.updatedAt),
        expiresAt: new Date(newest.expiresAt),
        resolvedAt: newest.resolvedAt ? new Date(newest.resolvedAt) : null,
      };
    },
    async savePendingClarification(input: any) {
      const now = input.now ?? new Date();
      const ttlMs = input.ttlMs ?? 10 * 60 * 1000;
      const data = read();
      for (const [id, rec] of Object.entries(data.pendingClarifications)) {
        if (rec.chatId === input.chatId && rec.status === "active") {
          data.pendingClarifications[id] = { ...rec, status: "superseded", updatedAt: now.toISOString(), resolvedAt: now.toISOString() };
        }
      }
      const id = `pending-${Object.keys(data.pendingClarifications).length + 1}`;
      const rec = {
        id,
        chatId: input.chatId,
        kind: input.kind,
        status: "active",
        originalIntent: input.originalIntent,
        originalMessage: input.originalMessage,
        promptText: input.promptText,
        payload: input.payload ?? {},
        repliedToMessageId: input.repliedToMessageId ?? null,
        ttlSeconds: Math.round(ttlMs / 1000),
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
        resolvedAt: null,
      };
      data.pendingClarifications[id] = rec;
      write(data);
      return {
        ...rec,
        createdAt: new Date(rec.createdAt),
        updatedAt: new Date(rec.updatedAt),
        expiresAt: new Date(rec.expiresAt),
        resolvedAt: null,
      };
    },
    async transitionPendingClarification(chatId: number, id: string, status: string, now = new Date()) {
      const data = read();
      const rec = data.pendingClarifications[id];
      if (!rec || rec.chatId !== chatId || rec.status !== "active") return null;
      const next = { ...rec, status, updatedAt: now.toISOString(), resolvedAt: now.toISOString() };
      data.pendingClarifications[id] = next;
      write(data);
      return {
        ...next,
        createdAt: new Date(next.createdAt),
        updatedAt: new Date(next.updatedAt),
        expiresAt: new Date(next.expiresAt),
        resolvedAt: new Date(next.resolvedAt),
      };
    },
    async cancelPendingClarifications(chatId: number, now = new Date()) {
      const data = read();
      let count = 0;
      for (const [id, rec] of Object.entries(data.pendingClarifications)) {
        if (rec.chatId === chatId && rec.status === "active") {
          data.pendingClarifications[id] = { ...rec, status: "cancelled", updatedAt: now.toISOString(), resolvedAt: now.toISOString() };
          count += 1;
        }
      }
      if (count > 0) write(data);
      return count;
    },
  };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

const docs = [
  {
    id: DOC_ALPHA,
    filename: "2026_Annual_Strategy.pdf",
    createdAt: new Date("2026-12-21T08:00:00Z"),
    excerpt:
      "Strategic Pillars: Expand engineering reliability.\n\nFinancial Section: Annual infrastructure budget capped at $120,000.\n\nTimeline: Rollout begins Q1.",
  },
  {
    id: DOC_BETA,
    filename: "Q3_Budget_Risk_Audit.pdf",
    createdAt: new Date("2026-12-28T08:00:00Z"),
    excerpt:
      "Audit Summary (2026): Quarterly spending stayed on target.\n\nFinancial Section: Q3 net margin improved 9% and financial reserves cover 14 months.\n\nCompliance: SOC2 complete.",
  },
];

await test("Black-box E2E session: reminder clarification across restart, cancellation, expiry, chat isolation, docs & AI fallback", async () => {
  clearInMemoryRemindersForTest();
  clearPendingClarificationsForTest();
  clearConversationTurnsForTest();
  clearDestructiveConfirmationsForTest();

  const serializedBlob = { json: null as string | null };
  const tBase = new Date("2026-12-30T09:00:00.000Z"); // 10:00 WAT

  const makeDeps = (store: any, opts?: { failAi?: boolean; malformedAi?: boolean }) => ({
    contextStore: store,
    aiEnabled: Boolean(opts?.failAi || opts?.malformedAi),
    interpretLanguageUnderstanding: async () => {
      if (opts?.failAi) return null;
      if (opts?.malformedAi) return { interpretation: { broken: true } } as any;
      return null;
    },
    searchStoredDocuments: async (q: string) => {
      const lower = q.toLowerCase();
      return docs.filter((d) =>
        lower
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 2 && !["budget", "report", "my", "the"].includes(w) ? true : true)
          .every((t) => `${d.filename} ${d.excerpt}`.toLowerCase().includes(t))
      );
    },
    getStoredDocumentWithTextById: async (id: string) => {
      const d = docs.find((x) => x.id === id);
      return d ? { ...d, sha256: "deadbeef", sizeBytes: 400, extractedText: d.excerpt } : null;
    },
    askAi: async ({ prompt }: { prompt: string }) => {
      if (opts?.failAi) throw new Error("Simulated AI outage");
      return {
        provider: "gemini" as const,
        modelId: "stub-model",
        text: /financial/i.test(prompt)
          ? "Financial summary: Q3 net margin improved 9% with 14 months of cash reserves."
          : `Grounded response for: ${prompt.slice(0, 60)}`,
        fallbackCount: 0,
        attempts: [],
      };
    },
  });

  // --- Process instance #1 ---
  {
    const store1 = createRestartableStore(serializedBlob);
    const deps1 = makeDeps(store1);

    // 1. Ambiguous reminder -> saved in persistent pending store
    const r1 = await handleConversationMessage(
      { chatId: 4242, messageId: 1, text: "Remind me to send board update", now: tBase },
      deps1 as any
    );
    assert.equal(r1.playbookStatus, "clarification");
  }

  // --- Process instance #2 (simulated restart reading ONLY serialized JSON) ---
  {
    const store2 = createRestartableStore(serializedBlob);
    const deps2 = makeDeps(store2, { failAi: true }); // AI fails on follow-up — must still resume deterministically!

    // 2. Unauthorized other chat tries to hijack pending clarification -> isolated!
    const hijack = await handleConversationMessage(
      { chatId: 9999, messageId: 2, text: "8 in the morning.", now: new Date(tBase.getTime() + 10_000) },
      deps2 as any
    );
    assert.equal((await listReminders(4242)).length, 0);
    assert.equal((await listReminders(9999)).length, 0);
    assert.doesNotMatch(hijack.text, /board update/i);

    // 3. Real owner completes pending reminder even when AI is down!
    const r2 = await handleConversationMessage(
      { chatId: 4242, messageId: 3, text: "8 in the morning.", now: new Date(tBase.getTime() + 20_000) },
      deps2 as any
    );
    assert.equal(r2.intent.intent, "CREATE_REMINDER");
    assert.match(r2.text, /send board update/i);
    assert.equal((await listReminders(4242)).length, 1);

    // 4. Start another clarification, then cancel with "never mind"
    await handleConversationMessage(
      { chatId: 4242, messageId: 4, text: "Remind me to water plants", now: new Date(tBase.getTime() + 30_000) },
      deps2 as any
    );
    const cancelRes = await handleConversationMessage(
      { chatId: 4242, messageId: 5, text: "never mind", now: new Date(tBase.getTime() + 40_000) },
      deps2 as any
    );
    assert.equal(cancelRes.playbookStatus, "clarification_cancelled");
    assert.equal((await listReminders(4242)).length, 1);

    // 5. Start another clarification, wait past TTL -> must NOT resume
    await handleConversationMessage(
      { chatId: 4242, messageId: 6, text: "Remind me to book flights", now: new Date(tBase.getTime() + 50_000) },
      deps2 as any
    );
    const expiredReply = await handleConversationMessage(
      {
        chatId: 4242,
        messageId: 7,
        text: "8 in the morning.",
        now: new Date(tBase.getTime() + 20 * 60_000),
      },
      deps2 as any
    );
    assert.doesNotMatch(expiredReply.text, /book flights/i);
    assert.equal((await listReminders(4242)).length, 1);
  }

  // --- Process instance #3: Document search -> ordinal disambiguation -> section refinement -> unrelated topic ---
  {
    const store3 = createRestartableStore(serializedBlob);
    const deps3 = makeDeps(store3);

    const docSearch = await handleConversationMessage(
      { chatId: 4242, messageId: 8, text: "Find my 2026 financial document", now: new Date(tBase.getTime() + 21 * 60_000) },
      deps3 as any
    );
    assert.equal(docSearch.intent.intent, "SEARCH_DOCUMENTS");
    if (docSearch.outboundContext) {
      await store3.saveMessageContext({
        chatId: 4242,
        messageId: 9,
        replyToMessageId: 8,
        ...docSearch.outboundContext,
      });
    }

    const pickSecond = await handleConversationMessage(
      { chatId: 4242, messageId: 10, text: "the second option", now: new Date(tBase.getTime() + 22 * 60_000) },
      deps3 as any
    );
    assert.equal(pickSecond.intent.intent, "SEARCH_DOCUMENTS");
    assert.match(pickSecond.text, /Q3_Budget_Risk_Audit\.pdf/);

    const narrow = await handleConversationMessage(
      {
        chatId: 4242,
        messageId: 11,
        text: "Actually, only summarise the financial section",
        now: new Date(tBase.getTime() + 23 * 60_000),
      },
      deps3 as any
    );
    assert.equal(narrow.intent.intent, "SEARCH_DOCUMENTS");
    assert.match(narrow.text, /9%|financial/i);

    // 6. Fresh unrelated topic must NOT inherit Q3 budget doc or reminder state
    const freshWeather = await handleConversationMessage(
      {
        chatId: 4242,
        messageId: 12,
        text: "What is the weather like today?",
        now: new Date(tBase.getTime() + 24 * 60_000),
      },
      deps3 as any
    );
    assert.equal(freshWeather.intent.intent, "GENERAL_CONVERSATION");
    assert.doesNotMatch(freshWeather.text, /Q3_Budget_Risk_Audit|board update/i);

    // 7. Malformed AI interpretation object degrades safely instead of crashing
    const depsMalformed = makeDeps(store3, { malformedAi: true });
    const safeDegrade = await handleConversationMessage(
      {
        chatId: 4242,
        messageId: 13,
        text: "Could you look into that earlier note for me?",
        now: new Date(tBase.getTime() + 25 * 60_000),
      },
      depsMalformed as any
    );
    assert.ok(safeDegrade.text.length > 0);
    assert.equal(safeDegrade.intent.intent, "GENERAL_CONVERSATION");
  }

  void defaultPendingClarificationStore;
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} Phase 3 black-box acceptance test(s) passed (0 outbound HTTP requests)`);
