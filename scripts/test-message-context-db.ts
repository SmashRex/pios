import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

prepareIsolatedDbEnv();

const [
  { db, pool },
  { conversationContext, telegramMessageContexts },
  { defaultContextStore, resolveStoryReference },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
  import("../src/intelligence/interaction/context-resolver.js"),
]);

const TEST_CHAT_ID = -99990001;

async function main(): Promise<void> {
  await assertDisposableTestDatabase(db);
  try {
    await defaultContextStore.saveMessageContext?.({
      chatId: TEST_CHAT_ID,
      messageId: 1001,
      replyToMessageId: 1000,
      contextType: "stored_news_search",
      query: "AI and technology",
      briefId: null,
      items: [
        {
          position: 1,
          newsItemId: null,
          title: "Story 1",
          url: "https://example.com/1",
          source: "NASA",
          publishedAt: null,
          summary: "s1",
          why: null,
          category: "AI",
          line: "s1",
          trustTier: 1,
        },
        {
          position: 2,
          newsItemId: null,
          title: "Curiosity Rover",
          url: "https://science.nasa.gov/curiosity",
          source: "NASA",
          publishedAt: null,
          summary: "s2",
          why: null,
          category: "Science",
          line: "s2",
          trustTier: 1,
        },
      ],
    });

    await defaultContextStore.saveMessageContext?.({
      chatId: TEST_CHAT_ID,
      messageId: 1002,
      replyToMessageId: 1001,
      contextType: "story_explanation",
      query: "Curiosity Rover",
      briefId: null,
      items: [
        {
          position: 1,
          newsItemId: null,
          title: "Curiosity Rover",
          url: "https://science.nasa.gov/curiosity",
          source: "NASA",
          publishedAt: null,
          summary: "s2",
          why: null,
          category: "Science",
          line: "s2",
          trustTier: 1,
        },
      ],
    });

    await defaultContextStore.saveMessageContext?.({
      chatId: TEST_CHAT_ID,
      messageId: 1003,
      replyToMessageId: null,
      contextType: "watch_list",
      query: "topic watches",
      briefId: null,
      items: [],
    });

    const loaded = await defaultContextStore.getMessageContext?.(TEST_CHAT_ID, 1001);
    assert.equal(loaded?.items.length, 2);

    const resolvedLink = await resolveStoryReference(
      { chatId: TEST_CHAT_ID, refersToPrevious: true },
      defaultContextStore
    );
    assert.equal(resolvedLink.status, "resolved");
    assert.equal(
      resolvedLink.status === "resolved" ? resolvedLink.item.url : null,
      "https://science.nasa.gov/curiosity"
    );

    const resolvedReply = await resolveStoryReference(
      { chatId: TEST_CHAT_ID, repliedToMessageId: 1001, itemNumber: 2 },
      defaultContextStore
    );
    assert.equal(resolvedReply.status, "resolved");
    assert.equal(
      resolvedReply.status === "resolved" ? resolvedReply.item.title : null,
      "Curiosity Rover"
    );

    console.log("PASS Real PostgreSQL persistence, watch-list isolation, and reply resolution verified");
  } finally {
    await db.delete(telegramMessageContexts).where(eq(telegramMessageContexts.chatId, TEST_CHAT_ID));
    await db.delete(conversationContext).where(eq(conversationContext.chatId, TEST_CHAT_ID));
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("message-context DB test failed:", error);
  process.exitCode = 1;
});
