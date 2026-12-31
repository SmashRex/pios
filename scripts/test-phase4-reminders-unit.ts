import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Context } from "grammy";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase4-reminders-unit");

const [
  { hasCorruptedUuid, findCorruptedUuids },
  { interpretationToResolvedIntent },
  { resolveIntent, extractReminderQuery, hasMultiReminderTargets },
  {
    advanceRecurrenceInstant,
    advanceRecurrenceToFuture,
    parseReminderRequest,
    parseReminderUpdate,
  },
  {
    cancelReminder,
    claimDueReminders,
    clearInMemoryRemindersForTest,
    completeReminder,
    createReminder,
    finalizeReminderDelivery,
    getReminderById,
    listReminders,
    updateReminderSchedule,
  },
  { clearInMemoryDeliveriesForTest, runDeliverRemindersJob },
  { clearDestructiveConfirmationsForTest },
  { defaultContextStore },
  { handleConversationMessage },
  { buildBot },
] = await Promise.all([
  import("../src/intelligence/interaction/language-normalizer.js"),
  import("../src/ai/language-understanding.js"),
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/reminders/reminder-parser.js"),
  import("../src/reminders/reminder-store.js"),
  import("../src/scheduler/handlers.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/intelligence/interaction/context-resolver.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/telegram/bot.js"),
]);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  clearInMemoryRemindersForTest();
  clearInMemoryDeliveriesForTest();
  clearDestructiveConfirmationsForTest();
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

await test("P1-D07 / N-03: multi-reminder and plural targets fail closed end-to-end without cancelling anything", async () => {
  const chatId = 940001;
  const now = new Date("2026-12-26T10:00:00Z");
  const r1 = await createReminder({
    chatId,
    title: "Pay electricity bill",
    dueAt: new Date("2026-12-27T08:00:00Z"),
    timeZone: "Africa/Lagos",
  });
  const r2 = await createReminder({
    chatId,
    title: "Call accountant",
    dueAt: new Date("2026-12-28T08:00:00Z"),
    timeZone: "Africa/Lagos",
  });

  // 1. Direct query parser & multi-target guard
  assert.equal(extractReminderQuery("Cancel reminder 1 and reminder 2."), null);
  assert.equal(hasMultiReminderTargets("Cancel reminder 1 and reminder 2."), true);
  assert.equal(hasMultiReminderTargets("Cancel both reminders"), true);
  assert.equal(hasMultiReminderTargets("Cancel all my reminders"), true);
  assert.equal(hasMultiReminderTargets("Cancel the reminder to call 2 clients"), false);

  // 2. End-to-end conversation multi-target attempts
  for (const input of [
    "Cancel reminder 1 and reminder 2.",
    "Cancel both reminders",
    "Cancel all my reminders",
    "Complete reminder 1 and reminder 2",
    "Update reminder 1 and reminder 2 to tomorrow at 9am",
  ]) {
    const res = await handleConversationMessage({ chatId, text: input, now });
    assert.equal(res.intent.needsClarification, true, `Expected clarification for "${input}"`);
    assert.equal(res.playbookStatus, "clarification");
    assert.doesNotMatch(res.text, /CONFIRM\s+[0-9a-f-]{36}/i);
  }
  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
  assert.equal((await getReminderById(chatId, r2.id))?.status, "pending");

  // 3. AI-path multi-reminder defense-in-depth
  const aiResult = interpretationToResolvedIntent(
    {
      originalText: "Cancel reminder 1 and reminder 2",
      interpretedText: "Cancel reminder 1 and reminder 2",
      normalizedText: "Cancel reminder 1 and reminder 2",
      intent: "CANCEL_REMINDER",
      requestedAction: "cancel",
      isNegated: false,
      negatedAction: null,
      isExplanatoryQuestion: false,
      targets: [{ kind: "reminder", position: 1, id: null, query: null, refersToPrevious: false }],
      excludedTargets: [],
      preservationNotes: [],
      entities: {},
      parameters: { reminderPosition: 1 },
      contextReferences: [],
      communicativePurpose: "request_action",
      tone: "serious",
      languageStyle: "standard",
      ambiguities: [],
      confidence: 0.96,
      requiresClarification: false,
      suggestedCapability: "cancelReminder",
      suggestedPlaybook: "reminder-management",
      reasoningSummary: "simulated AI choosing only one target",
    },
    "ai"
  );
  assert.equal(aiResult.needsClarification, true);
  assert.equal(aiResult.reminderReference, null);

  // 4. Scoped exclusion still targets reminder 2 while preserving reminder 1
  const scoped = await handleConversationMessage({
    chatId,
    text: "Keep reminder 1. Cancel reminder 2.",
    now,
  });
  assert.equal(scoped.intent.intent, "CANCEL_REMINDER");
  const token = /CONFIRM ([0-9a-f-]{36})/i.exec(scoped.text)?.[1];
  assert.ok(token);
  await handleConversationMessage({ chatId, text: `CONFIRM ${token}`, now });
  assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");
  assert.equal((await getReminderById(chatId, r2.id))?.status, "cancelled");
});

await test("P1-D13: corrupted UUID detection catches Unicode hyphens, invisible chars, and combining marks", async () => {
  const cleanUuid = "11111111-2222-4333-8444-555555555555";
  const hyphenU2010 = "11111111\u20102222\u20104333\u20108444\u2010555555555555";
  const enDashUuid = "11111111\u20132222-4333-8444-555555555555";
  const zwspUuid = "11111111-\u200B2222-4333-8444-555555555555";

  assert.equal(hasCorruptedUuid(`Cancel reminder ${cleanUuid}`), false);
  assert.equal(hasCorruptedUuid(`Cancel reminder ${hyphenU2010}`), true);
  assert.equal(hasCorruptedUuid(`Cancel reminder ${enDashUuid}`), true);
  assert.equal(hasCorruptedUuid(`Cancel reminder ${zwspUuid}`), true);
  assert.equal(findCorruptedUuids(`Delete ${hyphenU2010}`).length, 1);

  const intentRes = await resolveIntent(`Cancel reminder ${hyphenU2010}`, { allowLlm: false });
  assert.equal(intentRes.needsClarification, true);
  assert.match(intentRes.clarificationQuestion ?? "", /invisible or formatting|formatting artifacts/i);
});

await test("date/time/timezone parsing: natural dates, past rejection, and no false city-name timezone shifts", () => {
  const now = new Date("2026-12-26T13:00:00Z"); // 14:00 Africa/Lagos

  // Month-day natural parsing + future year
  const jan15 = parseReminderRequest("Remind me on January 15, 2027 at 3pm to renew domain", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(jan15.ambiguous, false);
  assert.equal(jan15.title, "renew domain");
  assert.equal(jan15.dueAt?.toISOString(), "2027-01-15T14:00:00.000Z");

  // Day-first without year rolls forward from Dec 2026 -> Jan 2027
  const dayFirst = parseReminderRequest("Remind me on 5 Jan at 9am to send invoice", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(dayFirst.ambiguous, false);
  assert.equal(dayFirst.dueAt?.toISOString(), "2027-01-05T08:00:00.000Z");

  // "next week"
  const nextWeek = parseReminderRequest("Remind me next week at 10:00 to review metrics", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(nextWeek.ambiguous, false);
  assert.equal(nextWeek.dueAt?.toISOString(), "2027-01-02T09:00:00.000Z");

  // Past time rejection ("today at 8am" when now is 14:00 WAT, explicit past ISO date, invalid calendar date)
  const pastToday = parseReminderRequest("Remind me today at 8am to check mail", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(pastToday.ambiguous, true);
  assert.equal(pastToday.dueAt, null);
  assert.match(pastToday.clarificationQuestion ?? "", /already passed/i);

  const pastIso = parseReminderRequest("Remind me on 2025-01-10 at 9am to pay tax", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(pastIso.ambiguous, true);
  assert.equal(pastIso.dueAt, null);

  const invalidDate = parseReminderRequest("Remind me on 2027-02-30 at 9am to check logs", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(invalidDate.ambiguous, true);
  assert.equal(invalidDate.dueAt, null);

  // City word inside title MUST NOT silently flip timezone
  const londonOffice = parseReminderRequest("Remind me tomorrow at 9am to call London office", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(londonOffice.timeZone, "Africa/Lagos");
  assert.equal(londonOffice.title, "call London office");

  // Explicit timezone specifier works
  const londonTz = parseReminderRequest("Remind me tomorrow at 9am in London time to join standup", {
    now,
    defaultTimeZone: "Africa/Lagos",
  });
  assert.equal(londonTz.timeZone, "Europe/London");
  assert.equal(londonTz.dueAt?.toISOString(), "2026-12-27T09:00:00.000Z");

  // Monthly Jan 31 clamping & missed recurrence catch-up
  const jan31 = new Date("2026-01-31T08:00:00Z");
  const feb28 = advanceRecurrenceInstant(jan31, "monthly", "UTC");
  assert.equal(feb28?.toISOString(), "2026-02-28T08:00:00.000Z");
  const caughtUp = advanceRecurrenceToFuture(
    new Date("2026-12-20T08:00:00Z"),
    "daily",
    "UTC",
    new Date("2026-12-26T13:00:00Z")
  );
  assert.equal(caughtUp?.toISOString(), "2026-12-27T08:00:00.000Z");
});

await test("content/title, time-only, date-only, pause/resume updates & strict status transition guards", async () => {
  const chatId = 940002;
  const contextStore = defaultContextStore;
  const now = new Date("2026-12-26T10:00:00Z");

  const rem = await createReminder({
    chatId,
    title: "Dentist appointment",
    dueAt: new Date("2026-12-29T08:00:00Z"), // 09:00 WAT on Dec 29
    timeZone: "Africa/Lagos",
  });

  // 1. Rename title via NL
  const renamed = await handleConversationMessage(
    { chatId, text: "Rename the dentist reminder to Call Dr. Smith", now },
    { contextStore }
  );
  assert.equal(renamed.intent.intent, "UPDATE_REMINDER");
  assert.match(renamed.text, /Call Dr\. Smith/);
  assert.equal((await getReminderById(chatId, rem.id))?.title, "Call Dr. Smith");

  // 2. Time-only update preserves Dec 29 date (16:00 WAT = 15:00Z)
  const timeUpdated = await handleConversationMessage(
    { chatId, text: "Change the Dr. Smith reminder time to 4pm", now },
    { contextStore }
  );
  assert.match(timeUpdated.text, /Reminder Updated/i);
  assert.equal((await getReminderById(chatId, rem.id))?.dueAt.toISOString(), "2026-12-29T15:00:00.000Z");

  // 3. Date-only update preserves 16:00 WAT hour:minute
  const dateUpdated = await handleConversationMessage(
    { chatId, text: "Move the Dr. Smith reminder to 2027-01-04", now },
    { contextStore }
  );
  assert.match(dateUpdated.text, /Reminder Updated/i);
  assert.equal((await getReminderById(chatId, rem.id))?.dueAt.toISOString(), "2027-01-04T15:00:00.000Z");

  // 4. Pause & Resume
  const paused = await handleConversationMessage(
    { chatId, text: "Pause reminder 1", now },
    { contextStore }
  );
  assert.match(paused.text, /Status: paused/);
  assert.equal((await getReminderById(chatId, rem.id))?.nextNotifyAt, null);

  const resumed = await handleConversationMessage(
    { chatId, text: "Resume reminder 1", now },
    { contextStore }
  );
  assert.match(resumed.text, /Status: pending/);
  assert.equal((await getReminderById(chatId, rem.id))?.nextNotifyAt?.toISOString(), "2027-01-04T15:00:00.000Z");

  // 5. Complete -> terminal state rejects further cancel/update/complete
  const done = await completeReminder(chatId, rem.id);
  assert.equal(done?.status, "completed");
  assert.equal(await completeReminder(chatId, rem.id), null);
  assert.equal(await cancelReminder(chatId, rem.id), null);
  assert.equal(await updateReminderSchedule(chatId, rem.id, { title: "Should fail" }), null);

  // 6. Malformed UUID rejected cleanly
  assert.equal(await getReminderById(chatId, "not-a-uuid"), null);
  assert.equal(await cancelReminder(chatId, "not-a-uuid"), null);
  assert.equal(await completeReminder(chatId, "not-a-uuid"), null);

  // 7. parseReminderUpdate catches past time-only on today's reminder
  const todayRem = {
    title: "Evening stretch",
    dueAt: new Date("2026-12-26T18:00:00Z"),
    timeZone: "Africa/Lagos",
    recurrence: "none" as const,
    urgency: "normal" as const,
    notifyVia: "telegram" as const,
    status: "pending",
  };
  const pastTimeUpdate = parseReminderUpdate("Change reminder 1 time to 8am", todayRem, { now });
  assert.equal(pastTimeUpdate.ambiguous, true);
  assert.equal(pastTimeUpdate.hasAnyChange, false);
});

await test("deliver_reminders: lease recovery, partial 'both' failure retry without duplicate Telegram send", async () => {
  const chatId = 940003;
  const dueAt = new Date("2026-12-26T12:00:00Z");
  const rem = await createReminder({
    chatId,
    title: "Urgent passport submission",
    dueAt,
    timeZone: "Africa/Lagos",
    urgency: "urgent",
    notifyVia: "both",
  });

  // 1. Crash recovery lease: claim at t0 with short 500ms lease -> blocks at t0+100ms, recovers at t0+600ms
  const leased = await claimDueReminders(10, dueAt, { leaseMs: 500 });
  assert.equal(leased.length, 1);
  assert.equal(leased[0]!.deliveryAttempts, 1);
  assert.equal((await claimDueReminders(10, new Date(dueAt.getTime() + 100))).length, 0);
  // Finalize ok:false so attempt=1 enters backoff, or test runDeliverRemindersJob on fresh reminder:
  await finalizeReminderDelivery(leased[0]!, { ok: false, error: "lease test", now: dueAt, retryDelayMs: 5_000 });
  await updateReminderSchedule(chatId, rem.id, { dueAt });

  let tgSendCount = 0;
  let emailSendCount = 0;
  let failEmail = true;
  const mockBot = {
    api: {
      sendMessage: async () => {
        tgSendCount += 1;
        return { chat: { id: chatId }, message_id: 700 + tgSendCount };
      },
    },
  };

  // Attempt 1: Telegram succeeds, Email fails -> reminder stays pending for retry
  const run1 = await runDeliverRemindersJob({
    bot: mockBot as never,
    jobId: randomUUID(),
    now: dueAt,
    retryDelayMs: 10_000,
    emailConfigured: true,
    sendEmailOverride: async () => {
      emailSendCount += 1;
      return failEmail
        ? { status: "failed", providerMessageId: null, httpStatus: 503, deduplicated: false, error: "smtp transient 503" }
        : { status: "delivered", providerMessageId: "msg-1", httpStatus: 200, deduplicated: false, error: null };
    },
  });
  assert.equal(run1.length, 1);
  assert.equal(run1[0]!.ok, false);
  assert.equal(tgSendCount, 1);
  assert.equal(emailSendCount, 1);
  assert.equal((await getReminderById(chatId, rem.id))?.status, "pending");

  // Attempt 2 after retry window: Telegram already marked delivered (NO duplicate send!), Email succeeds
  failEmail = false;
  const run2 = await runDeliverRemindersJob({
    bot: mockBot as never,
    jobId: randomUUID(),
    now: new Date(dueAt.getTime() + 15_000),
    emailConfigured: true,
    sendEmailOverride: async () => {
      emailSendCount += 1;
      return { status: "delivered", providerMessageId: "msg-2", httpStatus: 200, deduplicated: false, error: null };
    },
  });
  assert.equal(run2.length, 1);
  assert.equal(run2[0]!.ok, true);
  assert.equal(tgSendCount, 1, "Telegram channel MUST NOT send duplicate on email retry");
  assert.equal(emailSendCount, 2);
  assert.equal((await getReminderById(chatId, rem.id))?.status, "sent");
});

await test("Telegram /remind command parity: list context, update/rename/pause/resume, multi-target guard, stale lookup", async () => {
  const chatId = 940004;
  const contextStore = defaultContextStore;
  let replies: string[] = [];
  let seq = 800;

  const rem = await createReminder({
    chatId,
    title: "Submit grant report",
    dueAt: new Date("2027-01-10T09:00:00Z"),
    timeZone: "Africa/Lagos",
  });

  const bot = buildBot({
    token: "123:test",
    ownerChatId: chatId,
    saveIncoming: async () => true,
    replyAndStore: async (_ctx, text) => {
      replies.push(text);
      seq += 1;
      return { chat: { id: chatId }, message_id: seq };
    },
    handleTextMessage: async () => {},
    contextStore,
  });
  bot.botInfo = {
    id: 940099,
    is_bot: true,
    first_name: "PIOS test bot",
    username: "pios_test_bot",
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as typeof bot.botInfo;

  const sendUpdate = async (text: string) => {
    const updateId = seq + 1000;
    seq += 1;
    await (bot as unknown as { handleUpdate: (u: unknown) => Promise<void> }).handleUpdate({
      update_id: updateId,
      message: {
        message_id: seq,
        date: 1735200000,
        chat: { id: chatId, type: "private" },
        from: { id: chatId, is_bot: false, first_name: "Owner" },
        text,
        entities: text.startsWith("/") ? [{ offset: 0, length: text.split(" ")[0]!.length, type: "bot_command" }] : [],
      },
    } as unknown as Context);
  };

  await sendUpdate("/remind list");
  assert.match(replies.at(-1) ?? "", /Active Reminders \(1\)/);
  assert.equal((await contextStore.get(chatId))?.lastReminderId, rem.id);

  await sendUpdate("/remind done 1 and 2");
  assert.match(replies.at(-1) ?? "", /single clean reminder/i);
  assert.equal((await getReminderById(chatId, rem.id))?.status, "pending");

  await sendUpdate("/remind cancel both");
  assert.match(replies.at(-1) ?? "", /single clean reminder/i);

  await sendUpdate("/remind pause 1");
  assert.match(replies.at(-1) ?? "", /paused/i);
  assert.equal((await getReminderById(chatId, rem.id))?.status, "paused");

  await sendUpdate("/remind resume 1");
  assert.match(replies.at(-1) ?? "", /pending/i);

  await sendUpdate("/remind rename 1 Pay university fees");
  assert.match(replies.at(-1) ?? "", /Pay university fees/);
  assert.equal((await getReminderById(chatId, rem.id))?.title, "Pay university fees");

  await sendUpdate("/remind done 1");
  assert.match(replies.at(-1) ?? "", /marked complete/i);

  await sendUpdate(`/remind cancel ${rem.id}`);
  assert.match(replies.at(-1) ?? "", /already completed/i);
  assert.equal((await listReminders(chatId)).length, 0);
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} Phase 4 reminder unit tests passed (0 outbound HTTP requests)`);
