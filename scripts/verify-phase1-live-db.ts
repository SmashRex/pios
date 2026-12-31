import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { isDatabaseConfigured } from "../src/config.js";
import {
  buildReminderSnapshot,
  consumeDestructiveConfirmation,
  consumeDestructiveConfirmationByToken,
  createDestructiveConfirmation,
  doesReminderSnapshotMatch,
  peekDestructiveConfirmationByToken,
} from "../src/safety/destructive-confirmations.js";
import {
  cancelReminder,
  createReminder,
  listReminders,
} from "../src/reminders/reminder-store.js";
import { handleConversationMessage } from "../src/intelligence/interaction/conversation-service.js";
import { defaultContextStore } from "../src/intelligence/interaction/context-resolver.js";

if (!isDatabaseConfigured || !process.env.DATABASE_URL) {
  console.error("FAILED: DATABASE_URL is required for controlled live PostgreSQL Phase 1 verification.");
  process.exit(1);
}

const SYNTHETIC_CHAT_ID = 999000111222;
const WRONG_CHAT_ID = 999000111223;
const RUN_MARKER = `PIOS-P1-LIVE-${randomUUID().slice(0, 8)}`;

const createdReminderIds: string[] = [];

async function run() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const baseTime = new Date(Date.now() + 24 * 60 * 60_000);
  let passed = 0;

  async function check(name: string, fn: () => Promise<void>) {
    await fn();
    console.log(`PASS ${name}`);
    passed += 1;
  }

  try {
    // 1. Create two isolated synthetic reminders (#1 to keep, #2 to cancel)
    const r1 = await createReminder({
      chatId: SYNTHETIC_CHAT_ID,
      title: `${RUN_MARKER} keep-me-one`,
      dueAt: new Date(baseTime.getTime() + 60_000),
      timeZone: "Africa/Lagos",
      notes: `${RUN_MARKER} reminder 1`,
    });
    createdReminderIds.push(r1.id);

    const r2 = await createReminder({
      chatId: SYNTHETIC_CHAT_ID,
      title: `${RUN_MARKER} cancel-me-two`,
      dueAt: new Date(baseTime.getTime() + 120_000),
      timeZone: "Africa/Lagos",
      notes: `${RUN_MARKER} reminder 2`,
    });
    createdReminderIds.push(r2.id);

    await check("Live DB: create two synthetic reminders isolated to synthetic chatId", async () => {
      const rows = await listReminders(SYNTHETIC_CHAT_ID, { statuses: ["pending"], limit: 50 });
      const mine = rows.filter((r) => r.title.startsWith(RUN_MARKER));
      assert.equal(mine.length, 2);
    });

    await check("Live DB: negation & ambiguity execute zero database mutations", async () => {
      for (const msg of [
        "I changed my mind. Don't cancel that reminder.",
        "What does cancelling a reminder do?",
        "Don't touch the first reminder, but remove the second.",
      ]) {
        const res = await handleConversationMessage(
          { chatId: SYNTHETIC_CHAT_ID, messageId: 1001, text: msg },
          {
            contextStore: defaultContextStore,
            interpretLanguageUnderstanding: async () => null,
            askAi: async () => ({ text: "No action.", modelId: "mock", latencyMs: 1 }),
          }
        );
        assert.equal(res.intent.intent, "GENERAL_CONVERSATION");
      }
      const rows = await listReminders(SYNTHETIC_CHAT_ID, { statuses: ["pending"], limit: 50 });
      assert.equal(rows.filter((r) => r.title.startsWith(RUN_MARKER)).length, 2);
    });

    await check("Live DB: wrong-chat isolation blocks confirmation peek & consume", async () => {
      const snap = buildReminderSnapshot(r2);
      assert.ok(snap);
      const conf = await createDestructiveConfirmation({
        chatId: SYNTHETIC_CHAT_ID,
        action: "cancel_reminder",
        targetId: r2.id,
        targetLabel: r2.title,
        targetSnapshot: snap,
      });
      const wrongPeek = await peekDestructiveConfirmationByToken({
        chatId: WRONG_CHAT_ID,
        token: conf.token,
      });
      assert.equal(wrongPeek.status, "missing");
      const wrongConsume = await consumeDestructiveConfirmationByToken({
        chatId: WRONG_CHAT_ID,
        token: conf.token,
      });
      assert.equal(wrongConsume.status, "missing");
    });

    await check("Live DB: expired confirmation is rejected and leaves reminder pending", async () => {
      const snap = buildReminderSnapshot(r2);
      assert.ok(snap);
      const past = new Date(Date.now() - 10_000);
      const conf = await createDestructiveConfirmation({
        chatId: SYNTHETIC_CHAT_ID,
        action: "cancel_reminder",
        targetId: r2.id,
        targetLabel: r2.title,
        targetSnapshot: snap,
        now: past,
        ttlMs: 1_000,
      });
      const res = await consumeDestructiveConfirmationByToken({
        chatId: SYNTHETIC_CHAT_ID,
        token: conf.token,
      });
      assert.ok(res.status === "expired" || res.status === "missing");
      const checkRow = await client.query<{ status: string }>(
        `SELECT status FROM reminders WHERE id = $1`,
        [r2.id]
      );
      assert.equal(checkRow.rows[0]?.status, "pending");
    });

    await check("Live DB: snapshot mismatch after mutation rejects cancellation", async () => {
      const snap = buildReminderSnapshot(r2);
      assert.ok(snap);
      const conf = await createDestructiveConfirmation({
        chatId: SYNTHETIC_CHAT_ID,
        action: "cancel_reminder",
        targetId: r2.id,
        targetLabel: r2.title,
        targetSnapshot: snap,
      });
      // Mutate reminder title directly on synthetic row
      await client.query(`UPDATE reminders SET title = $1 WHERE id = $2`, [
        `${r2.title}-mutated`,
        r2.id,
      ]);
      const curRow = await client.query<{ id: string; title: string; status: string; due_at: Date }>(
        `SELECT id, title, status, due_at FROM reminders WHERE id = $1`,
        [r2.id]
      );
      const current = curRow.rows[0]!;
      const matches = doesReminderSnapshotMatch(
        { id: current.id, title: current.title, status: current.status, dueAt: new Date(current.due_at) },
        conf.targetSnapshot
      );
      assert.equal(matches, false);
      // Restore title for subsequent check
      await client.query(`UPDATE reminders SET title = $1 WHERE id = $2`, [r2.title, r2.id]);
    });

    await check("Live DB: concurrent two-client confirmation race allows exactly 1 winner", async () => {
      const snap = buildReminderSnapshot(r2);
      assert.ok(snap);
      const conf = await createDestructiveConfirmation({
        chatId: SYNTHETIC_CHAT_ID,
        action: "cancel_reminder",
        targetId: r2.id,
        targetLabel: r2.title,
        targetSnapshot: snap,
      });
      const [a, b] = await Promise.all([
        consumeDestructiveConfirmation({
          chatId: SYNTHETIC_CHAT_ID,
          token: conf.token,
          action: "cancel_reminder",
          targetId: r2.id,
        }),
        consumeDestructiveConfirmation({
          chatId: SYNTHETIC_CHAT_ID,
          token: conf.token,
          action: "cancel_reminder",
          targetId: r2.id,
        }),
      ]);
      const winners = [a, b].filter((x) => x.status === "confirmed").length;
      const losers = [a, b].filter((x) => x.status === "missing").length;
      assert.equal(winners, 1, `expected exactly 1 race winner, got ${a.status}/${b.status}`);
      assert.equal(losers, 1, `expected exactly 1 race loser, got ${a.status}/${b.status}`);

      // Single-use: third attempt also returns missing
      const third = await consumeDestructiveConfirmation({
        chatId: SYNTHETIC_CHAT_ID,
        token: conf.token,
        action: "cancel_reminder",
        targetId: r2.id,
      });
      assert.equal(third.status, "missing");
    });

    await check("Live DB: cancelling target #2 preserves excluded reminder #1 pending", async () => {
      const cancelled = await cancelReminder(SYNTHETIC_CHAT_ID, r2.id);
      assert.ok(cancelled);
      const after = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM reminders WHERE id = ANY($1::uuid[])`,
        [createdReminderIds]
      );
      const statusMap = new Map(after.rows.map((row) => [row.id, row.status]));
      assert.equal(statusMap.get(r1.id), "pending", "kept reminder #1 MUST remain pending");
      assert.equal(statusMap.get(r2.id), "cancelled", "target reminder #2 MUST be cancelled");
    });

    console.log(`\n${passed} live PostgreSQL Phase 1 safety checks passed`);
  } finally {
    // Cleanup ONLY exact synthetic records created by this test run
    if (createdReminderIds.length > 0) {
      await client.query(`DELETE FROM reminders WHERE id = ANY($1::uuid[]) AND chat_id = $2`, [
        createdReminderIds,
        SYNTHETIC_CHAT_ID,
      ]);
    }
    await client.query(`DELETE FROM destructive_confirmations WHERE chat_id IN ($1, $2)`, [
      SYNTHETIC_CHAT_ID,
      WRONG_CHAT_ID,
    ]);
    await client.query(`DELETE FROM conversation_context WHERE chat_id = $1`, [SYNTHETIC_CHAT_ID]);
    await client.query(`DELETE FROM conversation_contexts WHERE chat_id = $1`, [SYNTHETIC_CHAT_ID]);

    const leftoverRem = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM reminders WHERE chat_id = $1`,
      [SYNTHETIC_CHAT_ID]
    );
    const leftoverConf = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM destructive_confirmations WHERE chat_id IN ($1, $2)`,
      [SYNTHETIC_CHAT_ID, WRONG_CHAT_ID]
    );
    console.log(
      `Cleanup verified: leftover reminders=${leftoverRem.rows[0]?.count}, leftover confirmations=${leftoverConf.rows[0]?.count}`
    );
    await client.end();
  }
}

run().catch((err) => {
  console.error("Live DB verification failed:", err);
  process.exit(1);
});
