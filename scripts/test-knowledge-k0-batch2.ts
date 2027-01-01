import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-knowledge-k0-batch2");

const [
  domain,
  extractMod,
  downloadMod,
  splitterMod,
  storeMod,
  formatterMod,
  convMod,
  ctxMod,
  loaderMod,
  execMod,
] = await Promise.all([
  import("../src/knowledge/domain/index.js"),
  import("../src/documents/extract-document.js"),
  import("../src/documents/download-telegram-file.js"),
  import("../src/telegram/message-splitter.js"),
  import("../src/telegram/store.js"),
  import("../src/intelligence/interaction/response-formatter.js"),
  import("../src/intelligence/interaction/conversation-service.js"),
  import("../src/intelligence/interaction/context-resolver.js"),
  import("../src/intelligence/playbooks/loader.js"),
  import("../src/intelligence/playbooks/executor.js"),
]);

import type { Context } from "grammy";
import type { ResolvedIntent } from "../src/intelligence/interaction/intent-contract.js";
import type { PlaybookExecutionRecord } from "../src/intelligence/playbooks/types.js";
import type { BlobStore } from "../src/knowledge/domain/contracts.js";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

const MB = 1024 * 1024;

await test("1. R2_STATUS is locked DISABLED and DisabledR2BlobStore refuses every operation without fallback", async () => {
  assert.equal(domain.R2_STATUS, "DISABLED_PENDING_ZERO_COST_VERIFICATION");
  const r2 = new domain.DisabledR2BlobStore();
  assert.equal(r2.backendName, "r2");
  assert.equal(r2.isEnabled(), false);

  for (const call of [
    () => r2.put({ ownerChatId: 1, key: "k", bytes: new Uint8Array([1]), contentType: "text/plain", sha256: "a".repeat(64) }),
    () => r2.get({ ownerChatId: 1, key: "k" }),
    () => r2.delete({ ownerChatId: 1, key: "k" }),
    () => r2.exists({ ownerChatId: 1, key: "k" }),
  ]) {
    await assert.rejects(call, (err: unknown) => {
      assert.ok(err instanceof domain.AdapterConfigurationError);
      assert.equal(err.adapter, "r2");
      assert.equal(err.code, "r2_disabled");
      assert.match(err.message, /DISABLED_PENDING_ZERO_COST_VERIFICATION/);
      assert.match(err.message, /No fallback provider/i);
      return true;
    });
  }
});

await test("2. resolveActiveBlobStore blocks null, disabled R2, spoofed enabled R2, and disabled local store", () => {
  assert.throws(
    () => domain.resolveActiveBlobStore(null),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "not_configured"
  );
  assert.throws(
    () => domain.resolveActiveBlobStore(new domain.DisabledR2BlobStore()),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "r2_disabled"
  );
  // Negative bypass test: even if someone supplies a spoofed R2 store reporting isEnabled()=true, resolver MUST refuse it.
  const spoofedR2: BlobStore = {
    backendName: "r2",
    isEnabled: () => true,
    put: async () => ({ key: "x", byteSize: 1, sha256: "0".repeat(64) }),
    get: async () => null,
    delete: async () => ({ deleted: false }),
    exists: async () => false,
  };
  assert.throws(
    () => domain.resolveActiveBlobStore(spoofedR2),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "r2_disabled"
  );
  const disabledLocal: BlobStore = {
    backendName: "local_dev_only",
    isEnabled: () => false,
    put: async () => ({ key: "x", byteSize: 1, sha256: "0".repeat(64) }),
    get: async () => null,
    delete: async () => ({ deleted: false }),
    exists: async () => false,
  };
  assert.throws(
    () => domain.resolveActiveBlobStore(disabledLocal),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "provider_unavailable"
  );
});

await test("3. optional adapters fail cleanly with zero external calls and satisfy replaceable contracts", async () => {
  const drive = domain.createUnconfiguredGoogleDriveStore();
  assert.equal(drive.providerName, "google_drive");
  assert.equal(drive.isConfigured(), false);
  await assert.rejects(
    () => drive.uploadOriginal({ ownerChatId: 1, filename: "a.pdf", mimeType: "application/pdf", bytes: new Uint8Array([1]), sha256: "0".repeat(64) }),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "missing_credentials"
  );
  await assert.rejects(
    () => drive.downloadOriginal({ ownerChatId: 1, externalFileId: "f1" }),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "missing_credentials"
  );
  await assert.rejects(
    () => drive.trashOriginal({ ownerChatId: 1, externalFileId: "f1" }),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "missing_credentials"
  );

  const stt = domain.createUnavailableTranscriptionAdapter("tinyasr");
  assert.equal(stt.engineName, "tinyasr");
  assert.equal(stt.isAvailable(), false);
  const tr = await stt.transcribe({ audioBytes: new Uint8Array([1]), mimeType: "audio/ogg" });
  assert.equal(tr.ok, false);
  if (!tr.ok) assert.equal(tr.unavailable, true);

  const emb = domain.createUnconfiguredEmbeddingIndex("gemini-embedding-01", 768);
  assert.equal(emb.providerName, "pgvector");
  assert.equal(emb.isConfigured(), false);
  await assert.rejects(
    () => emb.upsert({ ownerChatId: 1, targetKind: "segment", targetId: "s1", vector: [0.1] }),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "not_configured"
  );
  await assert.rejects(
    () => emb.search({ ownerChatId: 1, queryVector: [0.1], topK: 5 }),
    (err: unknown) => err instanceof domain.AdapterConfigurationError && err.code === "not_configured"
  );

  // Confirm a valid mock non-R2 BlobStore passes resolveActiveBlobStore
  const mockLocal: BlobStore = {
    backendName: "local_dev_only",
    isEnabled: () => true,
    put: async ({ key, bytes, sha256 }) => ({ key, byteSize: bytes.byteLength, sha256 }),
    get: async () => null,
    delete: async () => ({ deleted: true }),
    exists: async () => false,
  };
  assert.equal(domain.resolveActiveBlobStore(mockLocal), mockLocal);
});

await test("4. source-aware batch limits enforce exact 20 MB Telegram / 50 MB Drive / 5 files / 200 MB batch & block bypass", () => {
  // Exact 20 MB Telegram OK; 20 MB + 1 fails
  assert.equal(domain.validateBatchLimits({ fileSizesBytes: [20 * MB], source: "telegram" }).ok, true);
  const tgOver = domain.validateBatchLimits({ fileSizesBytes: [20 * MB + 1], source: "telegram" });
  assert.equal(tgOver.ok, false);
  if (!tgOver.ok) {
    assert.equal(tgOver.code, "telegram_public_download_cap_exceeded");
    assert.match(tgOver.reason, /20 MB/);
    assert.match(tgOver.reason, /Telegram/i);
  }

  // Omitted source fails closed to Telegram 20 MB
  const omitted = domain.validateBatchLimits({ fileSizesBytes: [20 * MB + 1] });
  assert.equal(omitted.ok, false);
  if (!omitted.ok) assert.equal(omitted.source, "telegram");

  // Bypass attempt: passing maxSingleFileBytes=50 MB with source='telegram' MUST still reject >20 MB
  const clampedTg = domain.validateBatchLimits({
    fileSizesBytes: [25 * MB],
    source: "telegram",
    maxSingleFileBytes: 50 * MB,
  });
  assert.equal(clampedTg.ok, false);
  if (!clampedTg.ok) assert.equal(clampedTg.code, "telegram_public_download_cap_exceeded");

  // Google Drive exact 50 MB OK; 50 MB + 1 fails
  assert.equal(domain.validateBatchLimits({ fileSizesBytes: [50 * MB], source: "google_drive" }).ok, true);
  const driveOver = domain.validateBatchLimits({ fileSizesBytes: [50 * MB + 1], source: "google_drive" });
  assert.equal(driveOver.ok, false);
  if (!driveOver.ok) {
    assert.equal(driveOver.code, "file_too_large");
    assert.match(driveOver.reason, /50 MB/);
    assert.match(driveOver.reason, /Google Drive/);
  }

  // Direct approved source also gets 50 MB and cannot exceed 50 MB via override
  const clampedDirect = domain.validateBatchLimits({
    fileSizesBytes: [55 * MB],
    source: "direct_approved",
    maxSingleFileBytes: 100 * MB,
  });
  assert.equal(clampedDirect.ok, false);
  if (!clampedDirect.ok) assert.equal(clampedDirect.code, "file_too_large");

  // Batch count & total bypass attempts clamped at 5 files and 200 MB
  assert.equal(
    domain.validateBatchLimits({ fileSizesBytes: [MB, MB, MB, MB, MB, MB], source: "google_drive", maxFilesPerBatch: 10 }).ok,
    false
  );
  assert.equal(
    domain.validateBatchLimits({
      fileSizesBytes: [50 * MB, 50 * MB, 50 * MB, 50 * MB],
      source: "google_drive",
    }).ok,
    true
  );
  const totalOver = domain.validateBatchLimits({
    fileSizesBytes: [50 * MB, 50 * MB, 50 * MB, 50 * MB, 1],
    source: "google_drive",
    maxBatchTotalBytes: 500 * MB,
  });
  assert.equal(totalOver.ok, false);
  if (!totalOver.ok) {
    assert.equal(totalOver.code, "batch_too_large");
    assert.match(totalOver.reason, /200 MB/);
  }
});

await test("5. extractDocument enforces centralized 20 MB Telegram default and 50 MB Google Drive ceiling", async () => {
  assert.equal(extractMod.MAX_TELEGRAM_DOCUMENT_BYTES, 20 * MB);
  assert.equal(extractMod.MAX_NON_TELEGRAM_DOCUMENT_BYTES, 50 * MB);
  assert.equal(extractMod.MAX_DOCUMENT_BYTES, 20 * MB);

  const overTg = Buffer.alloc(20 * MB + 1, 0x61);
  await assert.rejects(
    () => extractMod.extractDocument("big.txt", "text/plain", overTg),
    /20 MB.*Telegram incoming files/
  );
  // Google Drive allows >20 MB byte check (rejects later on MAX_EXTRACTED_CHARACTERS, NOT byte size)
  await assert.rejects(
    () => extractMod.extractDocument("big.txt", "text/plain", overTg, { source: "google_drive" }),
    /character limit/
  );

  const overDrive = Buffer.alloc(50 * MB + 1, 0x61);
  await assert.rejects(
    () => extractMod.extractDocument("huge.txt", "text/plain", overDrive, { source: "google_drive" }),
    /50 MB.*Google Drive/
  );
});

await test("6. downloadTelegramFile rejects >20 MB metadata, Content-Length, and streaming bytes without live HTTP", async () => {
  const TEST_BOT_TOKEN = "123456789:SYNTHETIC_TEST_TOKEN_0123456789abcdef";
  await assert.rejects(
    () =>
      downloadMod.downloadTelegramFile(TEST_BOT_TOKEN, "f1", async () => ({
        file_path: "documents/huge.pdf",
        file_size: 20 * MB + 1,
      })),
    /20 MB.*Telegram incoming files/
  );

  globalThis.fetch = async () =>
    new Response(new ReadableStream({ start(c) { c.close(); } }), {
      status: 200,
      headers: { "content-length": String(20 * MB + 1) },
    });
  try {
    await assert.rejects(
      () =>
        downloadMod.downloadTelegramFile(TEST_BOT_TOKEN, "f2", async () => ({
          file_path: "documents/spoof-size.pdf",
        })),
      /20 MB.*Telegram incoming files/
    );
  } finally {
    fetchTrap.reinstall();
  }

  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array(11 * MB));
          c.enqueue(new Uint8Array(10 * MB));
          c.close();
        },
      }),
      { status: 200 }
    );
  try {
    await assert.rejects(
      () =>
        downloadMod.downloadTelegramFile(TEST_BOT_TOKEN, "f3", async () => ({
          file_path: "documents/stream-over.pdf",
        })),
      /20 MB.*Telegram incoming files/
    );
  } finally {
    fetchTrap.reinstall();
  }
});

await test("7. splitTelegramMessage preserves order, HTML-escaped <=4096 length, UTF-16 surrogates, and tail content", () => {
  const short = "Hello PIOS owner!";
  assert.deepEqual(splitterMod.splitTelegramMessage(short), [short]);

  const tailMarker = "END_LOCAL_DOC_EXCERPT_MARKER_7711";
  const richParagraph = `**Section** 🚀 Analysis <tag> & "value" ${"alpha beta gamma delta ".repeat(20)}\n\n`;
  const longText = `${richParagraph.repeat(18)}**Local Evidence**\n${tailMarker}`;
  const parts = splitterMod.splitTelegramMessage(longText, { htmlMode: true });

  assert.ok(parts.length >= 3, `Expected >=3 parts, got ${parts.length}`);
  const reconstructed = parts
    .map((part, idx) => {
      const prefix = `(${idx + 1}/${parts.length})\n`;
      assert.ok(part.startsWith(prefix), `Missing part header ${prefix}`);
      assert.ok(part.length <= 4096, `Plain part ${idx + 1} exceeded 4096: ${part.length}`);
      assert.ok(
        formatterMod.toTelegramHtml(part).length <= 4096,
        `HTML part ${idx + 1} exceeded 4096`
      );
      // Verify no lone UTF-16 surrogate
      for (let i = 0; i < part.length; i += 1) {
        const code = part.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
          const next = part.charCodeAt(i + 1);
          assert.ok(next >= 0xdc00 && next <= 0xdfff, "Broken high surrogate found");
          i += 1;
        }
      }
      return part.slice(prefix.length);
    })
    .join("");

  assert.equal(reconstructed, longText, "Split/join must reproduce input with zero loss or duplication");
  assert.ok(parts[parts.length - 1]!.includes(tailMarker), "Tail evidence marker must be in final part");

  // Heavy HTML expansion stress test: 3,000 '&' chars -> 15,000 HTML chars
  const ampStress = "&".repeat(3000);
  const ampParts = splitterMod.splitTelegramMessage(ampStress, { htmlMode: true });
  assert.ok(ampParts.length >= 4);
  for (const p of ampParts) {
    assert.ok(formatterMod.toTelegramHtml(p).length <= 4096);
  }
});

await test("8. replyAndStore splits & delivers long research answer preserving localDocSection intact", async () => {
  execMod.clearMockExecutions();
  const docMarker = "LOCAL_EXCERPT_NEVER_DROPPED_8899";
  const longAiAnswer = Array.from(
    { length: 22 },
    (_, i) => `**Finding ${i + 1}**\nDetailed public research synthesis sentence number ${i + 1} covering verified citations and caveats. `.repeat(2)
  ).join("\n\n");

  const makeIntent = (overrides: Partial<ResolvedIntent> & Pick<ResolvedIntent, "intent">): ResolvedIntent => ({
    confidence: 0.95,
    topic: null,
    category: null,
    timeWindow: null,
    storyReference: null,
    documentReference: null,
    reminderReference: null,
    watchName: null,
    watchKeywords: null,
    stylePreferences: null,
    needsClarification: false,
    clarificationQuestion: null,
    recommendedPlaybookId: null,
    reason: "k0 batch2 test",
    source: "llm",
    ...overrides,
  });

  const convResult = await convMod.handleConversationMessage(
    { chatId: 4242, text: "Research quantum error correction", updateId: 8001, messageId: 201 },
    {
      contextStore: ctxMod.defaultContextStore,
      aiEnabled: true,
      interpretLanguageUnderstanding: async () => null,
      resolveIntent: async () =>
        makeIntent({
          intent: "GET_RESEARCH_INFORMATION",
          topic: "quantum error correction",
          recommendedPlaybookId: "research-methodology",
        }),
      loadPlaybook: loaderMod.loadPlaybook,
      startPlaybookExecution: async (p: Parameters<typeof execMod.startPlaybookExecution>[0]) =>
        execMod.startPlaybookExecution(p),
      finishPlaybookExecution: async (
        rec: PlaybookExecutionRecord,
        p: Parameters<typeof execMod.finishPlaybookExecution>[1]
      ) => execMod.finishPlaybookExecution(rec, p),
      searchStoredNews: async () => [],
      searchStoredDocuments: async () => [
        {
          id: "55555555-5555-4555-8555-555555555555",
          filename: "thesis-notes.txt",
          createdAt: new Date("2026-12-01T00:00:00Z"),
          excerpt: `Important local finding: ${docMarker}`,
        },
      ],
      askAi: async () => ({
        text: longAiAnswer,
        modelId: "stub",
        provider: "gemini" as const,
        keySlot: "gemini-key-1" as const,
        fallbackUsed: false,
        attempts: [],
        latencyMs: 1,
      }),
      loadPrompt: async () => ({ text: "system", id: "core-agent", version: 1 }),
      acquireIntelligence: async () => ({
        storedMatches: [],
        liveAcademic: { providerId: "arxiv", available: false, results: [], error: "offline test" },
        liveWeb: { providerId: "none", available: false, results: [], error: "offline test" },
        evidenceBasis: "stored_only" as const,
      }),
      deepInvestigateUrl: async (url: string) => ({
        url,
        extractedText: null,
        retrievalStatus: "discovered" as const,
        evidenceStatus: "title_only" as const,
        reason: "offline test",
      }),
    }
  );

  assert.ok(convResult.text.length > 4096, "Fixture should exceed Telegram single-message limit");
  assert.ok(convResult.text.includes(docMarker), "conversation-service must NOT truncate localDocSection");

  const delivered: string[] = [];
  let nextMsgId = 500;
  const fakeCtx = {
    chat: { id: 4242 },
    message: { message_id: 201 },
    reply: async (text: string) => {
      assert.ok(text.length <= 4096, `Delivered Telegram message exceeded 4096: ${text.length}`);
      delivered.push(text);
      nextMsgId += 1;
      return { chat: { id: 4242 }, message_id: nextMsgId };
    },
  } as unknown as Context;

  const firstSent = await storeMod.replyAndStore(fakeCtx, convResult.text, { disableLinkPreview: true });
  assert.ok(delivered.length >= 2, "Expected multi-part delivery");
  assert.equal(firstSent.message_id, 501, "Should return first sent message for reply-context linking");
  assert.ok(delivered.join("\n").includes(docMarker), "Delivered messages must preserve local doc excerpt");
  assert.ok(delivered[0]!.includes("(1/"), "First delivered chunk should include part label");

  // Mid-stream failure test: chunk 2 failure must throw explicit TelegramDeliveryError
  let callCount = 0;
  const failingCtx = {
    chat: { id: 4242 },
    message: { message_id: 202 },
    reply: async () => {
      callCount += 1;
      if (callCount === 2) throw new Error("Telegram 429 simulated");
      return { chat: { id: 4242 }, message_id: 900 };
    },
  } as unknown as Context;
  await assert.rejects(
    () => storeMod.replyAndStore(failingCtx, convResult.text),
    (err: unknown) =>
      err instanceof storeMod.TelegramDeliveryError && /part 2\//.test(err.message)
  );
});

await test("9. bot.ts has no hardcoded 10 MB limit or /docsearch slice(0, 3900)", () => {
  const botSrc = fs.readFileSync(path.resolve("src/telegram/bot.ts"), "utf8");
  assert.ok(!botSrc.includes("10 MB"), "bot.ts must not contain hardcoded 10 MB message");
  assert.ok(!botSrc.includes("reply.slice(0, 3900)"), "bot.ts /docsearch must not truncate before replyAndStore");
  assert.ok(botSrc.includes("MAX_TELEGRAM_DOCUMENT_BYTES"), "bot.ts must use centralized MAX_TELEGRAM_DOCUMENT_BYTES");
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} Phase K0 Batch 2 closure tests passed (0 outbound HTTP requests)`);
