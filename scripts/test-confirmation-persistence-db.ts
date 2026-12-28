import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import pg from "pg";

process.loadEnvFile();

process.env.PIOS_ALLOW_DB_TESTS = "true";
process.env.PIOS_TEST_DATABASE_URL = process.env.DATABASE_URL ?? "";
process.env.PIOS_CONFIRM_TEST_DB_NAME = "neondb";
process.env.PIOS_ALLOW_SAME_URL_TEST_DB = "true";
process.env.PIOS_DISABLE_DB_PERSISTENCE = "";
process.env.GEMINI_API_KEY1 = "";

const { prepareIsolatedDbEnv, assertDisposableTestDatabase } =
  await import("./test-db-guard.js");
const testDbUrl = prepareIsolatedDbEnv();
assert.ok(testDbUrl.length > 0);

const { db } = await import("../src/db/client.js");
const {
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
      token: confirmation.token,
    });
    assert.equal(peek.status, "confirmed");

    const claims = await Promise.all([
      consumeDestructiveConfirmation({
        chatId,
        token: confirmation.token,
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

    const clientA = new pg.Client({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    const clientB = new pg.Client({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    await Promise.all([clientA.connect(), clientB.connect()]);

    const claimSql =
      "UPDATE destructive_confirmations SET consumed_at=$1 WHERE chat_id=$2 AND token_hash=$3 AND consumed_at IS NULL AND expires_at>$4 RETURNING id";
    const [resultA, resultB] = await Promise.all([
      clientA.query(claimSql, [now, chatId, tokenHash, now]),
      clientB.query(claimSql, [now, chatId, tokenHash, now]),
    ]);
    await Promise.all([clientA.end(), clientB.end()]);

    const successes =
      (resultA.rowCount ?? 0) +
      (resultB.rowCount ?? 0);
    assert.equal(successes, 1);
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

    const request = await handleConversationMessage({
      chatId,
      text: `Delete document ${documentId}`,
    });
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
    assert.ok(token);

    const confirmed = await handleConversationMessage({
      chatId,
      text: `CONFIRM ${token}`,
    });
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

    const request = await handleConversationMessage({
      chatId,
      text: `Cancel reminder ${reminderId}`,
    });
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
    assert.ok(token);

    await handleConversationMessage({
      chatId,
      text: `CONFIRM ${token}`,
    });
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

    const request = await handleConversationMessage({
      chatId,
      text: `Remove topic watch ${name}`,
    });
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(request.text)?.[1];
    assert.ok(token);

    await handleConversationMessage({
      chatId,
      text: `CONFIRM ${token}`,
    });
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
