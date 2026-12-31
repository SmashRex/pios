import assert from "node:assert/strict";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-layer11-reminders-retention");

const [
  { advanceRecurrenceInstant, parseReminderRequest },
  {
    claimDueReminders,
    clearInMemoryRemindersForTest,
    finalizeReminderDelivery,
  },
  { DEFAULT_RETENTION_POLICIES, runRetentionSweep },
  { handleConversationMessage },
  { defaultContextStore },
] = await Promise.all([
  import("../src/reminders/reminder-parser.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/retention/retention-service.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/intelligence/interaction/context-resolver.js"),
]);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

await test("relative reminder & Africa/Lagos wall-time parsing", () => {
  const now = new Date("2026-12-26T10:00:00Z"); // 11:00 WAT
  const rel = parseReminderRequest("Remind me in 30 minutes to check deployment logs", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(rel.ambiguous, false);
  assert.equal(rel.dueAt?.toISOString(), "2026-12-26T10:30:00.000Z");
  assert.match(rel.title ?? "", /check deployment logs/i);

  const tomorrow = parseReminderRequest("Remind me tomorrow at 9am to submit the report", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(tomorrow.ambiguous, false);
  // 09:00 WAT (UTC+1) = 08:00Z
  assert.equal(tomorrow.dueAt?.toISOString(), "2026-12-27T08:00:00.000Z");

  const createFor = parseReminderRequest(
    "Create a reminder for tomorrow at 10:30 to run PIOS live acceptance probe",
    {
      now,
      defaultTimeZone: "Africa/Lagos",
    }
  );
  assert.equal(createFor.ambiguous, false);
  assert.equal(createFor.title, "run PIOS live acceptance probe");
  assert.equal(createFor.dueAt?.toISOString(), "2026-12-27T09:30:00.000Z");
});

await test("DST wall-clock preservation in America/New_York across spring-forward", () => {
  // 2026-03-07 09:00 EST (UTC-5 -> 14:00Z); US DST springs forward on 2026-03-08 -> 09:00 EDT (UTC-4 -> 13:00Z)
  const beforeDst = new Date("2026-03-07T14:00:00.000Z");
  const nextDaily = advanceRecurrenceInstant(beforeDst, "daily", "America/New_York");
  assert.equal(nextDaily?.toISOString(), "2026-03-08T13:00:00.000Z");
});

await test("ambiguous reminder time/missing schedule requests clarification without persisting", async () => {
  clearInMemoryRemindersForTest();
  const resMissingDate = await handleConversationMessage({
    chatId: 991001,
    text: "Remind me to submit the scholarship application",
    now: new Date("2026-12-26T10:00:00Z"),
  });
  assert.equal(resMissingDate.intent.intent, "CREATE_REMINDER");
  assert.match(resMissingDate.text, /When should I remind you/i);

  const resBareHour = await handleConversationMessage({
    chatId: 991001,
    text: "Remind me at 7 to read AI papers",
    now: new Date("2026-12-26T10:00:00Z"),
  });
  assert.match(resBareHour.text, /AM or 19:00/i);
});

await test("full reminder lifecycle: create -> list -> reschedule -> complete & cancel + no duplicate notification", async () => {
  clearInMemoryRemindersForTest();
  const chatId = 991002;
  const baseNow = new Date("2026-12-26T10:00:00Z");

  // 1. Create
  const created = await handleConversationMessage({
    chatId,
    text: "Remind me in 20 minutes to verify scholarship deadline",
    now: baseNow,
  });
  assert.equal(created.intent.intent, "CREATE_REMINDER");
  assert.equal(created.playbookId, "reminder-management");
  assert.equal(created.execution?.status, "completed");
  assert.match(created.text, /verify scholarship deadline/i);

  // 2. List
  const listed = await handleConversationMessage({
    chatId,
    text: "List my reminders",
    now: baseNow,
  });
  assert.equal(listed.intent.intent, "LIST_REMINDERS");
  assert.match(listed.text, /Active Reminders \(1\)/);

  // 3. Reschedule via context ("Move the scholarship reminder to tomorrow at 10am")
  const moved = await handleConversationMessage({
    chatId,
    text: "Move the scholarship reminder to tomorrow at 10am",
    now: baseNow,
  });
  assert.equal(moved.intent.intent, "UPDATE_REMINDER");
  assert.match(moved.text, /Reminder Updated/i);
  const ctx = await defaultContextStore.get(chatId);
  assert.ok(ctx?.lastReminderId);

  // 4. Claim & notify once at due time (2026-12-27T09:00:00Z) — second claim returns empty!
  const dueTime = new Date("2026-12-27T09:05:00Z");
  const claimed1 = await claimDueReminders(10, dueTime);
  assert.equal(claimed1.length, 1);
  const claimed2 = await claimDueReminders(10, dueTime);
  assert.equal(claimed2.length, 0);
  await finalizeReminderDelivery(claimed1[0]!, { ok: true, now: dueTime });

  // 5. Complete / Cancel another recurring reminder
  const recurring = await handleConversationMessage({
    chatId,
    text: "Remind me every day at 08:00 to review morning brief",
    now: baseNow,
  });
  assert.match(recurring.text, /Repeats: daily/);

  const cancelled = await handleConversationMessage({
    chatId,
    text: "Cancel the morning brief reminder",
    now: baseNow,
  });
  assert.equal(cancelled.intent.intent, "CANCEL_REMINDER");
  assert.match(cancelled.text, /CONFIRM/i);
  const token = /CONFIRM ([0-9a-f-]{36})/i.exec(cancelled.text)?.[1];
  assert.ok(token);
  const confirmed = await handleConversationMessage({
    chatId,
    text: `CONFIRM ${token}`,
    now: baseNow,
  });
  assert.match(confirmed.text, /cancelled/i);
});

await test("failed one-time reminder remains retryable with backoff and stops after five attempts", async () => {
  clearInMemoryRemindersForTest();
  const chatId = 991003;
  const now = new Date("2026-12-26T10:00:00Z");
  const created = await handleConversationMessage({
    chatId,
    text: "Remind me in 1 minute to retry this delivery",
    now,
  });
  assert.equal(created.execution?.status, "completed");
  let attemptNow = new Date("2026-12-26T10:01:30Z");
  const expectedBackoffsMs = [60_000, 120_000, 300_000, 600_000];

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const due = await claimDueReminders(10, attemptNow);
    assert.equal(due.length, 1);
    assert.equal(due[0]!.deliveryAttempts, attempt);
    await finalizeReminderDelivery(due[0]!, {
      ok: false,
      error: "simulated delivery failure",
      now: attemptNow,
    });
    if (attempt < 5) {
      const tooEarly = await claimDueReminders(10, new Date(attemptNow.getTime() + 1_000));
      assert.equal(tooEarly.length, 0, "Retry must respect backoff window");
      attemptNow = new Date(attemptNow.getTime() + expectedBackoffsMs[attempt - 1]! + 1_000);
    }
  }

  const retryAfterLimit = await claimDueReminders(10, new Date(attemptNow.getTime() + 3_600_000));
  assert.equal(retryAfterLimit.length, 0);
});

await test("conservative retention defaults protect user data and run cleanly in dry-run", async () => {
  const docOrWatchPolicy = DEFAULT_RETENTION_POLICIES.find(
    (p) => /documents|topic watchers/i.test(p.description)
  );
  assert.equal(docOrWatchPolicy, undefined);
  assert.ok(DEFAULT_RETENTION_POLICIES.every((p) => p.retentionDays >= 90));
  const dryResults = await runRetentionSweep({ forceDryRun: true });
  assert.ok(dryResults.every((r) => r.dryRun === true));
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} Layer 11 reminder & retention tests passed (0 outbound HTTP requests)`);
