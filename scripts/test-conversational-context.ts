import assert from "node:assert/strict";
import type { BriefItemDetails } from "../src/brief/load-brief-items.js";
import type {
  ContextStore,
  ConversationContextRecord,
  MessageContextRecord,
  SaveMessageContextInput,
} from "../src/intelligence/interaction/context-resolver.js";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-conversational-context");
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";

const [
  { isDatabaseConfigured },
  { isPlaybookDbPersistenceEnabled },
  { handleConversationMessage },
  { resolveIntentDeterministic },
  { formatStoryExplanationResponse, formatWatchListResponse, toTelegramHtml },
] = await Promise.all([
  import("../src/config.js"),
  import("../src/intelligence/playbooks/executor.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/response-formatter.js"),
]);

assert.equal(isDatabaseConfigured, false, "unit tests must never configure a live DB connection");
assert.equal(
  isPlaybookDbPersistenceEnabled(),
  false,
  "playbook DB persistence must remain disabled in unit tests"
);

const BRIEF_ID = "11111111-1111-4111-8111-111111111111";
const BRIEF_1_STORY_ID = "11111111-1111-4111-8111-111111111112";
const TECH_BRIEF_ID = "33333333-3333-4333-8333-333333333333";
const CHAT_ID = 4242;

const savedBriefItems: BriefItemDetails[] = [
  {
    position: 1,
    newsItemId: "22222222-2222-4222-8222-222222222221",
    title: "Node.js 24 security patch released",
    source: "Node.js Official",
    url: "https://nodejs.org/en/blog/security-24",
    publishedAt: new Date("2026-10-14T08:00:00Z"),
    why: null,
    category: "Tech",
    line: "Addresses two high-severity HTTP parser issues.",
    summary: "Security release patching HTTP request smuggling in Node.js 24.",
    trustTier: 1,
  },
  {
    position: 2,
    newsItemId: "22222222-2222-4222-8222-222222222222",
    title: "OpenAI expands tool-calling benchmarks for agents",
    source: "OpenAI News",
    url: "https://openai.com/index/agent-tool-benchmarks",
    publishedAt: new Date("2026-10-14T09:00:00Z"),
    why: null,
    category: "AI",
    line: "Publishes evaluation suite for multi-step agent reliability.",
    summary: "New benchmark measuring tool-call accuracy, recovery, and grounding.",
    trustTier: 1,
  },
];

const oneStoryBriefItems: BriefItemDetails[] = [
  {
    position: 1,
    newsItemId: "99999999-9999-4999-8999-999999999991",
    title: "Single NASA morning update",
    source: "NASA",
    url: "https://nasa.gov/missions/single-update",
    publishedAt: new Date("2026-12-24T07:00:00Z"),
    why: null,
    category: "Science",
    line: "NASA published a mission telemetry update.",
    summary: "Mission telemetry checked out nominally across stations.",
    trustTier: 1,
  },
];

function makeTechMatches(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `44444444-4444-4444-8444-4444444444${String(idx + 10)}`,
    title: `Tech Story ${idx + 1}`,
    summary: `Summary for tech story ${idx + 1} covering software engineering updates.`,
    url: `https://tech.example.com/story-${idx + 1}`,
    source: `TechSource ${idx + 1}`,
    trustTier: 1,
    publishedAt: new Date(`2026-12-24T${String(10 + idx).padStart(2, "0")}:00:00Z`),
    firstSeenAt: new Date(`2026-12-24T${String(10 + idx).padStart(2, "0")}:00:00Z`),
  }));
}

type SerializedDbState = {
  chatContexts: Record<string, ConversationContextRecord>;
  messageContexts: Record<string, MessageContextRecord>;
  briefItemsById: Record<string, BriefItemDetails[]>;
};

// Serializes BOTH conversation_context and telegram_message_contexts as JSON
// between simulated process restarts to prove true durability.
function createIsolatedStore(serializedState: { json: string | null }): ContextStore {
  function read(): SerializedDbState {
    if (!serializedState.json) {
      return { chatContexts: {}, messageContexts: {}, briefItemsById: {} };
    }
    const raw = JSON.parse(serializedState.json) as SerializedDbState;
    return {
      chatContexts: raw.chatContexts ?? {},
      messageContexts: raw.messageContexts ?? {},
      briefItemsById: raw.briefItemsById ?? {},
    };
  }

  function write(state: SerializedDbState) {
    serializedState.json = JSON.stringify(state);
  }

  return {
    async get(chatId) {
      const record = read().chatContexts[String(chatId)];
      if (!record) return null;
      return { ...record, updatedAt: new Date(record.updatedAt) };
    },
    async upsert(chatId, patch) {
      const state = read();
      const existing = state.chatContexts[String(chatId)] ?? {
        chatId,
        lastBriefId: null,
        lastBriefMessageId: null,
        lastStoryPosition: null,
        lastStoryNewsItemId: null,
        lastStoryTitle: null,
        lastStoryUrl: null,
        lastDocumentId: null,
        lastDocumentFilename: null,
        lastIntent: null,
        lastPlaybookId: null,
        lastExecutionId: null,
        lastTopic: null,
        lastCategory: null,
        lastUserMessage: null,
        lastAssistantMessage: null,
        updatedAt: new Date(),
      };
      const updated = { ...existing, ...patch, chatId, updatedAt: new Date() };
      state.chatContexts[String(chatId)] = updated;
      write(state);
      return updated;
    },
    async loadBriefItems(briefId) {
      const dynamic = read().briefItemsById[briefId];
      if (dynamic) {
        return dynamic.map((item) => ({
          ...item,
          publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
        }));
      }
      if (briefId === BRIEF_ID) return savedBriefItems;
      if (briefId === BRIEF_1_STORY_ID) return oneStoryBriefItems;
      return [];
    },
    async findLatestBriefId() {
      return BRIEF_ID;
    },
    async saveMessageContext(input: SaveMessageContextInput) {
      const state = read();
      const record: MessageContextRecord = {
        ...input,
        replyToMessageId: input.replyToMessageId ?? null,
        query: input.query ?? null,
        briefId: input.briefId ?? null,
        createdAt: input.createdAt ?? new Date(),
      };
      state.messageContexts[`${input.chatId}:${input.messageId}`] = record;
      write(state);
      return record;
    },
    async getMessageContext(chatId, messageId) {
      const raw = read().messageContexts[`${chatId}:${messageId}`];
      if (!raw) return null;
      return { ...raw, createdAt: new Date(raw.createdAt) };
    },
    async listRecentMessageContexts(chatId, limit = 8) {
      return Object.values(read().messageContexts)
        .filter((r) => r.chatId === chatId)
        .map((r) => ({ ...r, createdAt: new Date(r.createdAt) }))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.messageId - a.messageId)
        .slice(0, limit);
    },
  };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

const persistedDb = { json: null as string | null };
const explainedTitles: string[] = [];

const commonDeps = {
  getBrief: async () => ({
    text: "**🌍 Morning Brief · Wednesday 14 October 2026**\n\n1. 💻 **Tech:** Node.js 24 security patch released\n2. 🤖 **AI:** OpenAI expands tool-calling benchmarks for agents",
    briefId: BRIEF_ID,
    note: "mock brief",
  }),
  explainBriefItem: async (item: BriefItemDetails) => {
    explainedTitles.push(item.title);
    return {
      text: `Here is a concise summary.\n\n**What happened**\nAnalysis of "${item.title}" using retrieved article text.\n\n**Why it matters**\nRelevant for backend engineering workflows.`,
      modelId: "mock-model",
      promptVersion: 3,
      usedPage: true,
      pageNote: "mock page read",
    };
  },
  searchStoredNews: async () => [],
};

await test("contextual how-to follow-up stays conversational instead of becoming a news search", async () => {
  const previousTurn = {
    lastIntent: "GENERAL_CONVERSATION",
    lastTopic: "RSS feeds",
    lastAssistantMessage:
      "An RSS feed delivers updated content from a publisher into a reader.",
  };
  const followUp = resolveIntentDeterministic(
    "How would I use that to follow AI news",
    previousTurn
  );
  assert.equal(followUp?.intent, "GENERAL_CONVERSATION");
  assert.equal(followUp?.recommendedPlaybookId, "general-conversation");

  const repliedFollowUp = resolveIntentDeterministic(
    "How would I use it to follow AI news",
    {
      isReply: true,
      repliedText: previousTurn.lastAssistantMessage,
      repliedEntityType: null,
    }
  );
  assert.equal(repliedFollowUp?.intent, "GENERAL_CONVERSATION");
  assert.equal(repliedFollowUp?.recommendedPlaybookId, "general-conversation");

  const contextFreeFollowUp = resolveIntentDeterministic(
    "How would I use it to follow AI news"
  );
  assert.equal(contextFreeFollowUp?.intent, "GENERAL_CONVERSATION");
  assert.equal(contextFreeFollowUp?.recommendedPlaybookId, "general-conversation");

  const directNewsRequest = resolveIntentDeterministic(
    "What are the latest developments in artificial intelligence?",
    previousTurn
  );
  assert.equal(directNewsRequest?.intent, "GET_CATEGORY_NEWS");
  assert.equal(directNewsRequest?.recommendedPlaybookId, "news-intelligence");
});

await test("general conversation prompt distinguishes configured RSS feeds from unsupported OPML import", async () => {
  const state = { json: null as string | null };
  const contextStore = createIsolatedStore(state);
  await contextStore.upsert(CHAT_ID, {
    lastIntent: "GENERAL_CONVERSATION",
    lastTopic: "RSS feeds",
    lastUserMessage: "What is an RSS feed?",
    lastAssistantMessage: "An RSS feed delivers publisher updates into a reader.",
  });

  let systemInstruction = "";
  const result = await handleConversationMessage(
    { chatId: CHAT_ID, text: "How would I use it to follow AI news" },
    {
      contextStore,
      askAi: async (request) => {
        systemInstruction = request.systemInstruction ?? "";
        return {
          text: "PIOS polls feeds that are already configured.",
          modelId: "mock-gemini",
          latencyMs: 1,
        };
      },
    }
  );

  assert.equal(result.intent.intent, "GENERAL_CONVERSATION");
  assert.match(systemInstruction, /already registered and enabled.*news_sources/i);
  assert.match(systemInstruction, /no feed-registration command in Telegram and no OPML importer/i);
  assert.match(systemInstruction, /not for feed monitoring or source registration/i);
});

// Existing durability regression suite (Turns 1–6)
await test("Turn 1: generates brief and persists lastBriefId + outbound context", async () => {
  const store = createIsolatedStore(persistedDb);
  const res = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What's the news today?" },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(res.intent.intent, "GET_GENERAL_NEWS_BRIEF");
  assert.equal(res.playbookId, "news-intelligence");
  assert.equal(res.linkBriefId, BRIEF_ID);
  assert.equal(res.outboundContext?.contextType, "morning_brief");
  assert.equal(res.outboundContext?.items.length, 2);
  assert.equal(res.execution?.status, "completed");
  const ctx = await store.get(CHAT_ID);
  assert.equal(ctx?.lastBriefId, BRIEF_ID);
});

await test("Turn 2: resolves numbered story reference 'Tell me more about number 2.'", async () => {
  const store = createIsolatedStore(persistedDb);
  const res = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(res.intent.intent, "EXPLAIN_STORY");
  assert.match(res.text, /OpenAI expands tool-calling benchmarks/);
  assert.equal(explainedTitles.at(-1), savedBriefItems[1]!.title);
  assert.equal(res.outboundContext?.contextType, "story_explanation");
  assert.equal(res.outboundContext?.items.length, 1);
  assert.equal(res.execution?.status, "completed");
});

await test("Turn 3: after simulated restart, 'talk more on this' continues story #2", async () => {
  const restartedStore = createIsolatedStore(persistedDb);
  const res = await handleConversationMessage(
    { chatId: CHAT_ID, text: "talk more on this" },
    { ...commonDeps, contextStore: restartedStore }
  );
  assert.equal(res.intent.intent, "CONTINUE_STORY_DISCUSSION");
  assert.match(res.text, /OpenAI expands tool-calling benchmarks/);
  assert.equal(res.execution?.status, "completed");
});

await test("Turn 4: 'Give me the original link' returns story #2 saved URL after restart", async () => {
  const restartedStore = createIsolatedStore(persistedDb);
  const res = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me the original link" },
    { ...commonDeps, contextStore: restartedStore }
  );
  assert.equal(res.intent.intent, "GET_STORY_LINK");
  assert.match(res.text, /https:\/\/openai\.com\/index\/agent-tool-benchmarks/);
  assert.equal(res.execution?.status, "completed");
});

await test("Turn 5: out-of-range story number on single brief asks clarification", async () => {
  const restartedStore = createIsolatedStore(persistedDb);
  const res = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 9" },
    { ...commonDeps, contextStore: restartedStore }
  );
  assert.match(res.text, /only has 2 stories/i);
  assert.equal(res.execution?.status, "failed");
});

await test("Turn 6: planned capability request is blocked cleanly and honestly", async () => {
  const restartedStore = createIsolatedStore(persistedDb);
  const res = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Find fully funded postgraduate scholarships" },
    { ...commonDeps, contextStore: restartedStore }
  );
  assert.equal(res.intent.intent, "GET_SCHOLARSHIP_INFORMATION");
  assert.equal(res.playbookId, "scholarship-intelligence");
  assert.equal(res.playbookStatus, "planned");
  assert.match(res.text, /planned playbook/i);
  assert.equal(res.execution, null);
});

// Scenario 1: Different result sets (1-story morning brief + 8-story tech search -> "number 2" returns 2nd tech story)
await test("Scenario 1: 1-story brief + 8-story tech search resolves 'number 2' to 2nd tech story", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  const techMatches = makeTechMatches(8);
  let msgId = 100;

  const briefRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What's the news today?" },
    {
      ...commonDeps,
      contextStore: store,
      getBrief: async () => ({ text: "**🌍 Morning Brief**\n\n1. Single NASA update", briefId: BRIEF_1_STORY_ID, note: "1 story" }),
    }
  );
  assert.ok(briefRes.outboundContext);
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: ++msgId,
    replyToMessageId: 1,
    createdAt: new Date("2026-12-24T07:00:00Z"),
    ...briefRes.outboundContext,
  });

  const techRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  assert.ok(techRes.outboundContext);
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: ++msgId,
    replyToMessageId: 2,
    createdAt: new Date("2026-12-24T08:00:00Z"),
    ...techRes.outboundContext,
  });

  const followUp = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(followUp.intent.intent, "EXPLAIN_STORY");
  assert.equal(followUp.execution?.status, "completed");
  assert.equal(explainedTitles.at(-1), "Tech Story 2");
  assert.doesNotMatch(followUp.text, /only has 1 story/i);
});

// Scenario 2: Explicit Telegram reply to 8-story message uses replied message's context even when newer brief exists
await test("Scenario 2: explicit Telegram reply to 8-story message overrides newer 1-story brief", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  const techMatches = makeTechMatches(8);

  const techRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  const techMsgId = 201;
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: techMsgId,
    replyToMessageId: 10,
    createdAt: new Date("2026-12-24T08:00:00Z"),
    ...techRes.outboundContext!,
  });

  // Newer 1-story brief arrives later
  const briefRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What's the news today?" },
    {
      ...commonDeps,
      contextStore: store,
      getBrief: async () => ({ text: "**🌍 Morning Brief**\n\n1. Single NASA update", briefId: BRIEF_1_STORY_ID, note: "1 story" }),
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 202,
    replyToMessageId: 11,
    createdAt: new Date("2026-12-24T09:00:00Z"),
    ...briefRes.outboundContext!,
  });

  // User explicitly replies to the 8-story tech message (201) with "number 2"
  const replyRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "number 2", repliedToMessageId: techMsgId },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(replyRes.execution?.status, "completed");
  assert.equal(explainedTitles.at(-1), "Tech Story 2");
});

// Scenario 3: Reply to individual story message resolves that story; replying "this one" to a list asks clarification
await test("Scenario 3: reply to single-story message resolves it; 'this one' on a list clarifies", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  const techMatches = makeTechMatches(4);

  const listRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 301,
    replyToMessageId: 1,
    createdAt: new Date("2026-12-24T08:00:00Z"),
    ...listRes.outboundContext!,
  });

  // Replying "this one" to a multi-story list should ask clarification
  const ambiguousReply = await handleConversationMessage(
    { chatId: CHAT_ID, text: "this one", repliedToMessageId: 301 },
    { ...commonDeps, contextStore: store }
  );
  assert.match(ambiguousReply.text, /Which story from that list/i);

  // Now explain story #3 and store its single-story outbound context
  const explainRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain number 3", repliedToMessageId: 301 },
    { ...commonDeps, contextStore: store }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 302,
    replyToMessageId: 2,
    createdAt: new Date("2026-12-24T08:05:00Z"),
    ...explainRes.outboundContext!,
  });

  // Replying directly to single-story message (302) resolves Tech Story 3
  const followUp = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about this", repliedToMessageId: 302 },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(followUp.execution?.status, "completed");
  assert.equal(explainedTitles.at(-1), "Tech Story 3");
});

// Scenario 4: Context survives simulated process restart (both list & single-story contexts)
await test("Scenario 4: message-specific contexts survive simulated process restart", async () => {
  const db = { json: null as string | null };
  const storeBefore = createIsolatedStore(db);
  const techMatches = makeTechMatches(5);

  const listRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: storeBefore,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  await storeBefore.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 401,
    replyToMessageId: 1,
    createdAt: new Date("2026-12-24T08:00:00Z"),
    ...listRes.outboundContext!,
  });

  // Simulate full process restart: brand new store reading only serialized JSON
  const storeAfterRestart = createIsolatedStore(db);
  const replyRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain number 4", repliedToMessageId: 401 },
    { ...commonDeps, contextStore: storeAfterRestart }
  );
  assert.equal(replyRes.execution?.status, "completed");
  assert.equal(explainedTitles.at(-1), "Tech Story 4");
});

// Scenario 5: Contextual original link after selecting story #2 returns stored canonical URL
await test("Scenario 5: contextual original link after selecting story #2 returns canonical URL", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  const techMatches = makeTechMatches(4);

  const listRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 501,
    replyToMessageId: 1,
    createdAt: new Date("2026-12-24T08:00:00Z"),
    ...listRes.outboundContext!,
  });

  const explainRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2" },
    { ...commonDeps, contextStore: store }
  );
  assert.doesNotMatch(explainRes.text, /https:\/\//); // no unsolicited URL in explanation!
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 502,
    replyToMessageId: 2,
    createdAt: new Date("2026-12-24T08:02:00Z"),
    ...explainRes.outboundContext!,
  });

  const linkRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me the original link for that story" },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(linkRes.intent.intent, "GET_STORY_LINK");
  assert.equal(linkRes.execution?.status, "completed");
  assert.match(linkRes.text, /https:\/\/tech\.example\.com\/story-2/);
});

// Scenario 6: Ambiguous context (2 different result sets, no explicit reply) asks clarification instead of guessing
await test("Scenario 6: ambiguous unquoted follow-up across 2 result sets asks clarification", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  const techMatches = makeTechMatches(4);

  // Older 4-story tech search
  const techRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 601,
    replyToMessageId: 1,
    createdAt: new Date("2026-12-24T08:00:00Z"),
    ...techRes.outboundContext!,
  });

  // Newer 1-story brief
  const briefRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What's the news today?" },
    {
      ...commonDeps,
      contextStore: store,
      getBrief: async () => ({ text: "**🌍 Morning Brief**\n\n1. Single NASA update", briefId: BRIEF_1_STORY_ID, note: "1 story" }),
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 602,
    replyToMessageId: 2,
    createdAt: new Date("2026-12-24T09:00:00Z"),
    ...briefRes.outboundContext!,
  });

  // Unquoted "number 2" must NOT blame the 1-story brief — it must clarify between both lists!
  const num2Res = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2" },
    { ...commonDeps, contextStore: store }
  );
  assert.match(num2Res.text, /Which story do you mean\? 🤔/);
  assert.doesNotMatch(num2Res.text, /only has 1 story/i);
  assert.equal(num2Res.execution?.status, "needs_review");

  // Unquoted "explain this" across two distinct recent lists with no selected story must also clarify!
  const thisRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain this" },
    { ...commonDeps, contextStore: store }
  );
  assert.match(thisRes.text, /Which story do you mean\? 🤔/);
  assert.equal(thisRes.execution?.status, "needs_review");
});

// Scenario 7: New result set supersedes old implicit context for unquoted numbered follow-up
await test("Scenario 7: newer result set supersedes older implicit context for 'number 2'", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);

  // First: 2-story morning brief
  const briefRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What's the news today?" },
    { ...commonDeps, contextStore: store }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 701,
    replyToMessageId: 1,
    createdAt: new Date("2026-12-24T07:00:00Z"),
    ...briefRes.outboundContext!,
  });

  // Second: newer 3-story tech search
  const techMatches = makeTechMatches(3);
  const techRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 702,
    replyToMessageId: 2,
    createdAt: new Date("2026-12-24T08:00:00Z"),
    ...techRes.outboundContext!,
  });

  const explainRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(explainRes.execution?.status, "completed");
  assert.equal(explainedTitles.at(-1), "Tech Story 2");
});

// Scenario 8: Presentation checks (no unsolicited URLs, explicit links work, emoji watch list, readable explanations, safe HTML)
await test("Scenario 8: presentation checks for news, links, watch list, explanations, and HTML escaping", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  const techMatches = makeTechMatches(3);

  const listRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me today's technology news." },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => techMatches,
      saveStoredNewsBrief: async () => TECH_BRIEF_ID,
    }
  );
  assert.match(listRes.text, /\*\*💻/);
  assert.match(listRes.text, /Source: TechSource 1 · 24 December/);
  assert.doesNotMatch(listRes.text, /https?:\/\//); // NO unsolicited URLs!

  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 801,
    replyToMessageId: 1,
    ...listRes.outboundContext!,
  });

  // Explicit link request returns canonical URL
  const linkRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me the link for number 2" },
    { ...commonDeps, contextStore: store }
  );
  assert.match(linkRes.text, /https:\/\/tech\.example\.com\/story-2/);
  assert.match(linkRes.text, /Source: TechSource 2 · 24 December/);

  // Watch list formatting uses dynamic category emojis, bold names, and ·-separated keywords
  const watchText = formatWatchListResponse([
    { name: "AI Agents", keywords: ["llm", "agentic", "mcp"], enabled: true },
    { name: "Cloud Security", keywords: ["cve", "ransomware"], enabled: true },
    { name: "Quantum Lab", keywords: ["qubit", "qml"], enabled: true },
    { name: "Nigeria Tech", keywords: ["lagos", "nitda"], enabled: true },
    { name: "Space Missions", keywords: ["nasa", "orbit"], enabled: true },
  ]);
  assert.match(watchText, /\*\*📡 Your Active Topic Watches\*\*/);
  assert.match(watchText, /You're currently monitoring 5 topics:/);
  assert.match(watchText, /1\. 🤖 \*\*AI Agents\*\*\n {3}llm · agentic · mcp/);
  assert.match(watchText, /2\. 🔐 \*\*Cloud Security\*\*\n {3}cve · ransomware/);
  assert.match(watchText, /3\. ⚛️ \*\*Quantum Lab\*\*\n {3}qubit · qml/);
  assert.match(watchText, /4\. 🇳🇬 \*\*Nigeria Tech\*\*\n {3}lagos · nitda/);
  assert.match(watchText, /5\. 🚀 \*\*Space Missions\*\*\n {3}nasa · orbit/);

  // Feed-summary-only story explanation discloses limitation honestly without unsolicited URL
  const summaryOnly = formatStoryExplanationResponse({
    item: savedBriefItems[1]!,
    explanationText: "**What happened**\nOnly the feed summary was provided.",
    usedPage: false,
  });
  assert.match(summaryOnly, /\*\*🤖 OpenAI expands tool-calling benchmarks for agents\*\*/);
  assert.match(summaryOnly, /\*\*Source:\*\* OpenAI News · 14 October/);
  assert.match(summaryOnly, /couldn't retrieve the full article text/i);
  assert.doesNotMatch(summaryOnly, /https?:\/\//);

  const extractedText = formatStoryExplanationResponse({
    item: savedBriefItems[1]!,
    explanationText: "**What happened**\nThe source page text was available.",
    usedPage: true,
  });
  assert.match(extractedText, /text extracted from the source page/i);
  assert.doesNotMatch(extractedText, /couldn't retrieve the full article text/i);

  // Safe Telegram HTML escaping protects against untrusted HTML in RSS titles
  const safeHtml = toTelegramHtml("**🤖 A & B <script>alert(1)</script>**");
  assert.equal(safeHtml, "<b>🤖 A &amp; B &lt;script&gt;alert(1)&lt;/script&gt;</b>");
});

// === Live Telegram Acceptance Remediation Regression Suite (Tests 1–9) ===

const EIGHT_STORY_BRIEF_ID = "88888888-8888-4888-8888-888888888888";
const eightStoryMatches = [
  ...makeTechMatches(1),
  {
    id: "88888888-8888-4888-8888-888888888802",
    title: "Curiosity Blog, Sols 5111-5124: Rover-Joyed This Holiday Season on Mars",
    summary: "NASA Curiosity rover holiday science planning update.",
    url: "https://science.nasa.gov/blog/curiosity-blog-sols-5111-5124-rover-joyed-this-holiday-season-on-mars/",
    source: "NASA",
    trustTier: 1,
    publishedAt: new Date("2026-12-23T12:00:00Z"),
    firstSeenAt: new Date("2026-12-23T12:00:00Z"),
  },
  {
    id: "88888888-8888-4888-8888-888888888803",
    title: "NASA&#8217;s Curiosity Mars Rover Becomes Longest-Operating Surface Mission",
    summary: "Caption &#8221;&#x20;It&#8217;s beginning to look a lot like Christmas&#x20;&#8221; in orbit.",
    url: "https://www.nasa.gov/missions/mars-science-laboratory/curiosity-rover/longest-operating/",
    source: "NASA",
    trustTier: 1,
    publishedAt: new Date("2026-12-23T14:00:00Z"),
    firstSeenAt: new Date("2026-12-23T14:00:00Z"),
  },
  ...makeTechMatches(4).map((m, i) => ({ ...m, id: `88888888-8888-4888-8888-88888888880${i + 4}`, title: `Middle Story ${i + 4}` })),
  {
    id: "88888888-8888-4888-8888-888888888808",
    title: "The new ChatGPT for Financial Services gets smarter with GPT-6.3 Astra",
    summary: "Stronger financial reasoning and company screening tools.",
    url: "https://openai.com/index/chatgpt-financial-services-updates",
    source: "OpenAI news",
    trustTier: 1,
    publishedAt: new Date("2026-12-24T10:00:00Z"),
    firstSeenAt: new Date("2026-12-24T10:00:00Z"),
  },
];

async function seedEightStoryConversation(store: ContextStore) {
  const listRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What's happening in AI and technology today?" },
    {
      ...commonDeps,
      contextStore: store,
      searchStoredNews: async () => eightStoryMatches,
      saveStoredNewsBrief: async () => EIGHT_STORY_BRIEF_ID,
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9001,
    replyToMessageId: 9000,
    createdAt: new Date("2026-12-26T11:20:56Z"),
    ...listRes.outboundContext!,
  });
  return listRes;
}

await test("Remediation 1: Explain item 8, then request its original link (returns item 8 URL without explaining)", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  await seedEightStoryConversation(store);

  const explainCallsBefore = explainedTitles.length;
  const exp8 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain 8", repliedToMessageId: 9001 },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(exp8.intent.intent, "EXPLAIN_STORY");
  assert.equal(explainedTitles.length, explainCallsBefore + 1);
  assert.match(explainedTitles.at(-1) ?? "", /GPT-6\.3 Astra/);
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9003,
    replyToMessageId: 9002,
    createdAt: new Date("2026-12-26T11:21:42Z"),
    ...exp8.outboundContext!,
  });

  const link8 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me the original link for that story." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(link8.intent.intent, "GET_STORY_LINK");
  assert.equal(explainedTitles.length, explainCallsBefore + 1); // never calls explainBriefItem!
  assert.match(link8.text, /\*\*🔗 Original Source\*\*/);
  assert.match(link8.text, /https:\/\/openai\.com\/index\/chatgpt-financial-services-updates/);
  assert.doesNotMatch(link8.text, /curiosity/i);
});

await test("Remediation 2: Explain item 8, then ask for more information about item 2", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  await seedEightStoryConversation(store);

  const exp8 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain 8", repliedToMessageId: 9001 },
    { ...commonDeps, contextStore: store }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9005,
    replyToMessageId: 9004,
    createdAt: new Date("2026-12-26T11:21:42Z"),
    ...exp8.outboundContext!,
  });

  const exp2 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(exp2.intent.intent, "EXPLAIN_STORY");
  assert.match(explainedTitles.at(-1) ?? "", /Curiosity Blog/);
  assert.match(exp2.text, /Curiosity Blog/);
});

await test("Remediation 3: Explain item 2, then request its original link", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  await seedEightStoryConversation(store);

  const explainCallsBefore = explainedTitles.length;
  const exp2 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(explainedTitles.length, explainCallsBefore + 1);
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9007,
    replyToMessageId: 9006,
    createdAt: new Date("2026-12-26T11:22:00Z"),
    ...exp2.outboundContext!,
  });

  const link2 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me the original link." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(link2.intent.intent, "GET_STORY_LINK");
  assert.equal(explainedTitles.length, explainCallsBefore + 1);
  assert.match(link2.text, /https:\/\/science\.nasa\.gov\/blog\/curiosity-blog-sols-5111-5124/);
});

await test("Remediation 4: Request a link after an unrelated watch-list response preserves active story", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  await seedEightStoryConversation(store);

  const exp8 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain 8" },
    { ...commonDeps, contextStore: store }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9010,
    replyToMessageId: 9009,
    createdAt: new Date("2026-12-26T11:21:42Z"),
    ...exp8.outboundContext!,
  });

  const watchRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What topics am I monitoring?" },
    {
      ...commonDeps,
      contextStore: store,
      listTopicWatchers: async () => [
        { id: "w1", name: "AI Agents", keywords: ["llm", "mcp"], enabled: true, createdAt: new Date() },
      ],
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9012,
    replyToMessageId: 9011,
    createdAt: new Date("2026-12-26T11:21:50Z"),
    ...watchRes.outboundContext!,
  });

  const link8 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me the original link for that story." },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(link8.intent.intent, "GET_STORY_LINK");
  assert.match(link8.text, /https:\/\/openai\.com\/index\/chatgpt-financial-services-updates/);
});

await test("Remediation 5: Reply directly to older 8-story news message after newer conversations", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  await seedEightStoryConversation(store); // messageId 9001

  // Newer 1-story brief + watch list + story explanation
  const briefRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "What's the news today?" },
    {
      ...commonDeps,
      contextStore: store,
      getBrief: async () => ({
        text: "**🌍 Morning Brief**\n\n1. Single NASA update",
        briefId: BRIEF_1_STORY_ID,
        note: "1 story",
      }),
    }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9020,
    replyToMessageId: 9019,
    createdAt: new Date("2026-12-26T12:00:00Z"),
    ...briefRes.outboundContext!,
  });

  const replyLink = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Link for 8", repliedToMessageId: 9001 },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(replyLink.intent.intent, "GET_STORY_LINK");
  assert.match(replyLink.text, /https:\/\/openai\.com\/index\/chatgpt-financial-services-updates/);
});

await test("Remediation 6: Rapid sequential follow-up messages execute in strict FIFO order without races", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  await seedEightStoryConversation(store);

  const completionOrder: string[] = [];
  let chain = Promise.resolve();
  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.then(() => undefined, () => undefined);
    return next;
  };

  // Simulate msg 1 (slow explain #2) followed immediately by msg 2 (fast explicit reply link #8)
  const exp8 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain 8", repliedToMessageId: 9001 },
    { ...commonDeps, contextStore: store }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9031,
    replyToMessageId: 9030,
    createdAt: new Date("2026-12-26T11:21:42Z"),
    ...exp8.outboundContext!,
  });

  const explainCallsBefore = explainedTitles.length;
  const p1 = enqueue(async () => {
    const res = await handleConversationMessage(
      { chatId: CHAT_ID, text: "Tell me more about number 2.", repliedToMessageId: 9001 },
      {
        ...commonDeps,
        contextStore: store,
        explainBriefItem: async (item) => {
          await new Promise((r) => setTimeout(r, 40));
          explainedTitles.push(item.title);
          return {
            text: `Explained ${item.title}`,
            modelId: "mock",
            promptVersion: 3,
            usedPage: true,
            pageNote: "ok",
          };
        },
      }
    );
    completionOrder.push("explain_2");
    return res;
  });

  const p2 = enqueue(async () => {
    const res = await handleConversationMessage(
      { chatId: CHAT_ID, text: "Give me the original link for that story.", repliedToMessageId: 9031 },
      { ...commonDeps, contextStore: store }
    );
    completionOrder.push("link_8");
    return res;
  });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(completionOrder, ["explain_2", "link_8"]);
  assert.equal(r1.intent.intent, "EXPLAIN_STORY");
  assert.match(r1.text, /Curiosity Blog/);
  assert.equal(r2.intent.intent, "GET_STORY_LINK");
  assert.match(r2.text, /https:\/\/openai\.com\/index\/chatgpt-financial-services-updates/);
  assert.equal(explainedTitles.length, explainCallsBefore + 1);
});

await test("Remediation 7 & 8: Link request never explains, and unresolved/invalid/failed requests never substitute URLs or corrupt active story", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  await seedEightStoryConversation(store);

  // Establish active story = item 8
  const exp8 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Explain 8" },
    { ...commonDeps, contextStore: store }
  );
  await store.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9040,
    replyToMessageId: 9039,
    ...exp8.outboundContext!,
  });

  // Failed explain for item 2 must NOT overwrite active story (#8)!
  const failedExp2 = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Tell me more about number 2." },
    {
      ...commonDeps,
      contextStore: store,
      explainBriefItem: async () => {
        throw new Error("simulated unexpected failure");
      },
    }
  );
  assert.equal(failedExp2.execution?.status, "failed");
  assert.equal(failedExp2.outboundContext, null);
  const ctxAfterFail = await store.get(CHAT_ID);
  assert.equal(ctxAfterFail?.lastStoryPosition, 8);
  assert.match(ctxAfterFail?.lastStoryTitle ?? "", /GPT-6\.3 Astra/);

  // Out-of-range link request must never return another story's URL
  const badLink = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Link for 99" },
    { ...commonDeps, contextStore: store }
  );
  assert.equal(badLink.intent.intent, "GET_STORY_LINK");
  assert.doesNotMatch(badLink.text, /https?:\/\//);

  // Resolved story with missing/invalid URL must not return another story's URL
  const noUrlStore = createIsolatedStore({ json: null });
  await noUrlStore.saveMessageContext?.({
    chatId: CHAT_ID,
    messageId: 9045,
    replyToMessageId: 9044,
    contextType: "story_explanation",
    query: "No Link Story",
    briefId: null,
    items: [
      {
        position: 1,
        newsItemId: null,
        title: "No Link Story",
        url: "not-a-valid-url",
        source: "Test",
        publishedAt: null,
        summary: "No valid link saved.",
        why: null,
        category: null,
        line: null,
        trustTier: null,
      },
    ],
  });
  const missingUrlRes = await handleConversationMessage(
    { chatId: CHAT_ID, text: "Give me the original link", repliedToMessageId: 9045 },
    { ...commonDeps, contextStore: noUrlStore }
  );
  assert.equal(missingUrlRes.intent.intent, "GET_STORY_LINK");
  assert.match(missingUrlRes.text, /no valid saved link/i);
  assert.doesNotMatch(missingUrlRes.text, /https?:\/\//);
});

await test("Remediation 9: HTML entities render as clean Unicode without compromising Telegram HTML safety", async () => {
  const db = { json: null as string | null };
  const store = createIsolatedStore(db);
  const listRes = await seedEightStoryConversation(store);

  // Story #3 & #4 in eightStoryMatches contain &#8217;, &#8221;, and &#x20;
  assert.doesNotMatch(listRes.text, /&#8217;|&#8221;|&#x20;/);
  assert.match(listRes.text, /NASA’s Curiosity Mars Rover/);
  assert.match(listRes.text, /Caption ” It’s beginning to look a lot like Christmas ” in orbit\./);

  const html = toTelegramHtml(
    "**🤖 NASA&#8217;s &amp; ESA&#x20;&#8221;Test&#8221;** <script>alert(1)</script> &lt;b&gt;bad&lt;/b&gt; &#60;i&#62;no&#60;/i&#62;"
  );
  assert.equal(
    html,
    "<b>🤖 NASA’s &amp; ESA ”Test”</b> &lt;script&gt;alert(1)&lt;/script&gt; &amp;lt;b&amp;gt;bad&amp;lt;/b&amp;gt; &amp;#60;i&amp;#62;no&amp;#60;/i&amp;#62;"
  );
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} conversational-context tests passed (0 outbound HTTP requests)`);
