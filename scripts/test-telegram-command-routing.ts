import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Update } from "grammy/types";
import type { BriefResult } from "../src/brief/get-brief.js";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-telegram-command-routing");
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TOKEN";
process.env.TELEGRAM_OWNER_CHAT_ID1 = "4242";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-123456";
process.env.DOCUMENTS_ENABLED = "true";

const [{ isDatabaseConfigured }, { buildBot }] = await Promise.all([
  import("../src/config.js"),
  import("../src/telegram/bot.js"),
]);

assert.equal(isDatabaseConfigured, false, "Telegram unit tests must not use a live database");

const OWNER_CHAT_ID = 4242;
const OTHER_CHAT_ID = 9191;
const replies: string[] = [];
const genericMessages: string[] = [];
const requestedHours: number[] = [];
const linkedBriefs: string[] = [];
const savedUpdates = new Set<number>();
let briefResult: BriefResult = {
  text: "Mock stored-news brief",
  briefId: "brief-test-id",
  note: "built a new daily brief",
};
let saveCalls = 0;
let documentSaveCalls = 0;
let documentDownloadCalls = 0;
let nextBriefError: Error | null = null;
const watchers: { id: string; name: string; keywords: string[]; enabled: boolean; createdAt: Date }[] = [];
const deletedDocuments: string[] = [];
let passed = 0;

function update(updateId: number, chatId: number, text: string, withEntity = false): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1_798_000_000,
      chat: { id: chatId, type: "private" as const, first_name: "Test owner" },
      from: { id: chatId, is_bot: false as const, first_name: "Test owner" },
      text,
      ...(withEntity
        ? { entities: [{ offset: 0, length: text.split(/\s/, 1)[0]!.length, type: "bot_command" as const }] }
        : {}),
    },
  };
}

async function test(name: string, run: () => Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function documentUpdate(updateId: number, chatId: number): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1_798_000_000,
      chat: { id: chatId, type: "private" as const, first_name: "Test owner" },
      from: { id: chatId, is_bot: false as const, first_name: "Test owner" },
      document: {
        file_id: "test-file-id",
        file_unique_id: "test-file-unique-id",
        file_name: "notes.txt",
        mime_type: "text/plain",
        file_size: 4,
      },
    },
  };
}

const bot = buildBot({
  token: "123456:TEST_TOKEN",
  ownerChatId: OWNER_CHAT_ID,
  saveIncoming: async (ctx) => {
    saveCalls += 1;
    const id = ctx.update.update_id;
    if (savedUpdates.has(id)) return false;
    savedUpdates.add(id);
    return true;
  },
  replyAndStore: async (ctx, text) => {
    replies.push(text);
    return { chat: { id: ctx.chat?.id ?? OWNER_CHAT_ID }, message_id: 50_000 + replies.length };
  },
  handleTextMessage: async (ctx) => {
    genericMessages.push(ctx.message?.text ?? "");
  },
  getBrief: async (options: { hours?: number; now?: Date } = {}) => {
    requestedHours.push(options.hours ?? 24);
    if (nextBriefError) {
      const error = nextBriefError;
      nextBriefError = null;
      throw error;
    }
    return briefResult;
  },
  linkMessageToEntity: async (params) => {
    linkedBriefs.push(params.entityId);
  },
  sendTyping: async () => {},
  saveDocument: async (filename) => {
    documentSaveCalls += 1;
    return { id: "document-test-id", filename, duplicate: false };
  },
  downloadDocument: async (_token, fileId, _getFile) => {
    documentDownloadCalls += 1;
    assert.equal(fileId, "test-file-id");
    return Buffer.from("test");
  },
  searchStoredDocuments: async () => [
    {
      id: "document-test-id",
      filename: "notes.txt",
      createdAt: new Date(),
      excerpt: "Stored evidence for this test.",
    },
  ],
  deleteStoredDocument: async (id) => {
    deletedDocuments.push(id);
    return true;
  },
  getStoredDocumentById: async (id: string) => ({
    id,
    filename: "notes.txt",
    sha256: "test-sha256",
    sizeBytes: 1024,
  }),
  createTopicWatcher: async (name, keywords) => {
    const watcher = {
      id: randomUUID(),
      name,
      keywords: keywords.map((keyword) => keyword.trim().toLocaleLowerCase()),
      enabled: true,
      createdAt: new Date(),
    };
    watchers.push(watcher);
    return watcher;
  },
  listTopicWatchers: async () => watchers,
  deleteTopicWatcher: async (name) => {
    const index = watchers.findIndex((watcher) => watcher.name === name);
    if (index < 0) return false;
    watchers.splice(index, 1);
    return true;
  },
  getTopicWatcherById: async (id: string) => watchers.find((watcher) => watcher.id === id) ?? null,
  deleteTopicWatcherById: async (id: string) => {
    const index = watchers.findIndex((watcher) => watcher.id === id);
    if (index < 0) return false;
    watchers.splice(index, 1);
    return true;
  },
});
bot.botInfo = {
  id: 123456,
  is_bot: true,
  first_name: "PIOS test bot",
  username: "pios_test_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as typeof bot.botInfo;

try {
  await test("/start reaches its dedicated handler", async () => {
    const before = replies.length;
    await bot.handleUpdate(update(1, OWNER_CHAT_ID, "/start", true));
    assert.match(replies[before] ?? "", /Personal Intelligence OS is online/);
    assert.equal(genericMessages.length, 0);
  });

  await test("/brief without a Telegram command entity reaches the brief workflow, not generic AI", async () => {
    const before = replies.length;
    await bot.handleUpdate(update(2, OWNER_CHAT_ID, "/brief"));
    assert.equal(requestedHours.at(-1), 24);
    assert.equal(replies[before], "Mock stored-news brief");
    assert.equal(linkedBriefs.at(-1), "brief-test-id");
    assert.equal(genericMessages.length, 0);
  });

  await test("documented hour arguments and command mentions are preserved", async () => {
    await bot.handleUpdate(update(3, OWNER_CHAT_ID, "/brief 120"));
    assert.equal(requestedHours.at(-1), 120);
    await bot.handleUpdate(update(4, OWNER_CHAT_ID, "/brief@PIOS_Test_Bot 24h"));
    assert.equal(requestedHours.at(-1), 24);
    assert.equal(genericMessages.length, 0);
  });

  await test("unknown slash commands receive an unsupported-command response", async () => {
    const before = replies.length;
    await bot.handleUpdate(update(5, OWNER_CHAT_ID, "/unknown"));
    assert.match(replies[before] ?? "", /don't recognize \/unknown/);
    assert.equal(genericMessages.length, 0);
  });

  await test("ordinary text still reaches the existing generic message path", async () => {
    await bot.handleUpdate(update(6, OWNER_CHAT_ID, "What is happening today?"));
    assert.equal(genericMessages.at(-1), "What is happening today?");
  });

  await test("watcher commands are explicit and bypass generic intent classification", async () => {
    const before = replies.length;
    await bot.handleUpdate(update(11, OWNER_CHAT_ID, "/watch add AI research | Gemini, agents"));
    assert.match(replies[before] ?? "", /created for: gemini, agents/);
    await bot.handleUpdate(update(12, OWNER_CHAT_ID, "/watch list"));
    const watchReply = replies.at(-1) ?? "";
    assert.match(watchReply, /Your Active Topic Watches/);
    assert.match(watchReply, /1\.\s+\S+\s+\*\*AI research\*\*/);
    assert.match(watchReply, /gemini · agents/);
    await bot.handleUpdate(update(13, OWNER_CHAT_ID, "/watch remove AI research"));
    const watchConfirmation = /\/confirm ([0-9a-f-]{36})/i.exec(replies.at(-1) ?? "")?.[1];
    assert.ok(watchConfirmation);
    await bot.handleUpdate(update(18, OWNER_CHAT_ID, `/confirm ${watchConfirmation}`));
    assert.equal(genericMessages.at(-1), `/confirm ${watchConfirmation}`);
    assert.equal(watchers.length, 1, "watch removal must wait for shared orchestrator confirmation");
  });

  await test("document search and delete commands use their dedicated services", async () => {
    const before = replies.length;
    const id = "123e4567-e89b-42d3-a456-426614174000";
    await bot.handleUpdate(update(14, OWNER_CHAT_ID, "/docsearch evidence"));
    assert.match(replies[before] ?? "", /notes\.txt/);
    assert.match(replies[before] ?? "", /Stored evidence/);
    await bot.handleUpdate(update(15, OWNER_CHAT_ID, `/docdelete ${id}`));
    const documentConfirmation = /\/confirm ([0-9a-f-]{36})/i.exec(replies.at(-1) ?? "")?.[1];
    assert.ok(documentConfirmation);
    await bot.handleUpdate(update(19, OWNER_CHAT_ID, `/confirm ${documentConfirmation}`));
    assert.equal(genericMessages.at(-1), `/confirm ${documentConfirmation}`);
    assert.deepEqual(deletedDocuments, [], "document deletion must wait for shared orchestrator confirmation");
  });

  await test("empty stored-news results explain scheduled collection and stored-only evidence", async () => {
    briefResult = { text: null, briefId: null, note: "no stories to choose from" };
    const before = replies.length;
    await bot.handleUpdate(update(7, OWNER_CHAT_ID, "/brief"));
    assert.match(replies[before] ?? "", /stored news items/i);
    assert.match(replies[before] ?? "", /Feed checks run periodically/);
    assert.match(replies[before] ?? "", /stored stories only/);
    briefResult = {
      text: "Mock stored-news brief",
      briefId: "brief-test-id",
      note: "built a new daily brief",
    };
  });

  await test("brief failures return a safe message without exposing internal details", async () => {
    nextBriefError = new Error("internal database detail must not be sent");
    const before = replies.length;
    const originalError = console.error;
    console.error = () => {};
    try {
      await bot.handleUpdate(update(8, OWNER_CHAT_ID, "/brief"));
    } finally {
      console.error = originalError;
    }
    assert.equal(replies[before], "I couldn't build the brief right now. Please try again in a few minutes.");
    assert.doesNotMatch(replies[before] ?? "", /internal database detail/);
  });

  await test("unauthorized chats are ignored before persistence or command handling", async () => {
    const beforeSave = saveCalls;
    const beforeReply = replies.length;
    const beforeGeneric = genericMessages.length;
    await bot.handleUpdate(update(9, OTHER_CHAT_ID, "/brief"));
    assert.equal(saveCalls, beforeSave);
    assert.equal(replies.length, beforeReply);
    assert.equal(genericMessages.length, beforeGeneric);
  });

  await test("unauthorized document uploads stop before download or persistence", async () => {
    const beforeSave = saveCalls;
    const beforeDocument = documentSaveCalls;
    const beforeDownload = documentDownloadCalls;
    const beforeReply = replies.length;
    await bot.handleUpdate(documentUpdate(16, OTHER_CHAT_ID));
    assert.equal(saveCalls, beforeSave);
    assert.equal(documentSaveCalls, beforeDocument);
    assert.equal(documentDownloadCalls, beforeDownload);
    assert.equal(replies.length, beforeReply);
  });

  await test("authorized document upload uses the bounded downloader and parser service", async () => {
    const beforeReply = replies.length;
    await bot.handleUpdate(documentUpdate(17, OWNER_CHAT_ID));
    assert.equal(documentDownloadCalls, 1);
    assert.equal(documentSaveCalls, 1);
    assert.match(replies[beforeReply] ?? "", /Document extracted and stored/);
  });

  await test("duplicate Telegram updates remain suppressed", async () => {
    const before = replies.length;
    const duplicate = update(10, OWNER_CHAT_ID, "/start", true);
    await bot.handleUpdate(duplicate);
    await bot.handleUpdate(duplicate);
    assert.equal(replies.length, before + 1);
  });

  await test("/watch remove lists matching watch IDs on ambiguity and resolves exact UUIDs", async () => {
    const idA = randomUUID();
    const idB = randomUUID();
    watchers.splice(
      0,
      watchers.length,
      { id: idA, name: "AI", keywords: ["ai"], enabled: true, createdAt: new Date() },
      { id: idB, name: "ai", keywords: ["agents"], enabled: true, createdAt: new Date() }
    );
    await bot.handleUpdate(update(20, OWNER_CHAT_ID, "/watch remove AI"));
    const ambiguousReply = replies.at(-1) ?? "";
    assert.match(ambiguousReply, /Multiple topic watches match/i);
    assert.ok(ambiguousReply.includes(idA) && ambiguousReply.includes(idB));
    assert.doesNotMatch(ambiguousReply, /\/confirm\s+[0-9a-f-]{36}/i);

    await bot.handleUpdate(update(21, OWNER_CHAT_ID, `/watch remove ${idB}`));
    const exactIdReply = replies.at(-1) ?? "";
    assert.match(exactIdReply, /Confirm removal of topic watch "ai" with \/confirm [0-9a-f-]{36}/i);

    await bot.handleUpdate(update(22, OWNER_CHAT_ID, `/watch remove ${randomUUID()}`));
    assert.match(replies.at(-1) ?? "", /couldn't find a topic watch with that ID\. No action was taken\./i);
  });

  await test("/remind command DB failures return safe user-facing responses without crashing", async () => {
    const failingBot = buildBot({
      token: "123456:TEST_TOKEN",
      ownerChatId: OWNER_CHAT_ID,
      saveIncoming: async () => true,
      replyAndStore: async (ctx, text) => {
        replies.push(text);
        return { chat: { id: ctx.chat?.id ?? OWNER_CHAT_ID }, message_id: 60_000 + replies.length };
      },
      listReminders: async () => {
        throw new Error("ETIMEDOUT secret-db-detail");
      },
      findReminderByReference: async () => {
        throw new Error("ECONNREFUSED secret-db-detail");
      },
      createReminder: async () => {
        throw new Error("db insert failed secret-db-detail");
      },
    });
    failingBot.botInfo = bot.botInfo;

    await failingBot.handleUpdate(update(23, OWNER_CHAT_ID, "/remind cancel 1"));
    assert.equal(replies.at(-1), "I couldn't cancel that reminder right now. No action was taken.");
    assert.doesNotMatch(replies.at(-1) ?? "", /secret-db-detail|ECONNREFUSED/);

    await failingBot.handleUpdate(update(24, OWNER_CHAT_ID, "/remind list"));
    assert.equal(replies.at(-1), "I couldn't read reminders right now. Please try again later.");

    await failingBot.handleUpdate(update(25, OWNER_CHAT_ID, "/remind done 1"));
    assert.equal(replies.at(-1), "I couldn't complete that reminder right now. No action was taken.");

    await failingBot.handleUpdate(update(26, OWNER_CHAT_ID, "/remind Pay rent tomorrow at 9am"));
    assert.equal(replies.at(-1), "I couldn't save that reminder right now. Please try again later.");
  });

  await test("slash destructive commands (/watch remove, /docdelete, /remind cancel) fail closed when central gate denies", async () => {
    const gatedReplies: string[] = [];
    const { PLAYBOOK_REGISTRY } = await import("../src/intelligence/playbooks/registry.js");
    const gatedRegistry = PLAYBOOK_REGISTRY.map((entry) => ({
      ...entry,
      requiresOwnerApprovalFor: [],
    }));
    const gatedBot = buildBot({
      token: "123456:TEST_TOKEN",
      ownerChatId: OWNER_CHAT_ID,
      saveIncoming: async () => true,
      replyAndStore: async (ctx, text) => {
        gatedReplies.push(text);
        return { chat: { id: ctx.chat?.id ?? OWNER_CHAT_ID }, message_id: 70_000 + gatedReplies.length };
      },
      listTopicWatchers: async () => [
        { id: randomUUID(), name: "AI Watch", keywords: ["ai"], enabled: true, createdAt: new Date() },
      ],
      getStoredDocumentById: async (id) => ({
        id,
        chatId: OWNER_CHAT_ID,
        filename: "test.pdf",
        mimeType: "application/pdf",
        sha256: "deadbeef",
        sizeBytes: 42,
        status: "ready" as const,
        extractedText: "text",
        summary: "sum",
        pageCount: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findReminderByReference: async () => ({
        status: "resolved" as const,
        reminder: {
          id: randomUUID(),
          chatId: OWNER_CHAT_ID,
          title: "Pay rent",
          notes: null,
          dueAt: new Date("2027-02-01T09:00:00.000Z"),
          timeZone: "Africa/Lagos",
          status: "pending" as const,
          recurrence: "none" as const,
          urgency: "normal" as const,
          notifyVia: "telegram" as const,
          nextNotifyAt: null,
          lastNotifiedAt: null,
          completedAt: null,
          cancelledAt: null,
          deliveryAttempts: 0,
          lastError: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }),
      playbookRegistry: gatedRegistry,
    });
    gatedBot.botInfo = bot.botInfo;

    await gatedBot.handleUpdate(update(27, OWNER_CHAT_ID, "/watch remove AI Watch"));
    assert.match(gatedReplies.at(-1) ?? "", /could not prepare that destructive action safely/i);
    assert.doesNotMatch(gatedReplies.at(-1) ?? "", /\/confirm\s+[0-9a-f-]{36}/i);

    await gatedBot.handleUpdate(update(28, OWNER_CHAT_ID, `/docdelete ${randomUUID()}`));
    assert.match(gatedReplies.at(-1) ?? "", /could not prepare that destructive action safely/i);
    assert.doesNotMatch(gatedReplies.at(-1) ?? "", /\/confirm\s+[0-9a-f-]{36}/i);

    await gatedBot.handleUpdate(update(29, OWNER_CHAT_ID, "/remind cancel 1"));
    assert.match(gatedReplies.at(-1) ?? "", /could not prepare that destructive action safely/i);
    assert.doesNotMatch(gatedReplies.at(-1) ?? "", /\/confirm\s+[0-9a-f-]{36}/i);
  });

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log(`\n${passed} Telegram command-routing tests passed (0 outbound HTTP requests)`);
} catch (error) {
  console.error("Telegram command-routing test failure:", error);
  process.exitCode = 1;
} finally {
  fetchTrap.restore();
}
