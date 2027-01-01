import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { installNoExternalFetchTrap } from "./offline-test-env.js";

// Keep this DB test strictly offline with respect to external AI/Telegram providers
// and guard all DB execution through test-db-guard.ts.
process.env.GEMINI_API_KEY = "";
process.env.GEMINI_API_KEY1 = "";
process.env.GEMINI_API_KEY_1 = "";
process.env.GEMINI_API_KEY_2 = "";
process.env.GEMINI_API_KEY_3 = "";
process.env.GEMINI_API_KEY_4 = "";
process.env.OPENROUTER_API_KEY = "";
process.env.RESEND_API_KEY = "";
process.env.TAVILY_API_KEY = "";
process.env.TELEGRAM_BOT_TOKEN = "";
process.env.NODE_ENV = "test";
process.env.PIOS_DISABLE_ENV_FILE = "true";

const { prepareIsolatedDbEnv, assertDisposableTestDatabase } =
  await import("./test-db-guard.js");
const connectionString = prepareIsolatedDbEnv();
assert.ok(connectionString.length > 0);

const fetchTrap = installNoExternalFetchTrap("test-pending-clarifications-db");

const [{ db, pool }, { conversationContext, pendingClarifications, playbookExecutions, telegramMessages }, { defaultPendingClarificationStore }, { handleConversationMessage }, { defaultContextStore }] =
  await Promise.all([
    import("../src/db/client.js"),
    import("../src/db/schema.js"),
    import("../src/intelligence/interaction/pending-clarification.js"),
    import("../src/intelligence/interaction/conversation-service.js"),
    import("../src/intelligence/interaction/context-resolver.js"),
  ]);

await assertDisposableTestDatabase(db);

const suffix = randomUUID().slice(0, 8);
const baseNum = Number.parseInt(suffix, 16) % 1_000_000;
const CHAT_A = 920_000_000 + baseNum * 2;
const CHAT_B = CHAT_A + 1;
const TEST_CHATS = [CHAT_A, CHAT_B];

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

async function cleanup() {
  await db.delete(pendingClarifications).where(inArray(pendingClarifications.chatId, TEST_CHATS));
  await db.delete(conversationContext).where(inArray(conversationContext.chatId, TEST_CHATS));
  await db.delete(telegramMessages).where(inArray(telegramMessages.chatId, TEST_CHATS));
  await db.delete(playbookExecutions).where(inArray(playbookExecutions.chatId, TEST_CHATS));
}

try {
  // Confirm zero prior rows for our synthetic chat IDs
  const preRows = await db
    .select({ id: pendingClarifications.id })
    .from(pendingClarifications)
    .where(inArray(pendingClarifications.chatId, TEST_CHATS));
  assert.equal(preRows.length, 0, "Expected zero pre-existing rows for synthetic chats");

  // B. Persistence across separate database operations & connections
  await test("B. Persistence: create, retrieve, update, and re-read across independent DB clients", async () => {
    const t0 = new Date("2026-12-30T10:00:00.000Z");
    const saved = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: `P3-PG-${suffix} Remind me to submit taxes`,
      promptText: "When should I remind you?",
      payload: { title: "Submit taxes", missingField: "schedule", marker: suffix },
      repliedToMessageId: 101,
      ttlMs: 300_000,
      now: t0,
    });

    assert.equal(saved.status, "active");
    assert.equal(saved.chatId, CHAT_A);
    assert.equal(saved.ttlSeconds, 300);
    assert.equal(saved.resolvedAt, null);

    // Separate independent pg.Client connection verifies durability
    const readerClient = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
    await readerClient.connect();
    try {
      const readerDb = drizzle(readerClient);
      const rows = await readerDb
        .select()
        .from(pendingClarifications)
        .where(eq(pendingClarifications.id, saved.id));
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.chatId, CHAT_A);
      assert.equal(rows[0]!.status, "active");
      assert.equal(rows[0]!.repliedToMessageId, 101);
      assert.deepEqual(rows[0]!.payload, { title: "Submit taxes", missingField: "schedule", marker: suffix });
    } finally {
      await readerClient.end();
    }

    const active = await defaultPendingClarificationStore.getActive(CHAT_A, new Date(t0.getTime() + 10_000));
    assert.ok(active);
    assert.equal(active.id, saved.id);
    assert.equal(active.status, "active");

    const resolved = await defaultPendingClarificationStore.transition(
      CHAT_A,
      saved.id,
      "resolved",
      new Date(t0.getTime() + 20_000)
    );
    assert.ok(resolved);
    assert.equal(resolved.status, "resolved");
    assert.ok(resolved.resolvedAt instanceof Date);

    // Verify resolved record is no longer returned by getActive across fresh read
    const afterResolve = await defaultPendingClarificationStore.getActive(
      CHAT_A,
      new Date(t0.getTime() + 30_000)
    );
    assert.equal(afterResolve, null);
  });

  // C. Ownership and isolation
  await test("C. Ownership & isolation: chatB cannot read, transition, cancel, or hijack chatA clarification", async () => {
    const t0 = new Date("2026-12-30T11:00:00.000Z");
    const owned = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "document_disambiguation",
      originalIntent: "SEARCH_DOCUMENTS",
      originalMessage: `P3-PG-${suffix} Find report`,
      promptText: "Which document?",
      payload: { marker: suffix },
      ttlMs: 300_000,
      now: t0,
    });

    const otherActive = await defaultPendingClarificationStore.getActive(CHAT_B, new Date(t0.getTime() + 1_000));
    assert.equal(otherActive, null);

    const hijackTransition = await defaultPendingClarificationStore.transition(
      CHAT_B,
      owned.id,
      "resolved",
      new Date(t0.getTime() + 2_000)
    );
    assert.equal(hijackTransition, null);

    const hijackCancelAll = await defaultPendingClarificationStore.cancelAllActive(
      CHAT_B,
      new Date(t0.getTime() + 3_000)
    );
    assert.equal(hijackCancelAll, 0);

    // End-to-end conversation check: chatB sending a selection reply does NOT alter chatA's active row
    await handleConversationMessage(
      {
        chatId: CHAT_B,
        messageId: 201,
        text: "the first one",
        now: new Date(t0.getTime() + 4_000),
      },
      {
        contextStore: defaultContextStore,
        interpretLanguageUnderstanding: async () => null,
        askAi: async () => ({
          provider: "gemini",
          modelId: "stub",
          text: "No active selection.",
          latencyMs: 1,
          fallbackCount: 0,
          attempts: [],
        }),
      }
    );

    const stillActive = await defaultPendingClarificationStore.getActive(CHAT_A, new Date(t0.getTime() + 5_000));
    assert.ok(stillActive);
    assert.equal(stillActive.id, owned.id);
    assert.equal(stillActive.status, "active");

    await defaultPendingClarificationStore.cancelAllActive(CHAT_A, new Date(t0.getTime() + 6_000));
  });

  // D. Superseding within same chat while leaving unrelated chat intact
  await test("D. Superseding: saving a new clarification marks prior active in same chat superseded, leaving other chat active", async () => {
    const t0 = new Date("2026-12-30T12:00:00.000Z");
    const c1 = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "First clarification",
      promptText: "First prompt",
      ttlMs: 300_000,
      now: t0,
    });
    const cOther = await defaultPendingClarificationStore.save({
      chatId: CHAT_B,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "ChatB active clarification",
      promptText: "ChatB prompt",
      ttlMs: 300_000,
      now: new Date(t0.getTime() + 1_000),
    });

    const c2 = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "update_reminder",
      originalIntent: "UPDATE_REMINDER",
      originalMessage: "Second clarification",
      promptText: "Second prompt",
      ttlMs: 300_000,
      now: new Date(t0.getTime() + 2_000),
    });

    const activeA = await defaultPendingClarificationStore.getActive(CHAT_A, new Date(t0.getTime() + 3_000));
    assert.equal(activeA?.id, c2.id);

    const activeB = await defaultPendingClarificationStore.getActive(CHAT_B, new Date(t0.getTime() + 3_000));
    assert.equal(activeB?.id, cOther.id);
    assert.equal(activeB?.status, "active");

    const rowsA = await db
      .select()
      .from(pendingClarifications)
      .where(and(eq(pendingClarifications.chatId, CHAT_A), inArray(pendingClarifications.id, [c1.id, c2.id])));
    const byId = new Map(rowsA.map((r) => [r.id, r]));
    assert.equal(byId.get(c1.id)?.status, "superseded");
    assert.ok(byId.get(c1.id)?.resolvedAt instanceof Date);
    assert.equal(byId.get(c2.id)?.status, "active");

    await defaultPendingClarificationStore.cancelAllActive(CHAT_A, new Date(t0.getTime() + 4_000));
    await defaultPendingClarificationStore.cancelAllActive(CHAT_B, new Date(t0.getTime() + 4_000));
  });

  // E. Expiry transitions active -> expired and prevents resumption
  await test("E. Expiry: expired row transitions to expired in DB and is not returned as active or resolvable", async () => {
    const t0 = new Date("2026-12-30T13:00:00.000Z");
    const shortLived = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Expired draft",
      promptText: "When?",
      ttlMs: 1_000,
      now: t0,
    });

    const afterTtl = new Date(t0.getTime() + 2_000);
    const activeAfter = await defaultPendingClarificationStore.getActive(CHAT_A, afterTtl);
    assert.equal(activeAfter, null);

    const dbRow = await db
      .select()
      .from(pendingClarifications)
      .where(eq(pendingClarifications.id, shortLived.id));
    assert.equal(dbRow[0]?.status, "expired");
    assert.ok(dbRow[0]?.resolvedAt instanceof Date);

    // Also test direct transition attempt on an un-swept expired active row
    const unswept = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Unswept expired draft",
      promptText: "When?",
      ttlMs: 1_000,
      now: t0,
    });
    const resolveExpired = await defaultPendingClarificationStore.transition(
      CHAT_A,
      unswept.id,
      "resolved",
      afterTtl
    );
    assert.equal(resolveExpired, null, "Cannot resolve an expired clarification");

    const unsweptRow = await db
      .select()
      .from(pendingClarifications)
      .where(eq(pendingClarifications.id, unswept.id));
    assert.equal(unsweptRow[0]?.status, "expired");
  });

  // F. All 5 lifecycle states & invalid/disallowed transitions rejected
  await test("F. Lifecycle states & invalid transition rejection: active, resolved, cancelled, superseded, expired", async () => {
    const t0 = new Date("2026-12-30T14:00:00.000Z");

    // 1. Active -> Resolved
    const recRes = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "State resolved test",
      promptText: "When?",
      ttlMs: 300_000,
      now: t0,
    });
    const outRes = await defaultPendingClarificationStore.transition(CHAT_A, recRes.id, "resolved", t0);
    assert.equal(outRes?.status, "resolved");

    // Disallowed: resolved -> cancelled / expired / superseded
    assert.equal(await defaultPendingClarificationStore.transition(CHAT_A, recRes.id, "cancelled", t0), null);
    assert.equal(await defaultPendingClarificationStore.transition(CHAT_A, recRes.id, "expired", t0), null);

    // 2. Active -> Cancelled
    const recCan = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "State cancelled test",
      promptText: "When?",
      ttlMs: 300_000,
      now: t0,
    });
    const outCan = await defaultPendingClarificationStore.transition(CHAT_A, recCan.id, "cancelled", t0);
    assert.equal(outCan?.status, "cancelled");
    assert.equal(await defaultPendingClarificationStore.transition(CHAT_A, recCan.id, "resolved", t0), null);

    // 3. Active -> Superseded
    const recSup = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "State superseded test",
      promptText: "When?",
      ttlMs: 300_000,
      now: t0,
    });
    const outSup = await defaultPendingClarificationStore.transition(CHAT_A, recSup.id, "superseded", t0);
    assert.equal(outSup?.status, "superseded");
    assert.equal(await defaultPendingClarificationStore.transition(CHAT_A, recSup.id, "resolved", t0), null);

    // 4. Active -> Expired
    const recExp = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "State expired test",
      promptText: "When?",
      ttlMs: 300_000,
      now: t0,
    });
    const outExp = await defaultPendingClarificationStore.transition(CHAT_A, recExp.id, "expired", t0);
    assert.equal(outExp?.status, "expired");
    assert.equal(await defaultPendingClarificationStore.transition(CHAT_A, recExp.id, "resolved", t0), null);

    // 5. Invalid target status ('active' or bogus), invalid UUID, and nonexistent UUID
    const recActive = await defaultPendingClarificationStore.save({
      chatId: CHAT_A,
      kind: "create_reminder",
      originalIntent: "CREATE_REMINDER",
      originalMessage: "Active guard test",
      promptText: "When?",
      ttlMs: 300_000,
      now: t0,
    });
    assert.equal(
      await defaultPendingClarificationStore.transition(CHAT_A, recActive.id, "active" as never, t0),
      null
    );
    assert.equal(
      await defaultPendingClarificationStore.transition(CHAT_A, recActive.id, "bogus_state" as never, t0),
      null
    );
    assert.equal(
      await defaultPendingClarificationStore.transition(CHAT_A, "not-a-uuid", "resolved", t0),
      null
    );
    assert.equal(
      await defaultPendingClarificationStore.transition(CHAT_A, randomUUID(), "resolved", t0),
      null
    );

    // Confirm recActive stayed 'active' in DB despite disallowed calls
    const checkActive = await defaultPendingClarificationStore.getActive(CHAT_A, new Date(t0.getTime() + 1_000));
    assert.equal(checkActive?.id, recActive.id);
    assert.equal(checkActive?.status, "active");

    await defaultPendingClarificationStore.cancelAllActive(CHAT_A, t0);
  });

  console.log(`\n${passed} PostgreSQL pending clarification verification tests passed`);
} finally {
  await cleanup();
  const leftoverPending = await db
    .select({ id: pendingClarifications.id })
    .from(pendingClarifications)
    .where(inArray(pendingClarifications.chatId, TEST_CHATS));
  const leftoverContext = await db
    .select({ chatId: conversationContext.chatId })
    .from(conversationContext)
    .where(inArray(conversationContext.chatId, TEST_CHATS));
  const leftoverMsgs = await db
    .select({ id: telegramMessages.id })
    .from(telegramMessages)
    .where(inArray(telegramMessages.chatId, TEST_CHATS));
  console.log(
    `Cleanup verified: pending_clarifications=${leftoverPending.length}, conversation_context=${leftoverContext.length}, telegram_messages=${leftoverMsgs.length}`
  );
  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected zero outbound network requests");
  fetchTrap.restore();
  await pool.end().catch(() => {});
}
