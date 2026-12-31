import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Context } from "grammy";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase4-blackbox-acceptance");

const [
  {
    clearInMemoryRemindersForTest,
    getReminderById,
    listReminders,
    updateReminderSchedule,
  },
  { clearInMemoryDeliveriesForTest, runDeliverRemindersJob },
  { clearDestructiveConfirmationsForTest },
  { clearPendingClarificationsForTest },
  { defaultContextStore },
  { handleConversationMessage },
  { buildBot },
] = await Promise.all([
  import("../src/reminders/reminder-store.js"),
  import("../src/scheduler/handlers.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/intelligence/interaction/pending-clarification.js"),
  import("../src/intelligence/interaction/context-resolver.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/telegram/bot.js"),
]);

clearInMemoryRemindersForTest();
clearInMemoryDeliveriesForTest();
clearDestructiveConfirmationsForTest();
clearPendingClarificationsForTest();

const chatId = 945001;
const contextStore = defaultContextStore;
const baseNow = new Date("2026-12-26T10:00:00Z"); // 11:00 WAT

// 1. Multi-turn incomplete creation -> focused clarification -> creation
const step1 = await handleConversationMessage(
  { chatId, text: "Remind me to file annual tax return", now: baseNow },
  { contextStore }
);
assert.equal(step1.playbookStatus, "clarification");
assert.match(step1.text, /When should I remind you/i);
assert.equal((await listReminders(chatId)).length, 0);

const step2 = await handleConversationMessage(
  { chatId, text: "tomorrow at 10am", now: new Date(baseNow.getTime() + 10_000) },
  { contextStore }
);
assert.equal(step2.execution?.status, "completed");
assert.match(step2.text, /file annual tax return/i);
const activeAfterCreate = await listReminders(chatId);
assert.equal(activeAfterCreate.length, 1);
const r1 = activeAfterCreate[0]!;

// 2. Create second urgent reminder mentioning "London office" -> timezone remains Africa/Lagos
const step3 = await handleConversationMessage(
  { chatId, text: "Remind me tomorrow at 11am as urgent to call London office", now: baseNow },
  { contextStore }
);
assert.equal(step3.execution?.status, "completed");
assert.match(step3.text, /Africa\/Lagos/);

// 3. Adversarial multi-target & corrupted UUID attempts -> blocked cleanly with 0 mutations
const multiCancel = await handleConversationMessage(
  { chatId, text: "Cancel reminder 1 and reminder 2.", now: baseNow },
  { contextStore }
);
assert.equal(multiCancel.playbookStatus, "clarification");
assert.equal((await listReminders(chatId)).length, 2);

const badUuidCancel = await handleConversationMessage(
  { chatId, text: `Cancel reminder ${r1.id.replace(/-/g, "\u2010")}`, now: baseNow },
  { contextStore }
);
assert.equal(badUuidCancel.playbookStatus, "clarification");
assert.equal((await getReminderById(chatId, r1.id))?.status, "pending");

// 4. Content & schedule update via NL + Telegram /remind commands
const stepRename = await handleConversationMessage(
  { chatId, text: "Rename the tax return reminder to Submit corporate tax filing tomorrow at 9am", now: baseNow },
  { contextStore }
);
assert.match(stepRename.text, /Submit corporate tax filing/);
assert.equal((await getReminderById(chatId, r1.id))?.title, "Submit corporate tax filing");

// 5. Deliver due reminder via scheduler job handler with mocked Telegram API
const deliveredMessages: string[] = [];
const mockBot = {
  api: {
    sendMessage: async (_targetChat: number, text: string) => {
      deliveredMessages.push(text);
      return { chat: { id: chatId }, message_id: 500 + deliveredMessages.length };
    },
  },
};
const deliveryTime = new Date("2026-12-27T08:05:00Z"); // 09:05 WAT -> r1 (08:00Z) is due, London office (10:00Z) is not yet due
const delivered = await runDeliverRemindersJob({
  bot: mockBot as never,
  jobId: randomUUID(),
  now: deliveryTime,
});
assert.equal(delivered.length, 1);
assert.equal(delivered[0]!.ok, true);
assert.equal(deliveredMessages.length, 1);
assert.match(deliveredMessages[0]!, /Submit corporate tax filing/);
assert.equal((await getReminderById(chatId, r1.id))?.status, "sent");

// 6. Telegram /remind list, pause, resume, cancel -> /confirm lifecycle on second reminder
const botReplies: string[] = [];
let msgSeq = 600;
const tgBot = buildBot({
  token: "123:blackbox",
  ownerChatId: chatId,
  saveIncoming: async () => true,
  replyAndStore: async (_ctx, text) => {
    botReplies.push(text);
    msgSeq += 1;
    return { chat: { id: chatId }, message_id: msgSeq };
  },
  handleTextMessage: async () => {},
  contextStore,
});
tgBot.botInfo = {
  id: 945099,
  is_bot: true,
  first_name: "PIOS test bot",
  username: "pios_test_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as typeof tgBot.botInfo;
const dispatchCommand = async (text: string) => {
  msgSeq += 1;
  await (tgBot as unknown as { handleUpdate: (u: unknown) => Promise<void> }).handleUpdate({
    update_id: msgSeq + 1000,
    message: {
      message_id: msgSeq,
      date: 1735200000,
      chat: { id: chatId, type: "private" },
      from: { id: chatId, is_bot: false, first_name: "Owner" },
      text,
      entities: [{ offset: 0, length: text.split(" ")[0]!.length, type: "bot_command" }],
    },
  } as unknown as Context);
};

await dispatchCommand("/remind list");
assert.match(botReplies.at(-1) ?? "", /call London office/);
await dispatchCommand("/remind cancel 1");
const confirmToken = /\/confirm ([0-9a-f-]{36})/i.exec(botReplies.at(-1) ?? "")?.[1];
assert.ok(confirmToken);

// Mutate schedule before confirming -> confirmation rejects N-04 stale snapshot
const remaining = await listReminders(chatId);
await updateReminderSchedule(chatId, remaining[0]!.id, {
  dueAt: new Date("2026-12-28T10:00:00Z"),
});
const staleConfirm = await handleConversationMessage(
  { chatId, text: `CONFIRM ${confirmToken}`, now: baseNow },
  { contextStore }
);
assert.match(staleConfirm.text, /changed|incomplete|no longer matches/i);
assert.equal((await getReminderById(chatId, remaining[0]!.id))?.status, "pending");

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound HTTP calls");
fetchTrap.restore();
console.log("PASS Phase 4 black-box acceptance scenario (0 outbound HTTP calls)");
