import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";

// Guardrails must come strictly from externally supplied environment variables
// pointing at an isolated, disposable test database.
const { prepareIsolatedDbEnv, assertDisposableTestDatabase } =
  await import("./test-db-guard.js");
const testDbUrl = prepareIsolatedDbEnv();
assert.ok(testDbUrl.length > 0);

const { db } = await import("../src/db/client.js");
const {
  conversationContext,
  destructiveConfirmations,
  documents,
  playbookExecutions,
  reminders,
  topicWatchers,
} = await import("../src/db/schema.js");
const { createDestructiveConfirmation, clearDestructiveConfirmationsForTest, peekDestructiveConfirmationByToken, consumeDestructiveConfirmation } =
  await import("../src/safety/destructive-confirmations.js");
const { handleConversationMessage } =
  await import("../src/intelligence/interaction/conversation-service.js");

await assertDisposableTestDatabase(db);

const suffix = randomUUID();
const chatId =
  910000000 +
  (Number.parseInt(suffix.replace(/-/g, "").slice(0, 8), 16) % 100000);
const fixtureIds: string[] = [];

async function cleanup() {
  await db.delete(destructiveConfirmations).where(eq(destructiveConfirmations.chatId, chatId));
  await db.delete(playbookExecutions).where(eq(playbookExecutions.chatId, chatId));
  await db.delete(conversationContext).where(eq(conversationContext.chatId, chatId));
  await db.delete(reminders).where(eq(reminders.chatId, chatId));
  for (const id of fixtureIds) {
    await db.delete(documents).where(eq(documents.id, id));
  }
  await db.delete(topicWatchers).where(
    and(
      eq(topicWatchers.name, `BatchC-Watch-${suffix}`)
    )
  );
  clearDestructiveConfirmationsForTest();
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

try {
  await test("confirmation table exists with a clean synthetic row count", async () => {
    const table = await db.execute(
      sql`SELECT to_regclass('public.destructive_confirmations') AS table_name`
    ) as { rows?: Array<{ table_name?: string }> };
    assert.equal(table.rows?.[0]?.table_name, "destructive_confirmations");
    const existingSynthetic = await db
      .select({ id: destructiveConfirmations.id })
      .from(destructiveConfirmations)
      .where(eq(destructiveConfirmations.chatId, chatId))
      .limit(1);
    assert.equal(existingSynthetic.length, 0);
  });

  await test("pending confirmation survives process-local clearing and is atomic", async () => {
    const confirmation = await createDestructiveConfirmation({
      chatId,
      action: "delete_document",
      targetId: `BatchC-${suffix}`,
      targetLabel: "Synthetic document",
      targetSnapshot: { fixture: suffix },
    });

    clearDestructiveConfirmationsForTest();
    const peek = await peekDestructiveConfirmationByToken({
      chatId,
      token: confirmation.token.toUpperCase(),
    });
    assert.equal(peek.status, "confirmed");
    assert.equal(
      peek.confirmation.token,
      confirmation.token.toLowerCase(),
      "P1-D14: PostgreSQL peek must return lowercase normalized token"
    );

    const claims = await Promise.all([
      consumeDestructiveConfirmation({
        chatId,
        token: confirmation.token.toUpperCase(),
        action: "delete_document",
        targetId: `BatchC-${suffix}`,
      }),
      consumeDestructiveConfirmation({
        chatId,
        token: confirmation.token,
        action: "delete_document",
        targetId: `BatchC-${suffix}`,
      }),
    ]);
    assert.equal(claims.filter((claim) => claim.status === "confirmed").length, 1);
    assert.equal(claims.filter((claim) => claim.status === "missing").length, 1);
    const confirmedClaim = claims.find((claim) => claim.status === "confirmed");
    assert.equal(
      confirmedClaim?.confirmation.token,
      confirmation.token.toLowerCase(),
      "P1-D14: PostgreSQL consume must return lowercase normalized token"
    );

    const reuse = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "delete_document",
      targetId: `BatchC-${suffix}`,
    });
    assert.equal(reuse.status, "missing");
  });

  await test("two independent PostgreSQL clients cannot consume the same confirmation twice", async () => {
    const confirmation = await createDestructiveConfirmation({
      chatId,
      action: "delete_document",
      targetId: `Concurrent-${suffix}`,
      targetLabel: "Synthetic concurrent document",
    });
    const tokenHash = createHash("sha256").update(confirmation.token).digest("hex");
    const now = new Date();

    const clientA = new pg.Client({ connectionString: testDbUrl });
    const clientB = new pg.Client({ connectionString: testDbUrl });
    await Promise.all([clientA.connect(), clientB.connect()]);

    const dbA = drizzle(clientA);
    const dbB = drizzle(clientB);
    const claim = (clientDb: typeof dbA) =>
      clientDb
        .update(destructiveConfirmations)
        .set({ consumedAt: now })
        .where(
          and(
            eq(destructiveConfirmations.chatId, chatId),
            eq(destructiveConfirmations.tokenHash, tokenHash),
            isNull(destructiveConfirmations.consumedAt),
            gt(destructiveConfirmations.expiresAt, now),
            eq(destructiveConfirmations.action, "delete_document"),
            eq(destructiveConfirmations.targetId, `Concurrent-${suffix}`)
          )
        )
        .returning({ id: destructiveConfirmations.id });

    try {
      const [rowsA, rowsB] = await Promise.all([claim(dbA), claim(dbB)]);
      assert.equal(rowsA.length + rowsB.length, 1);
    } finally {
      await Promise.all([clientA.end(), clientB.end()]);
    }
  });

  await test("wrong owner, action, and target reject confirmation", async () => {
    const confirmation = await createDestructiveConfirmation({
      chatId,
      action: "cancel_reminder",
      targetId: `Reminder-${suffix}`,
      targetLabel: "Synthetic reminder",
    });

    const wrongOwner = await consumeDestructiveConfirmation({
      chatId: chatId + 1,
      token: confirmation.token,
      action: "cancel_reminder",
      targetId: `Reminder-${suffix}`,
    });
    assert.equal(wrongOwner.status, "missing");

    const wrongAction = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "delete_document",
      targetId: `Reminder-${suffix}`,
    });
    assert.equal(wrongAction.status, "wrong_action");

    const wrongTarget = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "cancel_reminder",
      targetId: `Reminder-other-${suffix}`,
    });
    assert.equal(wrongTarget.status, "wrong_target");

    await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "cancel_reminder",
      targetId: `Reminder-${suffix}`,
    });
  });

  await test("expired and stale confirmations fail closed", async () => {
    const confirmation = await createDestructiveConfirmation({
      chatId,
      action: "delete_document",
      targetId: `Document-${suffix}`,
      targetLabel: "Synthetic stale document",
      ttlMs: 1,
      now: new Date(Date.now() - 100),
    });
    const expired = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "delete_document",
      targetId: `Document-${suffix}`,
      now: new Date(),
    });
    assert.equal(expired.status, "expired");
  });

  await test("consumed token always reports missing before expired, wrong_action, or wrong_target", async () => {
    const issuedAt = new Date(Date.now() - 10_000);
    const confirmation = await createDestructiveConfirmation({
      chatId,
      action: "delete_document",
      targetId: `ConsumedOrder-${suffix}`,
      targetLabel: "Synthetic consumed-order document",
      ttlMs: 20_000,
      now: issuedAt,
    });

    const first = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "delete_document",
      targetId: `ConsumedOrder-${suffix}`,
      now: new Date(issuedAt.getTime() + 1_000),
    });
    assert.equal(first.status, "confirmed");

    const afterExpiry = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "delete_document",
      targetId: `ConsumedOrder-${suffix}`,
      now: new Date(issuedAt.getTime() + 30_000),
    });
    assert.equal(afterExpiry.status, "missing");

    const wrongAction = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "cancel_reminder",
      targetId: `ConsumedOrder-${suffix}`,
      now: new Date(issuedAt.getTime() + 2_000),
    });
    assert.equal(wrongAction.status, "missing");

    const wrongTarget = await consumeDestructiveConfirmation({
      chatId,
      token: confirmation.token,
      action: "delete_document",
      targetId: `ConsumedOrder-other-${suffix}`,
      now: new Date(issuedAt.getTime() + 2_000),
    });
    assert.equal(wrongTarget.status, "missing");

    const peekAfterConsume = await peekDestructiveConfirmationByToken({
      chatId,
      token: confirmation.token,
      now: new Date(issuedAt.getTime() + 30_000),
    });
    assert.equal(peekAfterConsume.status, "missing");
  });

  const makeStubInterpreter = (params: {
    text: string;
    intent: "DELETE_DOCUMENT" | "CANCEL_REMINDER" | "REMOVE_TOPIC_WATCH";
    parameters: Record<string, unknown>;
    suggestedCapability: string;
    suggestedPlaybook: string;
  }) => async () => ({
    interpretation: {
      originalText: params.text,
      interpretedText: params.text,
      normalizedText: params.text,
      intent: params.intent,
      entities: {},
      parameters: params.parameters,
      contextReferences: [],
      communicativePurpose: "request_action" as const,
      tone: "serious" as const,
      languageStyle: "standard" as const,
      ambiguities: [],
      confidence: 0.99,
      requiresClarification: false,
      suggestedCapability: params.suggestedCapability,
      suggestedPlaybook: params.suggestedPlaybook,
      reasoningSummary: "Stubbed interpretation for isolated DB test",
    },
    modelId: "test-stub",
    promptVersion: 1,
  });

  await test("synthetic document deletion executes once through orchestrator", async () => {
    const documentId = randomUUID();
    fixtureIds.push(documentId);
    await db.insert(documents).values({
      id: documentId,
      filename: `BatchC-Document-${suffix}.txt`,
      mediaType: "text/plain",
      sizeBytes: 32,
      sha256: `batchc-${suffix}`,
      extractedText: "Batch C isolated fixture.",
      pageCount: 1,
    });

    const interpretLanguageUnderstanding = makeStubInterpreter({
      text: `Delete document ${documentId}`,
      intent: "DELETE_DOCUMENT",
      parameters: { documentId },
      suggestedCapability: "document_delete",
      suggestedPlaybook: "document-intelligence",
    });

    const request = await handleConversationMessage(
      {
        chatId,
        text: `Delete document ${documentId}`,
      },
      { interpretLanguageUnderstanding } as never
    );
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
    assert.ok(token);

    const confirmed = await handleConversationMessage(
      {
        chatId,
        text: `CONFIRM ${token}`,
      },
      { interpretLanguageUnderstanding } as never
    );
    assert.match(confirmed.text, /deleted/i);

    const rows = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.id, documentId))
      .limit(1);
    assert.equal(rows.length, 0);
  });

  await test("synthetic reminder cancellation executes once through orchestrator", async () => {
    const reminderId = randomUUID();
    const title = `BatchC-Reminder-${suffix}`;
    await db.insert(reminders).values({
      id: reminderId,
      chatId,
      title,
      dueAt: new Date(Date.now() + 3_600_000),
      timeZone: "Africa/Lagos",
      recurrence: "none",
      status: "pending",
      urgency: "normal",
      notifyVia: "telegram",
      nextNotifyAt: new Date(Date.now() + 3_600_000),
    });

    const interpretLanguageUnderstanding = makeStubInterpreter({
      text: `Cancel reminder ${reminderId}`,
      intent: "CANCEL_REMINDER",
      parameters: { reminderId },
      suggestedCapability: "cancelReminder",
      suggestedPlaybook: "reminder-management",
    });

    const request = await handleConversationMessage(
      {
        chatId,
        text: `Cancel reminder ${reminderId}`,
      },
      { interpretLanguageUnderstanding } as never
    );
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
    assert.ok(token);

    await handleConversationMessage(
      {
        chatId,
        text: `CONFIRM ${token}`,
      },
      { interpretLanguageUnderstanding } as never
    );
    const rows = await db
      .select({ status: reminders.status })
      .from(reminders)
      .where(eq(reminders.id, reminderId))
      .limit(1);
    assert.equal(rows[0]?.status, "cancelled");
  });

  await test("synthetic topic-watch removal executes once through orchestrator", async () => {
    const watchId = randomUUID();
    const name = `BatchC-Watch-${suffix}`;
    await db.insert(topicWatchers).values({
      id: watchId,
      name,
      keywords: ["batchc", suffix],
    });

    const interpretLanguageUnderstanding = makeStubInterpreter({
      text: `Remove topic watch ${name}`,
      intent: "REMOVE_TOPIC_WATCH",
      parameters: { watchName: name },
      suggestedCapability: "deleteTopicWatcher",
      suggestedPlaybook: "topic-monitoring",
    });

    const request = await handleConversationMessage(
      {
        chatId,
        text: `Remove topic watch ${name}`,
      },
      { interpretLanguageUnderstanding } as never
    );
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
    assert.ok(token);

    await handleConversationMessage(
      {
        chatId,
        text: `CONFIRM ${token}`,
      },
      { interpretLanguageUnderstanding } as never
    );
    const rows = await db
      .select({ id: topicWatchers.id })
      .from(topicWatchers)
      .where(eq(topicWatchers.id, watchId))
      .limit(1);
    assert.equal(rows.length, 0);
  });

  console.log(`\n${passed} PostgreSQL confirmation lifecycle checks passed`);
} finally {
  await cleanup();
  const { pool } = await import("../src/db/client.js");
  await pool.end().catch(() => {});
}
