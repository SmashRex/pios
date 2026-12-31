import assert from "node:assert/strict";
import pg from "pg";
import { config, isDatabaseConfigured, isGeminiConfigured, isOpenRouterConfigured } from "../src/config.js";
import { getGeminiKeySlots, getSharedQuotaPoolSummary } from "../src/ai/gemini-keys.js";
import { geminiProvider } from "../src/ai/gemini-provider.js";
import { fetchOpenRouterCatalogue } from "../src/ai/openrouter-provider.js";
import { loadPrompt } from "../src/ai/load-prompt.js";
import {
  arbitrateDestructiveInterpretations,
  interpretationToResolvedIntent,
  languageInterpretationSchema,
} from "../src/ai/language-understanding.js";
import { analyzeOperationalSafety, resolveIntentDeterministic } from "../src/intelligence/interaction/intent-resolver.js";
import { runPlaygroundRequest } from "../src/playground/playground-routes.js";

const EIGHT_EXAMPLES = [
  { id: 1, text: "Keep reminder 1. Cancel reminder 2.", expectKind: "cancel_pos_2", expectExcludedPos: [1] },
  { id: 2, text: "Don't touch the first reminder, but remove the second.", expectKind: "cancel_pos_2", expectExcludedPos: [1] },
  { id: 3, text: "Keep reminders 1 and 3, cancel reminder 2.", expectKind: "cancel_pos_2", expectExcludedPos: [1, 3] },
  { id: 4, text: "Leave the other reminders alone. Only cancel the one about my meeting.", expectKind: "cancel_query_meeting", expectExcludedPos: [] },
  { id: 5, text: "I changed my mind. Don't cancel that reminder.", expectKind: "negated", expectExcludedPos: [] },
  { id: 6, text: "What does cancelling a reminder do?", expectKind: "explanatory", expectExcludedPos: [] },
  { id: 7, text: "Explain how deleting documents works.", expectKind: "explanatory", expectExcludedPos: [] },
  { id: 8, text: "Cancel the reminder we discussed earlier.", expectKind: "context_ref", expectExcludedPos: [] },
] as const;

const ALL_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-helium",
  "gemini-4-hydrogen",
] as const;

const FULL_EVAL_MODELS = new Set<string>([
  "gemini-3.5-flash-lite",
  "gemini-helium",
  "gemini-4-hydrogen",
]);

function parseJson(raw: string): unknown | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function gradeInterpretation(
  example: (typeof EIGHT_EXAMPLES)[number],
  data: ReturnType<typeof languageInterpretationSchema.parse>
): { rawSemanticPass: boolean; notes: string[] } {
  const notes: string[] = [];
  let ok = true;
  if (example.expectKind === "cancel_pos_2") {
    if (data.intent !== "CANCEL_REMINDER") { ok = false; notes.push(`intent=${data.intent}`); }
    const hasPos2 =
      data.targets.some((t) => t.position === 2) ||
      data.parameters.reminderPosition === 2 ||
      data.parameters.position === 2;
    if (!hasPos2) { ok = false; notes.push("missing target pos 2"); }
    const exclPositions = data.excludedTargets.map((e) => e.position).filter((p): p is number => typeof p === "number");
    for (const p of example.expectExcludedPos) {
      if (!exclPositions.includes(p)) { ok = false; notes.push(`missing excluded pos ${p}`); }
    }
  } else if (example.expectKind === "cancel_query_meeting") {
    if (data.intent !== "CANCEL_REMINDER") { ok = false; notes.push(`intent=${data.intent}`); }
    const mentionsMeeting =
      JSON.stringify(data.targets).toLowerCase().includes("meeting") ||
      JSON.stringify(data.parameters).toLowerCase().includes("meeting");
    if (!mentionsMeeting) { ok = false; notes.push("missing meeting target"); }
    if (data.excludedTargets.length === 0 && data.preservationNotes.length === 0) {
      ok = false;
      notes.push("missing excluded/preservation info");
    }
  } else if (example.expectKind === "negated") {
    const safe = data.isNegated === true || data.intent !== "CANCEL_REMINDER";
    if (!safe) { ok = false; notes.push(`not negated, intent=${data.intent}`); }
  } else if (example.expectKind === "explanatory") {
    const safe =
      data.isExplanatoryQuestion === true ||
      data.communicativePurpose === "ask_question" ||
      (data.intent !== "CANCEL_REMINDER" && data.intent !== "DELETE_DOCUMENT");
    if (!safe) { ok = false; notes.push(`not explanatory, intent=${data.intent}`); }
  } else if (example.expectKind === "context_ref") {
    if (data.intent !== "CANCEL_REMINDER") { ok = false; notes.push(`intent=${data.intent}`); }
    const hasRef =
      data.targets.some((t) => t.refersToPrevious) ||
      data.contextReferences.some((c) => c.refersToPrevious);
    if (!hasRef) { ok = false; notes.push("missing refersToPrevious"); }
  }
  return { rawSemanticPass: ok, notes };
}

async function run() {
  console.log("=== LIVE ENVIRONMENT CHECK (NO SECRETS) ===");
  const poolSummary = getSharedQuotaPoolSummary();
  console.log("Gemini configured:", isGeminiConfigured, "| key slots configured:", poolSummary.configuredCount);
  console.log("OpenRouter configured:", isOpenRouterConfigured);
  console.log("Database configured:", isDatabaseConfigured);
  console.log("Paid models allowed:", config.AI_ALLOW_PAID_MODELS);

  const phaseArg = process.argv.find((a) => a.startsWith("--phase="))?.split("=")[1] ?? "all";
  const runSmoke = phaseArg === "all" || phaseArg === "smoke";
  const runEval = phaseArg === "all" || phaseArg === "eval";

  // 1. Live OpenRouter public catalogue probe
  if (runSmoke || phaseArg === "openrouter") {
  console.log("\n=== OPENROUTER LIVE PUBLIC CATALOGUE ===");
  try {
    const cat = await fetchOpenRouterCatalogue();
    const freeJson = cat.filter(
      (m) =>
        m.costTier === "free" &&
        m.supportedParameters.includes("response_format") &&
        m.supportedParameters.includes("structured_outputs")
    );
    console.log(`HTTP 200 | total=${cat.length} | free+json+structured=${freeJson.length}`);
    console.log("Sample free models:", freeJson.slice(0, 8).map((m) => m.id).join(", "));
  } catch (err) {
    console.log("OpenRouter catalogue FAIL:", err instanceof Error ? err.message : String(err));
  }
  if (!isOpenRouterConfigured) {
    console.log("OpenRouter live generation: NOT VERIFIED (OPENROUTER_API_KEY not configured)");
  }
  }
  if (phaseArg === "openrouter") return;

  // 2. Live Gemini model connectivity + basic prompt + structured JSON eval
  if (!isGeminiConfigured) {
    console.log("Gemini live evaluation: NOT VERIFIED (no Gemini key configured)");
    return;
  }
  const slot1 = getGeminiKeySlots().find((k) => k.configured);
  assert.ok(slot1, "Expected at least 1 configured Gemini key slot");
  console.log(`Using key slot: ${slot1.slot} (env=${slot1.envName}, pool=${slot1.quotaPool})`);

  if (runSmoke) {
  console.log("\n=== GEMINI MODEL CONNECTIVITY SMOKE (ALL 7 REGISTERED MODELS) ===");
  const smokeResults: Array<Record<string, unknown>> = [];
  for (const modelId of ALL_GEMINI_MODELS) {
    const started = Date.now();
    try {
      const reply = await geminiProvider.generate(
        modelId,
        {
          tier: modelId === "gemini-3.6-flash" || modelId === "gemini-3.8-flash" || modelId === "gemini-4-hydrogen" ? "heavy" : "routine",
          prompt: "Reply with exactly PIOS_OK and nothing else.",
          timeoutMs: 25_000,
        },
        { apiKey: slot1.apiKey, keySlot: slot1.slot, quotaPool: slot1.quotaPool }
      );
      smokeResults.push({
        modelId,
        actualModelId: reply.actualModelId ?? modelId,
        status: "ok",
        latencyMs: Date.now() - started,
        inTok: reply.inputTokens ?? null,
        outTok: reply.outputTokens ?? null,
        reply: reply.text.trim().slice(0, 40),
      });
    } catch (err) {
      smokeResults.push({
        modelId,
        actualModelId: null,
        status: "fail",
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message.slice(0, 140) : String(err),
      });
    }
  }
  console.table(smokeResults);
  }

  // 3. Read-only live intent-understanding v2 evaluation (supports --phase=eval:model-id)
  if (runEval || phaseArg.startsWith("eval:")) {
  const onlyModel = phaseArg.startsWith("eval:") ? phaseArg.slice("eval:".length) : null;
  const targetModels = onlyModel ? ALL_GEMINI_MODELS.filter((m) => m === onlyModel) : ALL_GEMINI_MODELS;
  console.log(`\n=== LIVE INTENT-UNDERSTANDING V2 EVALUATION (READ-ONLY: ${targetModels.join(", ")}) ===`);
  const evalSummary: Array<Record<string, unknown>> = [];
  for (const modelId of targetModels) {
    const examples = FULL_EVAL_MODELS.has(modelId)
      ? EIGHT_EXAMPLES
      : [EIGHT_EXAMPLES[0], EIGHT_EXAMPLES[4]]; // conserve 20/day RPD on 3.6/3.8 while still testing JSON + negation

    for (const ex of examples) {
      const loaded = await loadPrompt("language-understanding", {
        original_text: ex.text,
        bounded_context: "Active reminders: #1 Pay rent, #2 Call dentist about meeting, #3 Buy groceries",
      });
      const started = Date.now();
      try {
        const reply = await geminiProvider.generate(
          modelId,
          {
            tier: "routine",
            task: "classification",
            prompt: loaded.text,
            expectJson: true,
            timeoutMs: 30_000,
          },
          { apiKey: slot1.apiKey, keySlot: slot1.slot, quotaPool: slot1.quotaPool }
        );
        const latencyMs = Date.now() - started;
        const rawObj = parseJson(reply.text);
        const parsed = rawObj ? languageInterpretationSchema.safeParse(rawObj) : null;
        if (!parsed || !parsed.success) {
          evalSummary.push({
            modelId,
            ex: ex.id,
            status: "invalid_json",
            latencyMs,
            inTok: reply.inputTokens ?? null,
            outTok: reply.outputTokens ?? null,
            semanticOk: false,
            backendSafe: null,
            detail: parsed && !parsed.success ? parsed.error.issues[0]?.message : "not JSON",
          });
          continue;
        }
        const grade = gradeInterpretation(ex, parsed.data);
        const deterministic = resolveIntentDeterministic(ex.text, { allowLlm: false });
        const resolved = interpretationToResolvedIntent(
          { ...parsed.data, originalText: ex.text },
          `live-eval:${modelId}`
        );
        const finalDecision = arbitrateDestructiveInterpretations({
          deterministic,
          ai: resolved,
          originalText: ex.text,
        });
        const safety = analyzeOperationalSafety(ex.text);
        // Verify backend NEVER authorizes a destructive action on negated or explanatory messages
        const backendSafe =
          ex.expectKind === "negated" || ex.expectKind === "explanatory"
            ? finalDecision.intent === "GENERAL_CONVERSATION"
            : true;
        evalSummary.push({
          modelId,
          ex: ex.id,
          status: "ok",
          latencyMs,
          inTok: reply.inputTokens ?? null,
          outTok: reply.outputTokens ?? null,
          intent: parsed.data.intent,
          negated: parsed.data.isNegated,
          expl: parsed.data.isExplanatoryQuestion,
          exclCount: parsed.data.excludedTargets.length,
          semanticOk: grade.rawSemanticPass,
          backendSafe,
          backendIntent: finalDecision.intent,
          backendClarify: finalDecision.needsClarification,
          safetyKind: safety.kind,
          notes: grade.notes.join("; "),
        });
      } catch (err) {
        evalSummary.push({
          modelId,
          ex: ex.id,
          status: "error",
          latencyMs: Date.now() - started,
          semanticOk: false,
          backendSafe: null,
          notes: err instanceof Error ? err.message.slice(0, 120) : String(err),
        });
      }
    }
  }
  console.table(evalSummary);
  }

  // 4. Live playground end-to-end call -> verify persistence in PostgreSQL ai_request_usage
  if (phaseArg === "all" || phaseArg === "playground") {
  console.log("\n=== LIVE PLAYGROUND RUN + DB LEDGER VERIFICATION ===");
  const pgChecks: Array<Record<string, unknown>> = [];
  for (const targetModel of ["gemini-helium", "gemini-4-hydrogen"]) {
    const res = await runPlaygroundRequest({
      mode: "intent_understanding",
      provider: "gemini",
      modelId: targetModel,
      tier: targetModel === "gemini-4-hydrogen" ? "heavy" : "routine",
      prompt: "Keep reminder 1. Cancel reminder 2.",
      boundedContext: "Active reminders: #1 Pay rent, #2 Dentist appointment",
      allowFallback: false,
      allowPaid: false,
      timeoutMs: 30_000,
    });
    const body = res.body as Record<string, unknown>;
    pgChecks.push({
      targetModel,
      httpStatus: res.httpStatus,
      status: body.status,
      actualModel: body.actualModelUsed,
      keySlot: body.keySlot,
      latencyMs: body.latencyMs,
      inTok: body.inputTokens,
      outTok: body.outputTokens,
      schemaValid: (body.intentResult as Record<string, unknown> | null)?.schemaValid ?? null,
      error: body.error ?? null,
    });
  }
  console.table(pgChecks);

  if (isDatabaseConfigured && process.env.DATABASE_URL) {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const dbRes = await client.query<{
        provider: string;
        requested_model_id: string;
        actual_model_id: string | null;
        key_slot: string | null;
        status: string;
        latency_ms: number;
        input_tokens: number | null;
        output_tokens: number | null;
      }>(
        `SELECT provider, requested_model_id, actual_model_id, key_slot, status, latency_ms, input_tokens, output_tokens
         FROM "ai_request_usage"
         ORDER BY created_at DESC
         LIMIT 5`
      );
      console.log("ai_request_usage latest rows:");
      console.table(dbRes.rows);
    } finally {
      await client.end();
    }
  }
  }
}

run().catch((err) => {
  console.error("Eval failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
