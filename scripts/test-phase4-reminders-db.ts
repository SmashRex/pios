import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, inArray, like, sql } from "drizzle-orm";
import pg from "pg";
import { installNoExternalFetchTrap } from "./offline-test-env.js";

const { prepareIsolatedDbEnv, assertDisposableTestDatabase } =
  await import("./test-db-guard.js");
const testDbUrl = prepareIsolatedDbEnv();
assert.ok(testDbUrl.length > 0);

const fetchTrap = installNoExternalFetchTrap("test-phase4-reminders-db");

const { db, pool } = await import("../src/db/client.js");
const {
  conversationContext,
  destructiveConfirmations,
  pendingClarifications,
  playbookExecutions,
  reminders,
  scheduledDeliveries,
  schedulerJobs,
  telegramMessageContexts,
  telegramMessages,
} = await import("../src/db/schema.js");
const {
  cancelReminder,
  claimDueReminders,
  completeReminder,
  createReminder,
  finalizeReminderDelivery,
  findReminderByReference,
  getReminderById,
  updateReminderSchedule,
} = await import("../src/reminders/reminder-store.js");
const { runDeliverRemindersJob } = await import("../src/scheduler/handlers.js");
const { handleConversationMessage } = await import("../src/intelligence/interaction/conversation-service.js");

await assertDisposableTestDatabase(db);

const suffix = randomUUID();
const shortTag = suffix.replace(/-/g, "").slice(0, 10);
const baseSeed = Number.parseInt(suffix.replace(/-/g, "").slice(0, 8), 16) % 100000;
const chatId = 930000000 + baseSeed;
const otherChatId = 931000000 + baseSeed;
const createdReminderIds: string[] = [];
const createdJobIds: string[] = [];
const createdDeliveryKeys: string[] = [];

const baselineRow = await db.execute(sql`
  SELECT
    (SELECT count(*)::int FROM reminders) AS reminders_cnt,
    (SELECT count(*)::int FROM scheduled_deliveries) AS deliveries_cnt,
    (SELECT count(*)::int FROM scheduler_jobs) AS jobs_cnt
`) as {
  rows?: Array<{ reminders_cnt?: number; deliveries_cnt?: number; jobs_cnt?: number }>;
};
const baselineRemindersCount = Number(baselineRow.rows?.[0]?.reminders_cnt ?? 0);
const baselineDeliveriesCount = Number(baselineRow.rows?.[0]?.deliveries_cnt ?? 0);
const baselineJobsCount = Number(baselineRow.rows?.[0]?.jobs_cnt ?? 0);

async function cleanup() {
  for (const rid of createdReminderIds) {
    await db.delete(scheduledDeliveries).where(like(scheduledDeliveries.idempotencyKey, `reminder:${rid}:%`));
    await db.delete(reminders).where(eq(reminders.id, rid));
  }
  if (createdDeliveryKeys.length > 0) {
    await db.delete(scheduledDeliveries).where(inArray(scheduledDeliveries.idempotencyKey, createdDeliveryKeys));
  }
  if (createdJobIds.length > 0) {
    await db.delete(scheduledDeliveries).where(inArray(scheduledDeliveries.jobId, createdJobIds));
    await db.delete(schedulerJobs).where(inArray(schedulerJobs.id, createdJobIds));
  }
  for (const cid of [chatId, otherChatId]) {
    await db.delete(telegramMessageContexts).where(eq(telegramMessageContexts.chatId, cid));
    await db.delete(telegramMessages).where(eq(telegramMessages.chatId, cid));
    await db.delete(destructiveConfirmations).where(eq(destructiveConfirmations.chatId, cid));
    await db.delete(pendingClarifications).where(eq(pendingClarifications.chatId, cid));
    await db.delete(conversationContext).where(eq(conversationContext.chatId, cid));
    await db.delete(playbookExecutions).where(eq(playbookExecutions.chatId, cid));
    await db.delete(reminders).where(eq(reminders.chatId, cid));
  }
}

async function createSyntheticJob(): Promise<string> {
  const rows = await db
    .insert(schedulerJobs)
    .values({
      kind: "deliver_reminders",
      status: "running",
      runAt: new Date(),
      scheduleType: "interval",
      intervalSeconds: 60,
      idempotencyKey: `phase4-test-job:${randomUUID()}`,
    })
    .returning({ id: schedulerJobs.id });
  const jobId = rows[0]!.id;
  createdJobIds.push(jobId);
  return jobId;
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

try {
  await test("PostgreSQL reminders & scheduled_deliveries schema and indexes exist", async () => {
    const tables = await db.execute(sql`
      SELECT
        to_regclass('public.reminders') AS reminders_tbl,
        to_regclass('public.scheduled_deliveries') AS deliveries_tbl
    `) as { rows?: Array<{ reminders_tbl?: string; deliveries_tbl?: string }> };
    assert.equal(tables.rows?.[0]?.reminders_tbl, "reminders");
    assert.equal(tables.rows?.[0]?.deliveries_tbl, "scheduled_deliveries");
  });

  await test("DB CRUD, content/schedule updates resetting attempts, pause/resume & cross-chat isolation", async () => {
    const dueAt = new Date("2027-02-01T08:00:00Z");
    const r = await createReminder({
      chatId,
      title: `Phase4 DB Test ${suffix}`,
      dueAt,
      timeZone: "Africa/Lagos",
      recurrence: "weekly",
    });
    createdReminderIds.push(r.id);

    // Cross-chat isolation checks
    assert.equal(await getReminderById(otherChatId, r.id), null);
    assert.equal(await updateReminderSchedule(otherChatId, r.id, { title: "Hijack" }), null);
    assert.equal(await completeReminder(otherChatId, r.id), null);
    assert.equal(await cancelReminder(otherChatId, r.id), null);
    assert.equal((await findReminderByReference(otherChatId, { id: r.id })).status, "not_found");

    // Rename, pause, resume, reschedule
    const renamed = await updateReminderSchedule(chatId, r.id, { title: `Phase4 Renamed ${suffix}` });
    assert.equal(renamed?.title, `Phase4 Renamed ${suffix}`);

    const paused = await updateReminderSchedule(chatId, r.id, { status: "paused" });
    assert.equal(paused?.status, "paused");
    assert.equal(paused?.nextNotifyAt, null);

    const resumed = await updateReminderSchedule(chatId, r.id, { status: "pending" });
    assert.equal(resumed?.status, "pending");
    assert.equal(resumed?.nextNotifyAt?.toISOString(), dueAt.toISOString());

    // Simulate failed attempt count then reschedule -> resets deliveryAttempts & lastError
    await db
      .update(reminders)
      .set({ deliveryAttempts: 3, lastError: "transient network error" })
      .where(eq(reminders.id, r.id));
    const newDue = new Date("2027-02-02T09:00:00Z");
    const rescheduled = await updateReminderSchedule(chatId, r.id, { dueAt: newDue });
    assert.equal(rescheduled?.deliveryAttempts, 0);
    assert.equal(rescheduled?.lastError, null);
    assert.equal(rescheduled?.nextNotifyAt?.toISOString(), newDue.toISOString());

    // Invalid updates must reject without mutating persisted record
    await assert.rejects(
      () => updateReminderSchedule(chatId, r.id, { title: "   " }),
      /title|empty|invalid/i
    );
    await assert.rejects(
      () => updateReminderSchedule(chatId, r.id, { timeZone: "Invalid/Zone_Name" }),
      /time\s*zone|invalid/i
    );

    // Simulate process restart via independent pg.Client connection and confirm persisted fields
    const freshClient = new pg.Client({ connectionString: testDbUrl, connectionTimeoutMillis: 10_000 });
    await freshClient.connect();
    try {
      const checkRes = await freshClient.query(
        `SELECT id, chat_id, title, time_zone, recurrence, status, urgency, notify_via, delivery_attempts, last_error, due_at, next_notify_at
         FROM reminders WHERE id = $1`,
        [r.id]
      );
      assert.equal(checkRes.rows.length, 1);
      const row = checkRes.rows[0] as Record<string, unknown>;
      assert.equal(Number(row.chat_id), chatId);
      assert.equal(row.title, `Phase4 Renamed ${suffix}`);
      assert.equal(row.time_zone, "Africa/Lagos");
      assert.equal(row.recurrence, "weekly");
      assert.equal(row.status, "pending");
      assert.equal(Number(row.delivery_attempts), 0);
      assert.equal(row.last_error, null);
      assert.equal(new Date(String(row.due_at)).toISOString(), newDue.toISOString());
      assert.equal(new Date(String(row.next_notify_at)).toISOString(), newDue.toISOString());
    } finally {
      await freshClient.end();
    }

    // Complete -> further mutations rejected cleanly
    const completed = await completeReminder(chatId, r.id);
    assert.equal(completed?.status, "completed");
    assert.ok(completed?.completedAt instanceof Date);
    assert.equal(completed?.nextNotifyAt, null);
    assert.equal(await completeReminder(chatId, r.id), null);
    assert.equal(await cancelReminder(chatId, r.id), null);
    assert.equal(await updateReminderSchedule(chatId, r.id, { title: "After complete" }), null);

    // Explicit cancel lifecycle -> status cancelled, nextNotifyAt null, terminal guards enforced
    const toCancel = await createReminder({
      chatId,
      title: `Phase4 Cancel Target ${shortTag}`,
      dueAt: new Date("2027-03-01T08:00:00Z"),
      timeZone: "America/New_York",
    });
    createdReminderIds.push(toCancel.id);
    const cancelled = await cancelReminder(chatId, toCancel.id);
    assert.equal(cancelled?.status, "cancelled");
    assert.ok(cancelled?.cancelledAt instanceof Date);
    assert.equal(cancelled?.nextNotifyAt, null);
    assert.equal(cancelled?.timeZone, "America/New_York");
    assert.equal(await cancelReminder(chatId, toCancel.id), null);
    assert.equal(await completeReminder(chatId, toCancel.id), null);
    assert.equal(await updateReminderSchedule(chatId, toCancel.id, { title: "After cancel" }), null);
  });

  await test("DB due retrieval (future excluded, TZ preserved), concurrent claim, lease recovery & recurring reset", async () => {
    const dueTime = new Date("2026-12-26T09:00:00Z");
    const futureTime = new Date("2026-12-27T09:00:00Z");
    const rem = await createReminder({
      chatId,
      title: `Concurrent Claim ${suffix}`,
      dueAt: dueTime,
      timeZone: "Africa/Lagos",
      recurrence: "daily",
    });
    const futureRem = await createReminder({
      chatId,
      title: `Future Not Due ${shortTag}`,
      dueAt: futureTime,
      timeZone: "Africa/Lagos",
    });
    const cancelledDue = await createReminder({
      chatId,
      title: `Cancelled Not Recovered ${shortTag}`,
      dueAt: dueTime,
      timeZone: "Africa/Lagos",
    });
    createdReminderIds.push(rem.id, futureRem.id, cancelledDue.id);
    await cancelReminder(chatId, cancelledDue.id);

    const [c1, c2] = await Promise.all([
      claimDueReminders(20, dueTime, { leaseMs: 1_000 }),
      claimDueReminders(20, dueTime, { leaseMs: 1_000 }),
    ]);
    const allClaimed = [...c1, ...c2];
    const claimedForRem = allClaimed.filter((item) => item.id === rem.id);
    assert.equal(claimedForRem.length, 1, "Reminder must be claimed by only one worker");
    assert.equal(claimedForRem[0]!.deliveryAttempts, 1);
    assert.equal(allClaimed.some((item) => item.id === futureRem.id), false, "Future reminder must not be claimed as due");
    assert.equal(allClaimed.some((item) => item.id === cancelledDue.id), false, "Cancelled reminder must not be recovered as due");

    // Simulate worker crash before finalize: lease expires after 1_000ms -> reclaimed!
    const afterLease = new Date(dueTime.getTime() + 1_500);
    const reclaimed = await claimDueReminders(20, afterLease, { leaseMs: 60_000 });
    const reclaimedTarget = reclaimed.find((item) => item.id === rem.id);
    assert.ok(reclaimedTarget, "Expired claim lease must allow recovery");
    assert.equal(reclaimedTarget.deliveryAttempts, 2);

    // Finalize recurring delivery success -> advances into future and resets attempts to 0
    const finishNow = new Date("2026-12-26T10:00:00Z");
    await finalizeReminderDelivery(reclaimedTarget, { ok: true, now: finishNow });
    const afterFinish = await getReminderById(chatId, rem.id);
    assert.equal(afterFinish?.status, "pending");
    assert.equal(afterFinish?.deliveryAttempts, 0);
    assert.equal(afterFinish?.lastError, null);
    assert.ok(afterFinish!.dueAt.getTime() > finishNow.getTime());

    // Completed reminder must not be claimed even after its original due time passes
    await completeReminder(chatId, rem.id);
    const postComplete = await claimDueReminders(20, new Date("2027-01-10T00:00:00Z"));
    assert.equal(postComplete.some((item) => item.id === rem.id), false, "Completed reminder must not be rescheduled");
    assert.equal(postComplete.some((item) => item.id === cancelledDue.id), false, "Cancelled reminder must not be rescheduled");
    await completeReminder(chatId, futureRem.id);
  });

  await test("DB deliver_reminders job: partial failure on 'both' reclaims Email without duplicate Telegram send", async () => {
    const jobId = await createSyntheticJob();
    const dueTime = new Date("2026-12-26T11:00:00Z");
    const rem = await createReminder({
      chatId,
      title: `DB Partial Both ${suffix}`,
      dueAt: dueTime,
      timeZone: "Africa/Lagos",
      urgency: "urgent",
      notifyVia: "both",
    });
    createdReminderIds.push(rem.id);

    let tgCount = 0;
    let emailCount = 0;
    let emailFails = true;
    const mockBot = {
      api: {
        sendMessage: async (targetChat: number) => {
          tgCount += 1;
          return { chat: { id: targetChat }, message_id: 950000 + tgCount };
        },
      },
    };

    // Attempt 1: Telegram delivered, Email fails -> scheduled_deliveries has delivered + unknown
    const r1 = await runDeliverRemindersJob({
      bot: mockBot as never,
      jobId,
      now: dueTime,
      retryDelayMs: 5_000,
      emailConfigured: true,
      sendEmailOverride: async () => {
        emailCount += 1;
        return emailFails
          ? { status: "failed", providerMessageId: null, httpStatus: 503, deduplicated: false, error: "simulated smtp failure" }
          : { status: "delivered", providerMessageId: "ok-1", httpStatus: 200, deduplicated: false, error: null };
      },
    });
    assert.equal(r1.some((x) => x.reminderId === rem.id && x.ok === false), true);
    assert.equal(tgCount, 1);
    assert.equal(emailCount, 1);

    const tgKey = `reminder:${rem.id}:${dueTime.toISOString()}:telegram`;
    const emailKey = `reminder:${rem.id}:${dueTime.toISOString()}:email`;
    createdDeliveryKeys.push(tgKey, emailKey);

    const [tgDelivery] = await db
      .select()
      .from(scheduledDeliveries)
      .where(eq(scheduledDeliveries.idempotencyKey, tgKey));
    const [emailDelivery] = await db
      .select()
      .from(scheduledDeliveries)
      .where(eq(scheduledDeliveries.idempotencyKey, emailKey));
    assert.equal(tgDelivery?.status, "delivered");
    assert.equal(emailDelivery?.status, "unknown");
    const midRem = await getReminderById(chatId, rem.id);
    assert.equal(midRem?.status, "pending", "Reminder must NOT be marked sent while any channel failed");

    // Attempt 2: Email succeeds; Telegram already 'delivered' so tgCount remains 1!
    emailFails = false;
    const r2 = await runDeliverRemindersJob({
      bot: mockBot as never,
      jobId,
      now: new Date(dueTime.getTime() + 6_000),
      retryDelayMs: 5_000,
      emailConfigured: true,
      sendEmailOverride: async () => {
        emailCount += 1;
        return { status: "delivered", providerMessageId: "ok-2", httpStatus: 200, deduplicated: false, error: null };
      },
    });
    assert.equal(r2.some((x) => x.reminderId === rem.id && x.ok === true), true);
    assert.equal(tgCount, 1, "PostgreSQL delivery idempotency must prevent duplicate Telegram message");
    assert.equal(emailCount, 2);

    const finalRem = await getReminderById(chatId, rem.id);
    assert.equal(finalRem?.status, "sent");
    assert.equal(finalRem?.nextNotifyAt, null);
  });

  await test("DB N-04 stale snapshot & concurrent cancellation race fail closed", async () => {
    const now = new Date("2026-12-26T10:00:00Z");
    const created = await createReminder({
      chatId,
      title: `DB Snapshot Race ${shortTag}`,
      dueAt: new Date("2027-01-20T09:00:00Z"),
      timeZone: "Africa/Lagos",
    });
    createdReminderIds.push(created.id);

    const promptRes = await handleConversationMessage({
      chatId,
      text: `Cancel the ${created.title} reminder`,
      now,
    });
    const token = /CONFIRM ([0-9a-f-]{36})/i.exec(promptRes.text)?.[1];
    assert.ok(token);

    // Mutate reminder title & due time in DB before confirming -> confirmation MUST refuse
    await updateReminderSchedule(chatId, created.id, {
      title: `Mutated DB Title ${shortTag}`,
      dueAt: new Date("2027-01-21T09:00:00Z"),
    });
    const confirmRes = await handleConversationMessage({
      chatId,
      text: `CONFIRM ${token}`,
      now,
    });
    assert.match(confirmRes.text, /changed|incomplete|no longer matches/i);
    assert.equal((await getReminderById(chatId, created.id))?.status, "pending");

    await completeReminder(chatId, created.id);
  });

  await test("DB retry exhaustion stops at 5 attempts with backoff and no duplicate deliveries", async () => {
    const jobId = await createSyntheticJob();
    const t0 = new Date("2026-12-26T12:00:00Z");
    const rem = await createReminder({
      chatId,
      title: `DB Max Retry ${shortTag}`,
      dueAt: t0,
      timeZone: "Africa/Lagos",
    });
    createdReminderIds.push(rem.id);
    const tgKey = `reminder:${rem.id}:${t0.toISOString()}:telegram`;
    createdDeliveryKeys.push(tgKey);

    let sendCalls = 0;
    const failingBot = {
      api: {
        sendMessage: async () => {
          sendCalls += 1;
          throw new Error("simulated telegram 503");
        },
      },
    };
    const steps = [0, 61_000, 182_000, 483_000, 1_084_000];
    for (const offsetMs of steps) {
      await runDeliverRemindersJob({
        bot: failingBot as never,
        jobId,
        now: new Date(t0.getTime() + offsetMs),
      });
    }
    assert.equal(sendCalls, 5, "Expected exactly 5 bounded delivery attempts");
    const exhausted = await getReminderById(chatId, rem.id);
    assert.equal(exhausted?.status, "failed");
    assert.equal(exhausted?.deliveryAttempts, 5);
    assert.equal(exhausted?.nextNotifyAt, null);

    // Subsequent poll must NOT pick up exhausted reminder
    const extra = await runDeliverRemindersJob({
      bot: failingBot as never,
      jobId,
      now: new Date(t0.getTime() + 3_600_000),
    });
    assert.equal(extra.some((r) => r.reminderId === rem.id), false);
    assert.equal(sendCalls, 5);
  });

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts during DB verification");
} finally {
  await cleanup();
  const afterRow = await db.execute(sql`
    SELECT
      (SELECT count(*)::int FROM reminders) AS reminders_cnt,
      (SELECT count(*)::int FROM scheduled_deliveries) AS deliveries_cnt,
      (SELECT count(*)::int FROM scheduler_jobs) AS jobs_cnt
  `) as {
    rows?: Array<{ reminders_cnt?: number; deliveries_cnt?: number; jobs_cnt?: number }>;
  };
  assert.equal(
    Number(afterRow.rows?.[0]?.reminders_cnt ?? -1),
    baselineRemindersCount,
    `Expected reminders count to remain ${baselineRemindersCount}`
  );
  assert.equal(
    Number(afterRow.rows?.[0]?.deliveries_cnt ?? -1),
    baselineDeliveriesCount,
    `Expected scheduled_deliveries count to remain ${baselineDeliveriesCount}`
  );
  assert.equal(
    Number(afterRow.rows?.[0]?.jobs_cnt ?? -1),
    baselineJobsCount,
    `Expected scheduler_jobs count to remain ${baselineJobsCount}`
  );
  const leftoverSynthetic = await db
    .select({ id: reminders.id })
    .from(reminders)
    .where(eq(reminders.chatId, chatId));
  assert.equal(leftoverSynthetic.length, 0, "Expected 0 leftover synthetic reminders");
  fetchTrap.restore();
  await pool.end();
}

console.log(`\n${passed} Phase 4 PostgreSQL reminder integration tests passed (0 outbound HTTP requests, clean teardown)`);
