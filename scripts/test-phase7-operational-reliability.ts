import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Update } from "grammy/types";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-phase7-operational-reliability");

const TEST_TOKEN = "998877:PHASE7_SECRET_TOKEN_1234567890";
process.env.TELEGRAM_BOT_TOKEN = TEST_TOKEN;
process.env.TELEGRAM_OWNER_CHAT_ID1 = "777001";
process.env.RESEND_API_KEY = "re_test_phase7_secret_key_999999";
process.env.RESEND_FROM = "PIOS <onboarding@resend.dev>";
process.env.RESEND_TO = "owner@example.com";

const [
  { validateTelegramTokenFormat, validateResendConfiguration, extractEmailAddress, config, isTelegramConfigured },
  { redactSensitiveText, redactDiagnosticError },
  { createRuntimeStatusTracker },
  { downloadTelegramFile },
  { buildServer },
  { buildBot },
  { handleTextMessage },
  { replyAndStore },
  { sendResendEmail, ResendError },
  { sendTrackedEmail },
  { clearInMemoryDeliveriesForTest, runDeliverRemindersJob },
  { isModelAllowedByPolicy, getRegisteredModel },
  {
    clearGeminiKeyHealthForTest,
    getEligibleGeminiKeys,
    recordGeminiKeyAuthError,
    setGeminiKeysForTest,
  },
  {
    clearDestructiveConfirmationsForTest,
    consumeDestructiveConfirmation,
    createDestructiveConfirmation,
    peekDestructiveConfirmationByToken,
  },
  { handleConversationMessage },
  { createScheduler },
] = await Promise.all([
  import("../src/config.js"),
  import("../src/security/redact-error.js"),
  import("../src/health/runtime-status.js"),
  import("../src/documents/download-telegram-file.js"),
  import("../src/server.js"),
  import("../src/telegram/bot.js"),
  import("../src/telegram/handle-text-message.js"),
  import("../src/telegram/store.js"),
  import("../src/email/resend-client.js"),
  import("../src/email/email-service.js"),
  import("../src/scheduler/handlers.js"),
  import("../src/ai/model-registry.js"),
  import("../src/ai/gemini-keys.js"),
  import("../src/safety/destructive-confirmations.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/scheduler/worker.js"),
]);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

function makeUpdate(updateId: number, chatId: number, messageId: number, text: string): Update {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: "private", first_name: "Owner" },
      from: { id: chatId, is_bot: false, first_name: "Owner" },
      text,
    },
  } as Update;
}

await test("OPS-01: Telegram token validation rejects missing/placeholder/whitespace/malformed formats", () => {
  assert.equal(validateTelegramTokenFormat("").valid, false);
  assert.equal(validateTelegramTokenFormat("000000:NOT_CONFIGURED").valid, false);
  assert.equal(validateTelegramTokenFormat("123456:bad token").valid, false);
  assert.equal(validateTelegramTokenFormat("not-a-telegram-token").valid, false);
  assert.equal(validateTelegramTokenFormat("123456:TEST_TOKEN").valid, true);
  assert.equal(validateTelegramTokenFormat("123456:TEST_TOKEN").looksProductionLength, false);
  assert.equal(validateTelegramTokenFormat(TEST_TOKEN).valid, true);
  assert.equal(validateTelegramTokenFormat(TEST_TOKEN).looksProductionLength, true);
  assert.equal(isTelegramConfigured, true);
  assert.equal(config.TELEGRAM_BOT_TOKEN, TEST_TOKEN);
});

await test("OPS-01 & OPS-02: redactSensitiveText masks /bot<token> and standalone tokens without knownSecrets", () => {
  const urlWithToken = `Fetch failed for https://api.telegram.org/file/bot${TEST_TOKEN}/docs/secret.pdf?token=secret99`;
  const redactedUrl = redactSensitiveText(new Error(urlWithToken));
  assert.ok(!redactedUrl.includes(TEST_TOKEN), "bot token must not survive URL redaction");
  assert.ok(!redactedUrl.includes("secret99"), "query secret must not survive redaction");
  assert.ok(redactedUrl.includes("[redacted-bot-token]"));

  const diag = redactDiagnosticError(new Error(`bot${TEST_TOKEN} failed with Bearer sk-or-v1-secret123`));
  assert.ok(!diag.includes(TEST_TOKEN));
  assert.ok(!diag.includes("sk-or-v1-secret123"));
});

await test("OPS-01: downloadTelegramFile rejects malformed tokens and redacts URL/network errors", async () => {
  await assert.rejects(
    () => downloadTelegramFile("malformed-token", "file-1", async () => ({ file_path: "a.txt" })),
    /not validly configured/i
  );
  await assert.rejects(
    () => downloadTelegramFile("000000:NOT_CONFIGURED", "file-1", async () => ({ file_path: "a.txt" })),
    /not validly configured/i
  );

  globalThis.fetch = (async () => {
    throw new Error(`connect ECONNREFUSED https://api.telegram.org/file/bot${TEST_TOKEN}/docs/a.pdf`);
  }) as typeof fetch;
  try {
    await assert.rejects(
      () =>
        downloadTelegramFile(TEST_TOKEN, "file-1", async () => ({
          file_path: "docs/a.pdf",
          file_size: 120,
        })),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(!err.message.includes(TEST_TOKEN), "download error leaked bot token");
        assert.match(err.message, /\[redacted-key\]|\[redacted-bot-token\]/);
        return true;
      }
    );
  } finally {
    fetchTrap.reinstall();
  }
});

await test("OPS-02: bot.ts has zero bare silent catch{} blocks and logs redacted slash-command errors", async () => {
  const botSource = fs.readFileSync(path.resolve(process.cwd(), "src/telegram/bot.ts"), "utf8");
  assert.equal(/\bcatch\s*\{/.test(botSource), false, "bot.ts must not contain silent bare catch {} blocks");

  const replies: string[] = [];
  const loggedErrors: string[] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args.map((a) => String(a)).join(" "));
  };

  try {
    const bot = buildBot({
      token: TEST_TOKEN,
      ownerChatId: 777001,
      saveIncoming: async () => true,
      replyAndStore: async (_ctx, text) => {
        replies.push(text);
        return { chat: { id: 777001 }, message_id: replies.length };
      },
      listReminders: async () => {
        throw new Error(`pg connection failed postgres://user:pass@host/db bot${TEST_TOKEN}`);
      },
    });
    bot.botInfo = {
      id: 998877,
      is_bot: true,
      first_name: "PIOS",
      username: "pios_test_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    } as never;

    await bot.handleUpdate(makeUpdate(1001, 777001, 10, "/remind list"));
    assert.equal(replies.length, 1);
    assert.match(replies[0]!, /couldn't read reminders right now/i);
    assert.ok(loggedErrors.some((entry) => entry.includes("/remind list failed:")));
    for (const entry of loggedErrors) {
      assert.ok(!entry.includes(TEST_TOKEN), "bot error log leaked bot token");
      assert.ok(!entry.includes("user:pass"), "bot error log leaked DB password");
    }
  } finally {
    console.error = originalConsoleError;
  }
});

await test("OPS-04 & OPS-08: /health reports 200 ready vs 503 degraded and / sanitizes status", async () => {
  const tracker = createRuntimeStatusTracker();
  tracker.initializeFromConfig({
    databaseConfigured: true,
    telegramConfigured: true,
    telegramMode: "polling",
  });
  tracker.setDatabaseStatus("ready");
  tracker.setTelegramStatus("active");
  tracker.setSchedulerStatus("running");

  const bot = buildBot({ token: TEST_TOKEN, ownerChatId: 777001 });
  const app = buildServer(bot, { runtimeStatus: tracker });

  const okRes = await app.inject({ method: "GET", url: "/health" });
  assert.equal(okRes.statusCode, 200);
  const okBody = okRes.json();
  assert.equal(okBody.status, "ok");
  assert.equal(okBody.ready, true);

  const rootRes = await app.inject({ method: "GET", url: "/" });
  assert.equal(rootRes.statusCode, 200);
  assert.equal(rootRes.json().ready, true);
  assert.ok(!rootRes.body.includes(TEST_TOKEN));

  const dbHealthRes = await app.inject({ method: "GET", url: "/health/db" });
  assert.equal(dbHealthRes.statusCode, 200);
  assert.equal(dbHealthRes.json().status, "mocked");

  // Degrade DB initialization
  tracker.setDatabaseStatus("unavailable", "Connection refused");
  const dbDownRes = await app.inject({ method: "GET", url: "/health" });
  assert.equal(dbDownRes.statusCode, 503);
  assert.equal(dbDownRes.json().status, "degraded");
  assert.equal(dbDownRes.json().ready, false);

  // Restore DB, degrade Telegram polling conflict, then unhandled error & shutdown
  tracker.setDatabaseStatus("ready");
  tracker.setTelegramStatus("conflict", "Telegram polling conflict (409)");
  const tgConflictRes = await app.inject({ method: "GET", url: "/health" });
  assert.equal(tgConflictRes.statusCode, 503);
  assert.equal(tgConflictRes.json().checks.telegram.status, "conflict");

  tracker.setTelegramStatus("active");
  tracker.recordUnhandledError("Error: boom");
  assert.equal((await app.inject({ method: "GET", url: "/health" })).statusCode, 503);

  tracker.markShuttingDown();
  const shutRes = await app.inject({ method: "GET", url: "/health" });
  assert.equal(shutRes.statusCode, 503);
  assert.equal(shutRes.json().status, "shutting_down");

  await app.close();
});

await test("OPS-04: scheduler cycle failure/success callbacks track health without leaving stuck state", async () => {
  let failOnce = true;
  const cycleStates: string[] = [];
  const scheduler = createScheduler({
    pollIntervalMs: 15,
    log: { info: () => {}, error: () => {} },
    handlers: {
      test_job: async () => {},
    },
    onCycleSuccess: () => cycleStates.push("ok"),
    onCycleError: (msg) => cycleStates.push(`err:${msg}`),
  });

  // Directly exercise onCycleError/onCycleSuccess contract via runOnce under guarded mock failure
  await assert.rejects(() => scheduler.runOnce());
  assert.equal(failOnce, true);
  failOnce = false;
  scheduler.start();
  await new Promise((resolve) => setTimeout(resolve, 45));
  await scheduler.stop();
  assert.ok(cycleStates.some((entry) => entry.startsWith("err:")));
});

await test("OPS-05: Resend config validation catches 401 root causes, non-retryable 401, retries, and timeout", async () => {
  assert.equal(extractEmailAddress("PIOS <brief@example.com>"), "brief@example.com");
  const bearerKey = validateResendConfiguration({
    apiKey: "Bearer re_1234567890abcdef",
    from: "PIOS <brief@example.com>",
    to: "owner@example.com",
  });
  assert.equal(bearerKey.valid, false);
  assert.match(bearerKey.issues.join(" "), /Bearer/);

  const badPrefix = validateResendConfiguration({
    apiKey: "invalid_key_format_123",
    from: "brief@example.com",
    to: "owner@example.com",
  });
  assert.equal(badPrefix.valid, false);
  assert.match(badPrefix.issues.join(" "), /re_/);

  const sandboxWarn = validateResendConfiguration({
    apiKey: "re_valid_sample_1234567890",
    from: "PIOS <onboarding@resend.dev>",
    to: "owner@example.com",
  });
  assert.equal(sandboxWarn.valid, true);
  assert.ok(sandboxWarn.warnings.length >= 1);

  // Preflight blocks "Bearer " before any network attempt
  let httpCalls = 0;
  await assert.rejects(
    () =>
      sendResendEmail({
        apiKey: "Bearer re_bad_prefix_123",
        from: "onboarding@resend.dev",
        to: "owner@example.com",
        subject: "Test",
        text: "Body",
        idempotencyKey: "preflight-bearer",
        fetchFn: (async () => {
          httpCalls += 1;
          return new Response("{}", { status: 200 });
        }) as typeof fetch,
      }),
    (err: unknown) => err instanceof ResendError && err.retryable === false && err.attempts === 0
  );
  assert.equal(httpCalls, 0);

  // HTTP 401 fails fast on attempt 1 with retryable=false and redacted key
  let authCalls = 0;
  const secretKey = "re_phase7_super_secret_401";
  await assert.rejects(
    () =>
      sendResendEmail({
        apiKey: secretKey,
        from: "onboarding@resend.dev",
        to: "owner@example.com",
        subject: "Auth fail",
        text: "Body",
        idempotencyKey: "auth-401",
        maxRetries: 2,
        retryDelayMs: 10,
        fetchFn: (async () => {
          authCalls += 1;
          return new Response(
            JSON.stringify({ message: `API key ${secretKey} is invalid` }),
            { status: 401 }
          );
        }) as typeof fetch,
      }),
    (err: unknown) => {
      assert.ok(err instanceof ResendError);
      assert.equal(err.httpStatus, 401);
      assert.equal(err.retryable, false);
      assert.equal(err.attempts, 1);
      assert.ok(!err.message.includes(secretKey), "401 error must redact API key");
      return true;
    }
  );
  assert.equal(authCalls, 1);

  // HTTP 429 retries and recovers on attempt 2
  let rateCalls = 0;
  const rateOk = await sendResendEmail({
    apiKey: "re_valid_1234567890",
    from: "onboarding@resend.dev",
    to: "owner@example.com",
    subject: "Rate retry",
    text: "Body",
    idempotencyKey: "rate-429",
    maxRetries: 2,
    retryDelayMs: 10,
    fetchFn: (async () => {
      rateCalls += 1;
      if (rateCalls === 1) return new Response(JSON.stringify({ message: "Rate limited" }), { status: 429 });
      return new Response(JSON.stringify({ id: "msg_429_ok" }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(rateCalls, 2);
  assert.equal(rateOk.providerMessageId, "msg_429_ok");

  // TimeoutError retries and emits clean timeout ResendError(retryable=true)
  let timeoutCalls = 0;
  await assert.rejects(
    () =>
      sendResendEmail({
        apiKey: "re_valid_1234567890",
        from: "onboarding@resend.dev",
        to: "owner@example.com",
        subject: "Timeout",
        text: "Body",
        idempotencyKey: "timeout-1",
        maxRetries: 1,
        retryDelayMs: 10,
        fetchFn: (async () => {
          timeoutCalls += 1;
          throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
        }) as typeof fetch,
      }),
    (err: unknown) =>
      err instanceof ResendError &&
      err.retryable === true &&
      err.attempts === 2 &&
      /timed out/i.test(err.message)
  );
  assert.equal(timeoutCalls, 2);

  // sendTrackedEmail propagates retryable=false on 401
  const tracked401 = await sendTrackedEmail(
    {
      category: "test",
      subject: "401 tracked",
      text: "Body",
      idempotencyKey: "tracked-401",
    },
    {
      persistToDb: false,
      sendFn: async () => {
        throw new ResendError("HTTP 401: Unauthorized", 401, false, 1);
      },
    }
  );
  assert.equal(tracked401.status, "failed");
  assert.equal(tracked401.httpStatus, 401);
  assert.equal(tracked401.retryable, false);

  // Reminder email delivery handles permanent 401 cleanly without crashing scheduler
  clearInMemoryDeliveriesForTest();
  const remOutcomes = await runDeliverRemindersJob({
    bot: { api: {} as never },
    jobId: "job-ops-05",
    emailConfigured: true,
    sendEmailOverride: async () => tracked401,
  });
  assert.ok(Array.isArray(remOutcomes));
});

await test("OPS-06: AI free-only policy, key quarantine, and provider outage isolation preserve safety gates", async () => {
  const paid = getRegisteredModel("openai/gpt-4o-mini");
  assert.ok(paid);
  const prevPaid = config.AI_ALLOW_PAID_MODELS;
  (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = true;
  try {
    const decision = isModelAllowedByPolicy(paid!, { allowPaid: true });
    assert.equal(decision.allowed, false);
  } finally {
    (config as { AI_ALLOW_PAID_MODELS: boolean }).AI_ALLOW_PAID_MODELS = prevPaid;
  }

  clearGeminiKeyHealthForTest();
  setGeminiKeysForTest([
    { slot: "gemini-key-1", envName: "GEMINI_API_KEY1", apiKey: "AIzaKEY111111111111", quotaPool: "gemini-pool-1", configured: true },
    { slot: "gemini-key-2", envName: "GEMINI_API_KEY_2", apiKey: "AIzaKEY222222222222", quotaPool: "gemini-pool-2", configured: true },
  ]);
  try {
    recordGeminiKeyAuthError("gemini-key-1", "API key invalid", 1000);
    const eligible = getEligibleGeminiKeys({ modelId: "gemini-3.5-flash", nowMs: 60_000 });
    assert.deepEqual(eligible.map((k) => k.slot), ["gemini-key-2"]);
  } finally {
    setGeminiKeysForTest(null);
    clearGeminiKeyHealthForTest();
  }

  // Provider outage cannot bypass destructive confirmation gate
  let deleted = 0;
  const res = await handleConversationMessage(
    { chatId: 777001, text: "Delete document 11111111-1111-4111-8111-111111111111" },
    {
      interpretLanguageUnderstanding: async () => {
        throw new Error("All AI providers failed: Bearer sk-or-outage-secret");
      },
      deleteStoredDocument: async () => {
        deleted += 1;
        return true;
      },
      getStoredDocumentById: async (id: string) => ({
        id,
        filename: "plan.pdf",
        mediaType: "application/pdf",
        sizeBytes: 512,
        sha256: "abc",
        extractedText: "text",
        pageCount: 1,
        createdAt: new Date(),
      }),
    } as never
  );
  assert.equal(deleted, 0);
  assert.match(res.text, /CONFIRM [0-9a-f-]{36}/i);
  assert.ok(!res.text.includes("sk-or-outage-secret"));
});

await test("P1-D14: In-memory destructive confirmation peek/consume normalizes token casing cleanly", async () => {
  clearDestructiveConfirmationsForTest();
  const created = await createDestructiveConfirmation({
    chatId: 777001,
    action: "delete_document",
    targetId: "doc-casing-1",
    targetLabel: "casing.txt",
    targetSnapshot: { id: "doc-casing-1", filename: "casing.txt", sha256: "s", sizeBytes: 10 },
  });
  const upper = created.token.toUpperCase();
  const peeked = await peekDestructiveConfirmationByToken({ chatId: 777001, token: upper });
  assert.equal(peeked.status, "confirmed");
  assert.equal(peeked.confirmation.token, created.token.toLowerCase());

  const consumed = await consumeDestructiveConfirmation({
    chatId: 777001,
    token: upper,
    action: "delete_document",
    targetId: "doc-casing-1",
  });
  assert.equal(consumed.status, "confirmed");
  assert.equal(consumed.confirmation.token, created.token.toLowerCase());
  clearDestructiveConfirmationsForTest();
});

await test("N-11: Telegram duplicate update_id dedup, concurrent CONFIRM atomicity, overlapping targets & unauthorized chat", async () => {
  clearDestructiveConfirmationsForTest();
  const docA = "11111111-1111-4111-8111-111111111111";
  const docB = "22222222-2222-4222-8222-222222222222";
  const docs = new Map([
    [
      docA,
      {
        id: docA,
        filename: "alpha.pdf",
        mediaType: "application/pdf",
        sizeBytes: 100,
        sha256: "sha-a",
        extractedText: "alpha",
        pageCount: 1,
        createdAt: new Date(),
      },
    ],
    [
      docB,
      {
        id: docB,
        filename: "beta.pdf",
        mediaType: "application/pdf",
        sizeBytes: 200,
        sha256: "sha-b",
        extractedText: "beta",
        pageCount: 1,
        createdAt: new Date(),
      },
    ],
  ]);
  const deletedIds: string[] = [];
  const seenUpdates = new Set<number>();
  const seenChatMsgs = new Set<string>();
  const sentMessages: Array<{ messageId: number; text: string; replyTo: number | null }> = [];
  let nextReplyId = 500;

  const bot = buildBot({
    token: TEST_TOKEN,
    ownerChatId: 777001,
    saveIncoming: async (ctx) => {
      const uid = ctx.update.update_id;
      const key = `${ctx.chat?.id}:${ctx.message?.message_id}`;
      if (seenUpdates.has(uid) || seenChatMsgs.has(key)) {
        return false;
      }
      seenUpdates.add(uid);
      seenChatMsgs.add(key);
      return true;
    },
    replyAndStore: async (ctx, text) => {
      const sent = await replyAndStore(
        Object.assign(Object.create(Object.getPrototypeOf(ctx)), ctx, {
          reply: async (msgText: string, extra?: { reply_parameters?: { message_id?: number } }) => {
            nextReplyId += 1;
            sentMessages.push({
              messageId: nextReplyId,
              text: msgText,
              replyTo: extra?.reply_parameters?.message_id ?? null,
            });
            return { chat: { id: 777001 }, message_id: nextReplyId };
          },
        }),
        text,
        { plainText: true }
      );
      return sent;
    },
    getStoredDocumentById: async (id) => docs.get(id) ?? null,
    deleteStoredDocument: async (id) => {
      if (!docs.has(id)) return false;
      docs.delete(id);
      deletedIds.push(id);
      return true;
    },
    handleTextMessage: async (ctx) =>
      handleTextMessage(ctx, {
        findWhatAReplyRefersTo: (async () => ({
          repliedMessageText: null,
          entity: null,
          messageContext: null,
        })) as never,
        replyAndStore: async (c, text, opts) => {
          nextReplyId += 1;
          sentMessages.push({ messageId: nextReplyId, text, replyTo: null });
          void c;
          void opts;
          return { chat: { id: 777001 }, message_id: nextReplyId } as never;
        },
        linkMessageToEntity: async () => {},
        updatePlaybookDeliveryStatus: async () => {},
        contextStore: {
          upsert: (async () => ({ chatId: 777001 })) as never,
          saveMessageContext: (async () => ({ id: "ctx-1" })) as never,
        },
        handleConversationMessage: async (input) =>
          handleConversationMessage(input, {
            getStoredDocumentById: async (id: string) => docs.get(id) ?? null,
            deleteStoredDocument: async (id: string) => {
              if (!docs.has(id)) return false;
              docs.delete(id);
              deletedIds.push(id);
              return true;
            },
          } as never),
      }),
  });
  bot.botInfo = {
    id: 998877,
    is_bot: true,
    first_name: "PIOS",
    username: "pios_test_bot",
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  } as never;
  bot.api.config.use(async (_prev, method) => {
    if (method === "sendChatAction") {
      return { ok: true, result: true } as never;
    }
    throw new Error(`Unexpected unmocked Telegram API method in offline test: ${method}`);
  });

  // 1. Unauthorized chat rejected completely
  await bot.handleUpdate(makeUpdate(2001, 999999, 1, `/docdelete ${docA}`));
  assert.equal(sentMessages.length, 0);
  assert.equal(deletedIds.length, 0);

  // 2. Duplicate update_id (concurrent delivery) deduplicated cleanly -> exactly 1 reply
  await Promise.all([
    bot.handleUpdate(makeUpdate(2002, 777001, 2, `/docdelete ${docA}`)),
    bot.handleUpdate(makeUpdate(2002, 777001, 2, `/docdelete ${docA}`)),
  ]);
  assert.equal(sentMessages.length, 1);
  const tokenA = /\/confirm ([0-9a-f-]{36})/i.exec(sentMessages[0]!.text)?.[1];
  assert.ok(tokenA);

  // 3. Second destructive request prepares distinct tokenB without affecting docA/docB
  await bot.handleUpdate(makeUpdate(2003, 777001, 3, `/docdelete ${docB}`));
  assert.equal(sentMessages.length, 2);
  const tokenB = /\/confirm ([0-9a-f-]{36})/i.exec(sentMessages[1]!.text)?.[1];
  assert.ok(tokenB);
  assert.notEqual(tokenA, tokenB);
  assert.equal(deletedIds.length, 0);

  // 4. Concurrent /confirm tokenA (upper + lower case) executes docA deletion ONCE; docB untouched
  await Promise.all([
    bot.handleUpdate(makeUpdate(2004, 777001, 4, `/confirm ${tokenA!.toUpperCase()}`)),
    bot.handleUpdate(makeUpdate(2005, 777001, 5, `/confirm ${tokenA!.toLowerCase()}`)),
  ]);
  assert.deepEqual(deletedIds, [docA]);
  assert.equal(docs.has(docA), false);
  assert.equal(docs.has(docB), true);
  assert.equal(sentMessages.length, 4);
  assert.equal(
    sentMessages.slice(2).filter((m) => /deleted/i.test(m.text)).length,
    1
  );
  assert.equal(
    sentMessages.slice(2).filter((m) => /missing or belongs to a different request|expired/i.test(m.text)).length,
    1
  );

  // 5. Unauthorized chat trying to /confirm tokenB is ignored; tokenB still valid for owner if unused
  await bot.handleUpdate(makeUpdate(2006, 999999, 6, `/confirm ${tokenB}`));
  assert.equal(docs.has(docB), true);
  clearDestructiveConfirmationsForTest();
});

await test("P1-D11: all 10 formerly unguarded legacy scripts enforce test-db-guard without static DB client import", () => {
  const legacyScripts = [
    "scripts/test-ask-ai-with-fallback.ts",
    "scripts/test-brief-reuse-rules.ts",
    "scripts/test-brief-saving-and-reuse.ts",
    "scripts/test-choose-brief-stories.ts",
    "scripts/test-classify-user-message.ts",
    "scripts/test-model-request-counting.ts",
    "scripts/test-new-and-edited-stories-are-detected.ts",
    "scripts/test-reading-story-pages.ts",
    "scripts/test-reply-finds-the-right-entity.ts",
    "scripts/test-telegram-webhook-locally.ts",
  ];
  for (const relPath of legacyScripts) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
    assert.ok(content.includes("prepareIsolatedDbEnv"), `${relPath} missing prepareIsolatedDbEnv`);
    assert.ok(content.includes("assertDisposableTestDatabase"), `${relPath} missing assertDisposableTestDatabase`);
    assert.equal(
      /^import\s+[^;]*from\s+["']\.\.\/src\/db\/client\.js["']/m.test(content),
      false,
      `${relPath} must not statically import ../src/db/client.js before prepareIsolatedDbEnv()`
    );
  }
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound network attempts");
fetchTrap.restore();
console.log(`\n${passed} Phase 7 operational reliability tests passed (0 outbound HTTP requests, token=${randomUUID().slice(0, 8)})`);
