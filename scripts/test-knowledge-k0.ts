import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-knowledge-k0");

const {
  DECISION_STATUSES,
  DEFAULT_KNOWLEDGE_LIMITS,
  DOCUMENT_CLASS_LABELS,
  EPISTEMIC_STATES,
  KNOWLEDGE_DOMAINS,
  KNOWLEDGE_RECORD_TYPES,
  REVIEW_LIFECYCLE_STATES,
  SENSITIVITY_LEVELS,
  SOURCE_AUTHORITY_LEVELS,
  evidenceLinkSchema,
  redactSensitiveSecretsForAi,
  resolveMaxKnowledgeSensitivity,
  resolveOutboundAiSensitivity,
  validateBatchLimits,
} = await import("../src/knowledge/domain/index.js");

const { handleConversationMessage } = await import(
  "../src/intelligence/interaction/conversation-service.js"
);
const { defaultContextStore } = await import(
  "../src/intelligence/interaction/context-resolver.js"
);
const { loadPlaybook } = await import(
  "../src/intelligence/playbooks/loader.js"
);
const { clearMockExecutions, finishPlaybookExecution, startPlaybookExecution } = await import(
  "../src/intelligence/playbooks/executor.js"
);
import type { ResolvedIntent } from "../src/intelligence/interaction/intent-contract.js";
import type { PlaybookExecutionRecord } from "../src/intelligence/playbooks/types.js";

function makeTestIntent(
  overrides: Partial<ResolvedIntent> & Pick<ResolvedIntent, "intent">
): ResolvedIntent {
  return {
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
    reason: "k0 test intent",
    source: "llm",
    ...overrides,
  };
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

await test("1. canonical K0 domain constants match 90-capability vision", () => {
  assert.equal(KNOWLEDGE_DOMAINS.length, 9);
  assert.equal(SENSITIVITY_LEVELS.length, 4);
  assert.equal(KNOWLEDGE_RECORD_TYPES.length, 21);
  assert.equal(REVIEW_LIFECYCLE_STATES.length, 11);
  assert.equal(DECISION_STATUSES.length, 6);
  assert.equal(SOURCE_AUTHORITY_LEVELS.length, 6);
  assert.equal(EPISTEMIC_STATES.length, 10);
  assert.equal(DOCUMENT_CLASS_LABELS.length, 18);
  assert.equal(DEFAULT_KNOWLEDGE_LIMITS.maxSingleFileBytes, 50 * 1024 * 1024);
  assert.equal(DEFAULT_KNOWLEDGE_LIMITS.telegramPublicDownloadCapBytes, 20 * 1024 * 1024);
  assert.equal(DEFAULT_KNOWLEDGE_LIMITS.maxFilesPerBatch, 5);
  assert.equal(DEFAULT_KNOWLEDGE_LIMITS.maxBatchTotalBytes, 200 * 1024 * 1024);
  assert.equal(DEFAULT_KNOWLEDGE_LIMITS.deletedFileRecoveryDays, 30);
  assert.equal(DEFAULT_KNOWLEDGE_LIMITS.dailyBackupRetentionCount, 7);
  assert.equal(DEFAULT_KNOWLEDGE_LIMITS.weeklyBackupRetentionCount, 4);
});

await test("2. sensitivity resolver truth table & fail-closed defaults", () => {
  assert.equal(resolveMaxKnowledgeSensitivity([]), "personal");
  assert.equal(resolveMaxKnowledgeSensitivity([null]), "personal");
  assert.equal(resolveMaxKnowledgeSensitivity(["general"]), "general");
  assert.equal(resolveMaxKnowledgeSensitivity(["general", "personal"]), "personal");
  assert.equal(resolveMaxKnowledgeSensitivity(["personal", "confidential"]), "confidential");
  assert.equal(
    resolveMaxKnowledgeSensitivity(["general", "highly_sensitive"]),
    "highly_sensitive"
  );
  // Unknown label fails closed conservatively to confidential
  assert.equal(
    resolveMaxKnowledgeSensitivity(["unknown_tier" as never]),
    "confidential"
  );

  // No docs -> preserve base sensitivity
  assert.deepEqual(resolveOutboundAiSensitivity({ baseSensitivity: "standard" }).sensitivity, "standard");
  assert.equal(resolveOutboundAiSensitivity({ baseSensitivity: "sensitive" }).sensitivity, "sensitive");
  // Unclassified stored doc -> sensitive
  const unclassified = resolveOutboundAiSensitivity({ hasStoredDocumentExcerpts: true });
  assert.equal(unclassified.sensitivity, "sensitive");
  assert.equal(unclassified.externalAiPermitted, true);
  // Explicitly general doc -> standard (unless base is sensitive)
  assert.equal(
    resolveOutboundAiSensitivity({
      baseSensitivity: "standard",
      includedDocumentSensitivities: ["general"],
    }).sensitivity,
    "standard"
  );
  assert.equal(
    resolveOutboundAiSensitivity({
      baseSensitivity: "sensitive",
      includedDocumentSensitivities: ["general"],
    }).sensitivity,
    "sensitive"
  );
  // highly_sensitive -> NEVER allowed externally
  const hs = resolveOutboundAiSensitivity({
    includedDocumentSensitivities: ["general", "highly_sensitive"],
  });
  assert.equal(hs.externalAiPermitted, false);
  assert.equal(hs.sensitivity, "sensitive");
});

await test("3. secret redaction strips keys, bot tokens, Bearer headers & DB URLs", () => {
  const sample = [
    "gKey=AIzaSyTESTKEY12345678901234567890",
    "orKey=sk-or-v1-abcdefghijklmnopqrstuvwxyz123456",
    "oaiKey=sk-abcdefghijklmnopqrstuvwxyz123456",
    "resend=re_1234567890abcdefghij",
    "tg=123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789",
    "hdr=Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test",
    "db=postgresql://user:pass@host.neon.tech/neondb?sslmode=require",
  ].join("\n");
  const redacted = redactSensitiveSecretsForAi(sample);
  assert.ok(!redacted.includes("AIzaSyTESTKEY"));
  assert.ok(!redacted.includes("sk-or-v1-"));
  assert.ok(!redacted.includes("sk-abcdefghijklmnopqrstuvwxyz"));
  assert.ok(!redacted.includes("re_1234567890"));
  assert.ok(!redacted.includes("123456789:ABCDEFGHIJ"));
  assert.ok(!redacted.includes("eyJhbGciOiJIUzI1NiIs"));
  assert.ok(!redacted.includes("postgresql://user:pass"));
  assert.ok(redacted.includes("[REDACTED_API_KEY]"));
  assert.ok(redacted.includes("[REDACTED_BOT_TOKEN]"));
  assert.ok(redacted.includes("[REDACTED_TOKEN]"));
  assert.ok(redacted.includes("[REDACTED_DATABASE_URL]"));
});

await test("4. evidenceLinkSchema requires at least one concrete source pointer", () => {
  const base = {
    id: "11111111-1111-4111-8111-111111111111",
    ownerChatId: 4242,
    targetKind: "knowledge_record" as const,
    targetId: "rec-1",
    stance: "supports" as const,
  };
  assert.equal(
    evidenceLinkSchema.safeParse({ ...base, evidenceKind: "document_segment" }).success,
    false
  );
  assert.equal(
    evidenceLinkSchema.safeParse({
      ...base,
      evidenceKind: "document_segment",
      segmentId: "22222222-2222-4222-8222-222222222222",
      pageNumber: 3,
    }).success,
    true
  );
  assert.equal(
    evidenceLinkSchema.safeParse({
      ...base,
      evidenceKind: "owner_assertion",
    }).success,
    true
  );
});

await test("5. validateBatchLimits enforces 20 MB Telegram / 50 MB other sources / 5 files / 200 MB batch", () => {
  const mb = 1024 * 1024;
  assert.equal(validateBatchLimits({ fileSizesBytes: [] }).ok, false);
  assert.equal(
    validateBatchLimits({ fileSizesBytes: [mb, mb, mb, mb, mb] }).ok,
    true
  );
  assert.equal(
    validateBatchLimits({ fileSizesBytes: [mb, mb, mb, mb, mb, mb] }).ok,
    false
  );
  assert.equal(validateBatchLimits({ fileSizesBytes: [0] }).ok, false);
  assert.equal(validateBatchLimits({ fileSizesBytes: [-10] }).ok, false);
  assert.equal(validateBatchLimits({ fileSizesBytes: [Number.NaN] }).ok, false);

  // Telegram incoming files strictly capped at 20 MB (cannot be bypassed)
  assert.equal(
    validateBatchLimits({ fileSizesBytes: [20 * mb], source: "telegram" }).ok,
    true
  );
  const tgOver = validateBatchLimits({
    fileSizesBytes: [20 * mb + 1],
    source: "telegram",
    maxSingleFileBytes: 50 * mb, // bypass attempt must be clamped to 20 MB
  });
  assert.equal(tgOver.ok, false);
  if (!tgOver.ok) assert.equal(tgOver.code, "telegram_public_download_cap_exceeded");

  // Google Drive & other approved sources allow up to 50 MB per file, max 200 MB combined
  assert.equal(
    validateBatchLimits({ fileSizesBytes: [50 * mb, 50 * mb, 50 * mb, 50 * mb], source: "google_drive" }).ok,
    true
  );
  const batchOver = validateBatchLimits({
    fileSizesBytes: [50 * mb, 50 * mb, 50 * mb, 50 * mb, 1],
    source: "google_drive",
  });
  assert.equal(batchOver.ok, false);
  if (!batchOver.ok) assert.equal(batchOver.code, "batch_too_large");

  const singleOver = validateBatchLimits({
    fileSizesBytes: [50 * mb + 1],
    source: "google_drive",
  });
  assert.equal(singleOver.ok, false);
  if (!singleOver.ok) assert.equal(singleOver.code, "file_too_large");
});

await test("6. G-02 regression: summarizeDocumentPassages passes sensitivity='sensitive', redacts secrets & fails closed locally", async () => {
  clearMockExecutions();
  const aiCalls: Array<{ sensitivity?: string; task?: string; tier?: string; prompt: string }> = [];
  const docId = "33333333-3333-4333-8333-333333333333";
  const secretExcerpt = "Confidential contract clause; leaked key AIzaSySECRETKEY999999999999999999";

  const result = await handleConversationMessage(
    {
      chatId: 4242,
      text: "Summarize contract.pdf",
      updateId: 7001,
      messageId: 101,
    },
    {
      contextStore: defaultContextStore,
      aiEnabled: true,
      interpretLanguageUnderstanding: async () => null,
      resolveIntent: async () =>
        makeTestIntent({
          intent: "SEARCH_DOCUMENTS",
          topic: "contract.pdf",
          documentReference: {
            documentId: docId,
            query: "contract.pdf",
            position: null,
            refersToPrevious: false,
          },
        }),
      loadPlaybook,
      startPlaybookExecution: async (p: Parameters<typeof startPlaybookExecution>[0]) =>
        startPlaybookExecution(p),
      finishPlaybookExecution: async (
        rec: PlaybookExecutionRecord,
        p: Parameters<typeof finishPlaybookExecution>[1]
      ) => finishPlaybookExecution(rec, p),
      getStoredDocumentById: async () => ({
        id: docId,
        filename: "contract.pdf",
        contentType: "application/pdf",
        sizeBytes: 1234,
        sha256: "a".repeat(64),
        pageCount: 2,
        textChars: secretExcerpt.length,
        createdAt: new Date("2026-12-01T00:00:00Z"),
      }),
      getStoredDocumentWithTextById: async () => ({
        id: docId,
        filename: "contract.pdf",
        contentType: "application/pdf",
        sizeBytes: 1234,
        sha256: "a".repeat(64),
        pageCount: 2,
        textChars: secretExcerpt.length,
        createdAt: new Date("2026-12-01T00:00:00Z"),
        extractedText: secretExcerpt,
      }),
      searchStoredDocuments: async () => [
        {
          id: docId,
          filename: "contract.pdf",
          contentType: "application/pdf",
          sizeBytes: 1234,
          pageCount: 2,
          createdAt: new Date("2026-12-01T00:00:00Z"),
          excerpt: secretExcerpt,
        },
      ],
      searchWithinDocument: () => [secretExcerpt],
      searchStoredNews: async () => [],
      askAi: async (req) => {
        aiCalls.push({
          sensitivity: req.sensitivity,
          task: req.task,
          tier: req.tier,
          prompt: req.prompt,
        });
        // Simulate privacy block (zero verified_no_train models configured)
        throw new Error("No model satisfies privacy requirement");
      },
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

  // At least one summarization call must have run with sensitivity='sensitive' + redacted prompt
  const docCall = aiCalls.find((c) => c.task === "document_analysis");
  assert.ok(docCall, "Expected document_analysis AI call");
  assert.equal(docCall.sensitivity, "sensitive");
  assert.equal(docCall.tier, "heavy");
  assert.ok(!docCall.prompt.includes("AIzaSySECRETKEY"), "Secret must be redacted before AI egress");
  assert.ok(result.text.includes("verified no-train model"), "Should explain privacy fallback honestly");
  assert.ok(result.text.includes("contract.pdf"), "Should still return local excerpt");
});

await test("7. G-02 regression: GET_RESEARCH_INFORMATION withholds stored document excerpts from standard AI prompts", async () => {
  clearMockExecutions();
  const aiCalls: Array<{ sensitivity?: string; prompt: string }> = [];
  const docMarker = "PRIVATE_SALARY_EXPECTATION_99887766";

  const result = await handleConversationMessage(
    {
      chatId: 4242,
      text: "Research quantum error correction using my notes and recent news",
      updateId: 7002,
      messageId: 102,
    },
    {
      contextStore: defaultContextStore,
      aiEnabled: true,
      interpretLanguageUnderstanding: async () => null,
      resolveIntent: async () =>
        makeTestIntent({
          intent: "GET_RESEARCH_INFORMATION",
          topic: "quantum error correction",
          recommendedPlaybookId: "research-methodology",
        }),
      loadPlaybook,
      startPlaybookExecution: async (p: Parameters<typeof startPlaybookExecution>[0]) =>
        startPlaybookExecution(p),
      finishPlaybookExecution: async (
        rec: PlaybookExecutionRecord,
        p: Parameters<typeof finishPlaybookExecution>[1]
      ) => finishPlaybookExecution(rec, p),
      searchStoredNews: async () => [],
      searchStoredDocuments: async () => [
        {
          id: "44444444-4444-4444-8444-444444444444",
          filename: "private-notes.txt",
          contentType: "text/plain",
          sizeBytes: 512,
          pageCount: null,
          createdAt: new Date("2026-12-01T00:00:00Z"),
          excerpt: `Personal note containing ${docMarker}`,
        },
      ],
      askAi: async (req) => {
        aiCalls.push({ sensitivity: req.sensitivity, prompt: req.prompt });
        return {
          text: "Public research synthesis summary.",
          modelId: "stub",
          provider: "gemini" as const,
          keySlot: "gemini-key-1" as const,
          fallbackUsed: false,
          attempts: [],
          latencyMs: 1,
        };
      },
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

  assert.ok(aiCalls.length >= 1, "Expected at least one AI synthesis call");
  for (const call of aiCalls) {
    assert.ok(
      !call.prompt.includes(docMarker),
      "Stored document excerpt MUST NOT be sent in standard outbound AI prompt"
    );
  }
  assert.ok(
    result.text.includes("withheld from external AI for privacy"),
    `Reply must disclose local-only document matches. Got: ${result.text}`
  );
  assert.ok(result.text.includes(docMarker), "Owner must still see local match in Telegram reply");
});

await test("8. bot.ts has exactly one bot.catch() handler with token redaction", () => {
  const botSrc = fs.readFileSync(path.resolve("src/telegram/bot.ts"), "utf8");
  const matches = botSrc.match(/bot\.catch\(/g) ?? [];
  assert.equal(matches.length, 1, `Expected 1 bot.catch(), found ${matches.length}`);
  assert.ok(
    /bot\.catch\([\s\S]*?redactSensitiveText\(description,\s*\{[\s\S]*?knownSecrets:\s*\[deps\.token\]/.test(
      botSrc
    ),
    "bot.catch must redact token-like strings via centralized redactSensitiveText"
  );
  assert.ok(botSrc.includes("409 polling conflict"), "Primary 409 polling guidance must be preserved");
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound HTTP requests");
fetchTrap.restore();
console.log(`\n${passed} Phase K0 hardening & domain contract tests passed (0 outbound HTTP requests)`);
