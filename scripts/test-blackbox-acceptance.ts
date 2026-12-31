import assert from "node:assert/strict";

// Enforce zero-live-DB, zero-live-network isolation BEFORE importing PIOS modules.
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-blackbox-acceptance");
process.env.TELEGRAM_BOT_TOKEN = "";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_MODE = "polling";

type StoredNewsMatch = import("../src/intelligence/interaction/stored-news-search.js").StoredNewsMatch;
type ConversationContextRecord = import("../src/intelligence/interaction/context-resolver.js").ConversationContextRecord;
type PlaybookExecutionRecord = import("../src/intelligence/playbooks/types.js").PlaybookExecutionRecord;

async function main() {
  const {
    resolveIntentDeterministic,
    defaultContextStore,
    handleConversationMessage,
    rankAndFilterNewsMatches,
    extractSearchTerms,
    inferStoryCategory,
    formatNewsListResponse,
    gatherSystemIntrospection,
    formatSystemIntrospectionResponse,
    handleTextMessage,
  } = await (async () => {
    const intentMod = await import("../src/intelligence/interaction/intent-resolver.js");
    const ctxMod = await import("../src/intelligence/interaction/context-resolver.js");
    const convMod = await import("../src/intelligence/interaction/conversation-service.js");
    const searchMod = await import("../src/intelligence/interaction/stored-news-search.js");
    const fmtMod = await import("../src/intelligence/interaction/response-formatter.js");
    const introMod = await import("../src/intelligence/interaction/system-introspection.js");
    const handlerMod = await import("../src/telegram/handle-text-message.js");
    return {
      ...intentMod,
      ...ctxMod,
      ...convMod,
      ...searchMod,
      ...fmtMod,
      ...introMod,
      ...handlerMod,
    };
  })();

  const now = new Date("2026-12-26T10:00:00.000Z");

  const sampleCorpus: StoredNewsMatch[] = [
    {
      id: "ai-1",
      title: "OpenAI expands agentic coding workflows with MCP support",
      summary: "Developers can now connect Model Context Protocol servers to internal AI agents.",
      url: "https://openai.com/news/mcp-agents",
      source: "OpenAI news",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T08:00:00.000Z"),
      firstSeenAt: new Date("2026-12-26T08:05:00.000Z"),
    },
    {
      id: "tech-1",
      title: "TypeScript 7 native compiler preview cuts backend build latency",
      summary: "Software teams see faster incremental cloud and API build times.",
      url: "https://devblogs.microsoft.com/typescript/ts7-preview",
      source: "TypeScript blog",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T07:30:00.000Z"),
      firstSeenAt: new Date("2026-12-26T07:35:00.000Z"),
    },
    {
      id: "sec-1",
      title: "Critical CVE patch released for enterprise cloud API gateway cybersecurity",
      summary: "Security advisories urge patching authentication vulnerabilities against ransomware exploits.",
      url: "https://nodejs.org/en/blog/security-cve-patch",
      source: "Node.js blog",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T07:00:00.000Z"),
      firstSeenAt: new Date("2026-12-26T07:05:00.000Z"),
    },
    {
      id: "qtm-1",
      title: "Hybrid quantum computing benchmark accelerates error mitigation research",
      summary: "Researchers test 48-qubit superconducting processors alongside neural error decoders.",
      url: "https://deepmind.google/blog/quantum-error-mitigation",
      source: "Google DeepMind blog",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T06:30:00.000Z"),
      firstSeenAt: new Date("2026-12-26T06:35:00.000Z"),
    },
    {
      id: "ng-ai-1",
      title: "Nigeria AI pilot expands Yoruba and Hausa speech datasets with FMCIDE",
      summary: "Nigerian researchers and startups partner with FMCIDE on sovereign artificial intelligence models in Abuja.",
      url: "https://fmcide.gov.ng/nigeria-ai-datasets",
      source: "FMCIDE Nigeria",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T06:00:00.000Z"),
      firstSeenAt: new Date("2026-12-26T06:05:00.000Z"),
    },
    {
      id: "ng-hub-1",
      title: "Lagos fintech infrastructure startup raises seed round for instant payments",
      summary: "TechCabal reports stronger developer API adoption across Nigerian payment startups.",
      url: "https://techcabal.com/lagos-fintech-payments",
      source: "TechCabal",
      trustTier: 2,
      publishedAt: new Date("2026-12-26T05:30:00.000Z"),
      firstSeenAt: new Date("2026-12-26T05:35:00.000Z"),
    },
    {
      id: "sci-1",
      title: "NASA Curiosity rover drills ancient sulfate-bearing rock on Mars",
      summary: "Mission details said the spacecraft team analyzed mineral veins inside Gale Crater.",
      url: "https://www.nasa.gov/curiosity-sulfate-mars",
      source: "NASA",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T05:00:00.000Z"),
      firstSeenAt: new Date("2026-12-26T05:05:00.000Z"),
    },
    {
      id: "sci-2",
      title: "Hubble Space Telescope captures star-forming filament details",
      summary: "Astronomers examine ionized gas clouds and planetary nebula evolution.",
      url: "https://www.nasa.gov/hubble-nebula",
      source: "NASA",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T04:30:00.000Z"),
      firstSeenAt: new Date("2026-12-26T04:35:00.000Z"),
    },
    {
      id: "health-1",
      title: "WHO issues updated seasonal immunization guidance",
      summary: "Public health agencies coordinate regional clinic preparedness campaigns.",
      url: "https://www.who.int/news/immunization-guidance",
      source: "WHO news",
      trustTier: 1,
      publishedAt: new Date("2026-12-26T04:00:00.000Z"),
      firstSeenAt: new Date("2026-12-26T04:05:00.000Z"),
    },
  ];

  // Build reusable in-memory state + DI helper matching live conversation pipeline
  function createHarness(corpus: StoredNewsMatch[] = sampleCorpus) {
    let memCtx: ConversationContextRecord = {
      chatId: 4242,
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
      lastReminderId: null,
      lastReminderTitle: null,
      stylePreferences: undefined,
      updatedAt: now,
    };
    const msgContexts = new Map<number, any>();
    const recentTurns: Array<{
      direction: "incoming" | "outgoing";
      text: string;
      messageId: number | null;
      createdAt: Date;
    }> = [];
    const executions: PlaybookExecutionRecord[] = [];
    let execSeq = 1;

    const contextStore = {
      ...defaultContextStore,
      async get(chatId: number) {
        return { ...memCtx, chatId };
      },
      async upsert(chatId: number, patch: Partial<ConversationContextRecord>) {
        memCtx = {
          ...memCtx,
          chatId,
          ...patch,
          stylePreferences:
            patch.stylePreferences !== undefined ? patch.stylePreferences : memCtx.stylePreferences,
          updatedAt: new Date(),
        };
        return { ...memCtx };
      },
      async getRecentConversationTurns() {
        return recentTurns.slice(-8);
      },
      async saveMessageContext(input: any) {
        const rec = {
          id: `mc-${msgContexts.size + 1}`,
          ...input,
          briefId: input.briefId ?? null,
          replyToMessageId: input.replyToMessageId ?? null,
          query: input.query ?? null,
          createdAt: new Date(),
        };
        msgContexts.set(input.messageId, rec);
        return rec;
      },
      async getMessageContext(_chatId: number, messageId: number) {
        return msgContexts.get(messageId) ?? null;
      },
      async getLatestListMessageContext() {
        const list = [...msgContexts.values()].filter(
          (m) => m.contextType === "morning_brief" || m.contextType === "stored_news_search"
        );
        return list.at(-1) ?? null;
      },
      async listRecentMessageContexts(_chatId: number, limit = 5) {
        return [...msgContexts.values()].slice(-limit).reverse();
      },
    };

    const deps = {
      contextStore,
      resolveIntent: async (text: string, ctx: any) =>
        resolveIntentDeterministic(text, ctx) ?? {
          intent: "GENERAL_CONVERSATION" as const,
          confidence: 0.75,
          category: null,
          topic: text.trim().slice(0, 120) || null,
          timeWindow: null,
          storyReference: null,
          watchName: null,
          watchKeywords: null,
          documentReference: null,
          stylePreferences: null,
          needsClarification: false,
          clarificationQuestion: null,
          recommendedPlaybookId: "general-conversation",
          reason: "Deterministic-only test fallback",
          source: "deterministic" as const,
        },
      getBrief: async () => ({ reused: false, briefId: null, messageText: "No stories.", items: [] }),
      searchStoredNews: async (opts: any) =>
        rankAndFilterNewsMatches(corpus, {
          category: opts.category,
          topic: opts.topic,
          limit: opts.limit ?? 8,
        }),
      listTopicWatches: async () => [
        { id: "w1", name: "AI Agents", keywords: ["ai agents", "mcp"], enabled: true },
      ],
      createTopicWatch: async (name: string, keywords: string[]) => ({
        id: "w-new",
        name,
        keywords,
        enabled: true,
      }),
      deleteTopicWatch: async () => false,
      searchStoredDocuments: async () => [],
      deleteStoredDocument: async () => false,
      startPlaybookExecution: async (input: any) => {
        const rec: PlaybookExecutionRecord = {
          id: `exec-${execSeq++}`,
          chatId: input.chatId,
          intent: input.intent,
          playbookId: input.playbookId,
          playbookVersion: input.playbookVersion ?? 1,
          status: "running",
          deliveryStatus: "pending",
          inputSummary: input.inputSummary ?? null,
          capabilitiesInvoked: [],
          qualityChecks: [],
          error: null,
          startedAt: new Date(),
          finishedAt: null,
        };
        executions.push(rec);
        return rec;
      },
      finishPlaybookExecution: async (
        execution: PlaybookExecutionRecord,
        update: {
          capabilitiesInvoked: string[];
          qualityChecks: any[];
          deliveryStatus?: any;
          error?: string | null;
        }
      ) => {
        execution.status = update.error ? "failed" : "completed";
        execution.capabilitiesInvoked = update.capabilitiesInvoked;
        execution.qualityChecks = update.qualityChecks;
        execution.error = update.error ?? null;
        execution.finishedAt = new Date();
        return execution;
      },
      updatePlaybookDeliveryStatus: async (
        id: string,
        update: { deliveryStatus: "delivered" | "failed" | "unknown" | "skipped"; error?: string | null }
      ) => {
        const rec = executions.find((e) => e.id === id);
        if (rec) {
          rec.deliveryStatus = update.deliveryStatus;
          rec.error = update.error ?? null;
        }
      },
      gatherSystemIntrospection: () =>
        gatherSystemIntrospection({
          isDatabaseConfigured: false,
          isGeminiConfigured: true,
        }),
      askAi: async (req: { prompt: string; systemInstruction?: string }) => {
        const combined = `${req.systemInstruction ?? ""}\n${req.prompt}`;
        if (/twitter/i.test(combined)) {
          return {
            provider: "gemini",
            modelId: "mock-model",
            text: "PIOS does not connect directly to X/Twitter's live API yet. You can add RSS/Atom feeds or upload documents instead.",
            fallbackCount: 0,
            attempts: [],
          };
        }
        return {
          provider: "gemini",
          modelId: "mock-model",
          text: "Here is a direct answer grounded in the previous message context.",
          fallbackCount: 0,
          attempts: [],
        };
      },
    };

    let msgId = 100;
    async function send(text: string, opts?: { replyToMsgId?: number; repliedText?: string }) {
      const incomingId = msgId++;
      recentTurns.push({ direction: "incoming", text, messageId: incomingId, createdAt: new Date() });
      const res = await handleConversationMessage(
        {
          chatId: 4242,
          messageId: incomingId,
          text,
          repliedToMessageId: opts?.replyToMsgId ?? null,
          repliedEntity: null,
          repliedMessageContext: opts?.replyToMsgId ? (msgContexts.get(opts.replyToMsgId) ?? null) : null,
          repliedText: opts?.repliedText ?? null,
        },
        deps as any
      );
      const outId = msgId++;
      recentTurns.push({ direction: "outgoing", text: res.text, messageId: outId, createdAt: new Date() });
      if (res.outboundContext) {
        await contextStore.saveMessageContext({
          chatId: 4242,
          messageId: outId,
          replyToMessageId: incomingId,
          ...res.outboundContext,
        });
      }
      return { res, outId };
    }

    return { send, getCtx: () => memCtx, executions, deps };
  }

  // -------------------------------------------------------------------------
  // SUITE 1: Phase 3A — Integration Questions & Elliptical Follow-Ups
  // -------------------------------------------------------------------------
  {
    const h = createHarness();
    const t1 = await h.send("Twitter");
    assert.equal(t1.res.intent.intent, "GENERAL_CONVERSATION");

    const t2 = await h.send("How can I make u see my twitter feed");
    assert.equal(t2.res.intent.intent, "GENERAL_CONVERSATION");
    assert.match(t2.res.text, /RSS|Atom|watch|X\/Twitter/i);
    assert.doesNotMatch(t2.res.text, /what news would you like me to get/i);

    const t3 = await h.send("How");
    assert.equal(t3.res.intent.intent, "GENERAL_CONVERSATION", `"How" after Twitter guidance must stay conversational, got ${t3.res.intent.intent}`);

    const t4 = await h.send("Why?");
    assert.equal(t4.res.intent.intent, "GENERAL_CONVERSATION");

    const t5 = await h.send("Which one?", {
      replyToMsgId: t2.outId,
      repliedText: t2.res.text,
    });
    assert.equal(t5.res.intent.intent, "GENERAL_CONVERSATION");

    // Unsupported capability MUST provide non-empty descriptive topic
    const unsup = resolveIntentDeterministic("Check my Google Calendar for tomorrow at 9am");
    assert.ok(unsup);
    assert.equal(unsup.intent, "UNSUPPORTED_CAPABILITY");
    assert.ok(unsup.topic && unsup.topic.length > 0, "UNSUPPORTED_CAPABILITY must include descriptive topic");

    // "Explain" after a news list still resolves as story follow-up, NOT generic conversation
    await h.send("Show me AI news today");
    const explainList = resolveIntentDeterministic("Explain 1", { hasRecentBrief: true, now });
    assert.equal(explainList?.intent, "EXPLAIN_STORY");
    const explainAfterConvo = resolveIntentDeterministic("Explain", {
      lastIntent: "GENERAL_CONVERSATION",
      lastAssistantMessage: "PIOS currently tracks RSS feeds.",
      hasRecentBrief: true,
      hasActiveStory: false,
      now,
    });
    assert.equal(explainAfterConvo?.intent, "GENERAL_CONVERSATION");
    console.log("PASS Suite 1: integration how-to, elliptical follow-ups & UNSUPPORTED_CAPABILITY topic");
  }

  // -------------------------------------------------------------------------
  // SUITE 2: Phase 3B — Bounded Runtime Self-Awareness (GET_SYSTEM_INFO)
  // -------------------------------------------------------------------------
  {
    const h = createHarness();
    const q1 = await h.send("What AI model are you using?");
    assert.equal(q1.res.intent.intent, "GET_SYSTEM_INFO");
    assert.equal(q1.res.playbookId, "general-conversation");
    assert.equal(q1.res.playbookStatus, "active");
    assert.match(q1.res.text, /Configured catalog:/i);
    assert.match(q1.res.text, /Task-selected order:/i);
    assert.match(q1.res.text, /Recorded usage/i);

    // Test with mocked non-empty DB telemetry + failing vs healthy news sources
    const snapshot = await gatherSystemIntrospection({
      isDatabaseConfigured: true,
      isGeminiConfigured: true,
      getUsageForToday: async () => [
        { modelId: "gemini-3.8-flash", requestCount: 14, lastRateLimitedAt: null },
      ],
      getLatestBriefModelId: async () => "gemini-3.8-pro",
      listNewsSources: async () => [
        { name: "FMCIDE Nigeria", trustTier: 1, enabled: true, consecutiveFailures: 0, lastSuccessAt: now },
        { name: "NITDA", trustTier: 1, enabled: true, consecutiveFailures: 4, lastSuccessAt: null },
      ],
    });
    const modelReport = formatSystemIntrospectionResponse(snapshot, "What AI model are you using?");
    assert.match(modelReport, /gemini-3\.8-flash: 14 request\(s\)/);
    assert.match(modelReport, /Latest brief generation recorded model: gemini-3\.8-pro/);

    const feedReport = formatSystemIntrospectionResponse(snapshot, "Which news feeds do you monitor?");
    assert.match(feedReport, /FMCIDE Nigeria.*official.*healthy/);
    assert.match(feedReport, /NITDA.*official.*failing \(4 error/);
    console.log("PASS Suite 2: runtime self-awareness distinguishes catalog, routing order, usage & feed health");
  }

  // -------------------------------------------------------------------------
  // SUITE 3: Phase 3C — Conversational Style Preferences Persistence & Effect
  // -------------------------------------------------------------------------
  {
    const h = createHarness();
    const s1 = await h.send("Send emojis");
    assert.equal(s1.res.intent.intent, "UPDATE_STYLE_PREFERENCE");
    assert.equal(h.getCtx().stylePreferences?.emojis, "more");

    const s2 = await h.send("Be brief");
    assert.equal(s2.res.intent.intent, "UPDATE_STYLE_PREFERENCE");
    assert.equal(h.getCtx().stylePreferences?.verbosity, "brief");

    const briefNews = await h.send("Show me AI news today");
    assert.doesNotMatch(briefNews.res.text, /Reply with a number to explore/, "Brief verbosity must trim tip footer");

    const s3 = await h.send("Explain more");
    assert.equal(s3.res.intent.intent, "UPDATE_STYLE_PREFERENCE");
    assert.equal(h.getCtx().stylePreferences?.verbosity, "detailed");

    const s4 = await h.send("Use simple English");
    assert.equal(h.getCtx().stylePreferences?.language, "simple");

    const s5 = await h.send("Structure your answers");
    assert.equal(h.getCtx().stylePreferences?.structure, "structured");

    const s6 = await h.send("No emojis");
    assert.equal(h.getCtx().stylePreferences?.emojis, "none");
    const noEmojiNews = await h.send("Show me AI news today");
    assert.doesNotMatch(noEmojiNews.res.text, /[🤖💻🚀🌍💡📰ℹ️]/u, "No emojis directive must strip decorative emojis");
    console.log("PASS Suite 3: style preferences persist across turns and shape outputs");
  }

  // -------------------------------------------------------------------------
  // SUITE 4: Phase 3D — Nigeria AI Routing vs Planned Policy-Version Tracking
  // -------------------------------------------------------------------------
  {
    const h = createHarness();
    const ngRes = await h.send("What is happening in Nigeria AI space");
    assert.equal(ngRes.res.intent.intent, "GET_CATEGORY_NEWS");
    assert.equal(ngRes.res.playbookId, "news-intelligence");
    assert.equal(ngRes.res.playbookStatus, "active");
    assert.match(ngRes.res.text, /Nigeria AI pilot expands Yoruba and Hausa/i);
    assert.doesNotMatch(ngRes.res.text, /NASA Curiosity|Hubble/i);
    assert.match(ngRes.res.text, /Nigerian source coverage in PIOS's stored feeds is currently limited/i);

    const policyRes = resolveIntentDeterministic("Track NITDA draft policy version history");
    assert.equal(policyRes?.intent, "GET_NIGERIA_TECH_INFORMATION");
    assert.equal(policyRes?.recommendedPlaybookId, "nigeria-intelligence");
    console.log("PASS Suite 4: Nigeria AI space routes to active news search; policy versioning remains planned");
  }

  // -------------------------------------------------------------------------
  // SUITE 5: Phase 4 — All 10 Stored-News Search Scenarios + Per-Item Taxonomy
  // -------------------------------------------------------------------------
  {
    // 1. "AI and technology" excludes NASA Mars/Hubble
    const r1 = rankAndFilterNewsMatches(sampleCorpus, { category: "AI", topic: "AI and technology", limit: 8 });
    assert.ok(r1.some((m) => m.id === "ai-1"));
    assert.ok(r1.some((m) => m.id === "tech-1"));
    assert.ok(!r1.some((m) => m.source === "NASA"), "AI and technology must exclude NASA Mars/Hubble");

    // 2. "artificial intelligence"
    const r2 = rankAndFilterNewsMatches(sampleCorpus, { category: "AI", topic: "artificial intelligence", limit: 8 });
    assert.ok(r2.some((m) => m.id === "ai-1" || m.id === "ng-ai-1"));
    assert.ok(!r2.some((m) => m.id === "sci-1" || m.id === "sci-2"));

    // 3. "technology"
    const r3 = rankAndFilterNewsMatches(sampleCorpus, { category: "Tech", topic: "technology", limit: 8 });
    assert.ok(r3.some((m) => m.id === "tech-1"));
    assert.ok(!r3.some((m) => m.id === "sci-1" || m.id === "health-1"));

    // 4. "cybersecurity vulnerabilities"
    const r4 = rankAndFilterNewsMatches(sampleCorpus, { category: "Security", topic: "cybersecurity vulnerabilities", limit: 8 });
    assert.equal(r4[0]?.id, "sec-1");

    // 5. "quantum computing"
    const r5 = rankAndFilterNewsMatches(sampleCorpus, { topic: "quantum computing", limit: 8 });
    assert.equal(r5[0]?.id, "qtm-1");

    // 6. "Nigeria AI" prefers Nigeria+AI and excludes unrelated US/NASA
    const r6 = rankAndFilterNewsMatches(sampleCorpus, { category: "Nigeria", topic: "Nigeria AI", limit: 8 });
    assert.equal(r6[0]?.id, "ng-ai-1");
    assert.ok(!r6.some((m) => m.source === "NASA" || m.id === "health-1"));

    // 7. "NASA Curiosity"
    const r7 = rankAndFilterNewsMatches(sampleCorpus, { category: "Science", topic: "NASA Curiosity", limit: 8 });
    assert.equal(r7[0]?.id, "sci-1");

    // 8. "Model Context Protocol" & "MCP"
    const r8a = rankAndFilterNewsMatches(sampleCorpus, { topic: "Model Context Protocol", limit: 8 });
    const r8b = rankAndFilterNewsMatches(sampleCorpus, { topic: "MCP", limit: 8 });
    assert.equal(r8a[0]?.id, "ai-1");
    assert.equal(r8b[0]?.id, "ai-1");

    // 9. Stopwords dropped cleanly
    const extracted = extractSearchTerms("AI and quantum in technology about agents or startups");
    for (const sw of ["and", "in", "about", "or"]) {
      assert.ok(!extracted.tokens.includes(sw), `Stopword "${sw}" should not appear in tokens`);
    }
    assert.ok(extracted.tokens.includes("ai"));
    assert.ok(extracted.tokens.includes("quantum"));
    assert.ok(extracted.tokens.includes("technology"));

    // 10. Stopword-only or no-match query returns empty list + honest empty message (never random items)
    const r10a = rankAndFilterNewsMatches(sampleCorpus, { topic: "and or in about", limit: 8 });
    assert.equal(r10a.length, 0);
    const r10b = rankAndFilterNewsMatches(sampleCorpus, { topic: "underwater basket weaving", limit: 8 });
    assert.equal(r10b.length, 0);
    const emptyMsg = formatNewsListResponse({
      label: "Underwater basket weaving",
      windowLabel: "last 24 hours",
      matches: r10b,
    });
    assert.match(emptyMsg, /didn't find any stored news items/i);

    // Per-item category inference & presentation badges
    assert.equal(inferStoryCategory(sampleCorpus.find((s) => s.id === "sci-1")!), "Science");
    assert.equal(inferStoryCategory(sampleCorpus.find((s) => s.id === "ai-1")!), "AI");
    const mixedFormatted = formatNewsListResponse({
      label: "Latest Stories",
      windowLabel: "today",
      matches: [
        sampleCorpus.find((s) => s.id === "sci-1")!,
        sampleCorpus.find((s) => s.id === "ng-hub-1")!,
        sampleCorpus.find((s) => s.id === "ai-1")!,
      ],
    });
    assert.doesNotMatch(mixedFormatted, /1\. 🤖 \*\*NASA Curiosity/);
    assert.match(mixedFormatted, /1\. (?:🔬|🚀) \*\*NASA Curiosity/);
    assert.match(mixedFormatted, /· official source/);
    assert.match(mixedFormatted, /· reputable press/);
    assert.doesNotMatch(mixedFormatted, /https:\/\/www\.nasa\.gov/);
    console.log("PASS Suite 5: all 10 stored-news search scenarios, per-item emoji & trust-tier badges");
  }

  // -------------------------------------------------------------------------
  // SUITE 6: Phase 5 — Delivery Telemetry Lifecycle in handleTextMessage
  // -------------------------------------------------------------------------
  {
    const h = createHarness();
    const fakeCtx = (msgId: number, text: string) =>
      ({
        chat: { id: 4242 },
        message: { message_id: msgId, text },
        replyWithChatAction: async () => true,
      }) as any;

    const emptyReply = async () => ({ entity: null, messageContext: null, repliedMessageText: null });

    // 6a. Confirmed message_id -> deliveryStatus = "delivered"
    await handleTextMessage(fakeCtx(501, "What AI model are you using?"), {
      findWhatAReplyRefersTo: emptyReply,
      handleConversationMessage: (input) => handleConversationMessage(input, h.deps as any),
      replyAndStore: async () => ({ chat: { id: 4242 }, message_id: 901 } as any),
      linkMessageToEntity: async () => {},
      updatePlaybookDeliveryStatus: h.deps.updatePlaybookDeliveryStatus,
      contextStore: h.deps.contextStore,
    });
    assert.equal(h.executions.at(-1)?.deliveryStatus, "delivered");

    // 6b. Missing message_id -> deliveryStatus = "unknown"
    await handleTextMessage(fakeCtx(502, "What AI model are you using?"), {
      findWhatAReplyRefersTo: emptyReply,
      handleConversationMessage: (input) => handleConversationMessage(input, h.deps as any),
      replyAndStore: async () => ({ chat: { id: 4242 } } as any),
      linkMessageToEntity: async () => {},
      updatePlaybookDeliveryStatus: h.deps.updatePlaybookDeliveryStatus,
      contextStore: h.deps.contextStore,
    });
    assert.equal(h.executions.at(-1)?.deliveryStatus, "unknown");

    // 6c. Telegram send error -> deliveryStatus = "failed"
    await assert.rejects(
      () =>
        handleTextMessage(fakeCtx(503, "What AI model are you using?"), {
          findWhatAReplyRefersTo: emptyReply,
          handleConversationMessage: (input) => handleConversationMessage(input, h.deps as any),
          replyAndStore: async () => {
            throw new Error("Telegram 429 Too Many Requests");
          },
          linkMessageToEntity: async () => {},
          updatePlaybookDeliveryStatus: h.deps.updatePlaybookDeliveryStatus,
          contextStore: h.deps.contextStore,
        }),
      /Telegram 429 Too Many Requests/
    );
    assert.equal(h.executions.at(-1)?.deliveryStatus, "failed");
    assert.match(h.executions.at(-1)?.error ?? "", /429 Too Many Requests/);
    console.log("PASS Suite 6: delivery_status lifecycle (delivered / unknown / failed)");
  }

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log("All 6 black-box acceptance suites passed cleanly (zero live DB writes, 0 outbound HTTP requests).");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    fetchTrap.restore();
  });
