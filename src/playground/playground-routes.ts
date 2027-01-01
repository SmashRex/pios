import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  config,
  isGeminiConfigured,
  isOpenRouterConfigured,
  isPlaygroundEnabled,
} from "../config.js";
import { AllModelsUnavailableError, orchestrateAiRequest } from "../ai/orchestrator.js";
import { redactSensitiveText } from "../security/redact-error.js";
import {
  MODEL_REGISTRY,
  getRegisteredModel,
  isProviderConfigured,
} from "../ai/model-registry.js";
import {
  getGeminiKeyHealthSnapshots,
  getSharedQuotaPoolSummary,
} from "../ai/gemini-keys.js";
import {
  LANGUAGE_INTERPRETATION_SCHEMA_VERSION,
  arbitrateDestructiveInterpretations,
  interpretationToResolvedIntent,
  languageInterpretationSchema,
} from "../ai/language-understanding.js";
import { loadPrompt } from "../ai/load-prompt.js";
import { getRecentAiUsage } from "../ai/usage-ledger.js";
import {
  MAX_CONVERSATION_INPUT_CHARS,
  analyzeOperationalSafety,
  resolveIntentDeterministic,
} from "../intelligence/interaction/intent-resolver.js";
import type { AiProviderId, AiTask } from "../ai/ai-provider.js";

const playgroundRunSchema = z.object({
  mode: z.enum(["prompt", "intent_understanding"]).default("prompt"),
  provider: z.enum(["auto", "gemini", "openrouter"]).default("auto"),
  modelId: z.string().min(1).max(120).default("auto"),
  tier: z.enum(["routine", "heavy"]).default("routine"),
  task: z
    .enum([
      "classification",
      "conversation",
      "brief_selection",
      "article_explanation",
      "document_analysis",
      "research_synthesis",
      "structured_extraction",
    ])
    .default("conversation"),
  prompt: z.string().min(1).max(MAX_CONVERSATION_INPUT_CHARS),
  boundedContext: z.string().max(3000).optional(),
  systemInstruction: z.string().max(2000).optional(),
  expectJson: z.boolean().optional(),
  allowFallback: z.boolean().default(true),
  allowPaid: z.boolean().default(false),
  timeoutMs: z.number().int().min(1000).max(60_000).optional(),
});

function isAuthorized(request: FastifyRequest): boolean {
  if (!config.PLAYGROUND_ACCESS_TOKEN) return false;
  const header = request.headers.authorization ?? "";
  const expected = `Bearer ${config.PLAYGROUND_ACCESS_TOKEN}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function guardAccess(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!isPlaygroundEnabled) {
    void reply.code(404).send({ error: "Playground is disabled in this environment." });
    return false;
  }
  if (!config.PLAYGROUND_ACCESS_TOKEN) {
    void reply.code(503).send({ error: "Playground authentication is not configured." });
    return false;
  }
  if (!isAuthorized(request)) {
    void reply.code(401).send({ error: "Unauthorized playground access." });
    return false;
  }
  return true;
}

function parseJsonObject(text: string): unknown | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

export function buildPlaygroundCatalogue() {
  return {
    providers: [
      {
        id: "gemini",
        name: "Google Gemini",
        configured: isGeminiConfigured,
        keys: getGeminiKeyHealthSnapshots(),
        quotaPoolSummary: getSharedQuotaPoolSummary(),
      },
      {
        id: "openrouter",
        name: "OpenRouter",
        configured: isOpenRouterConfigured,
        dynamicFreeRouterEnabled: config.OPENROUTER_ALLOW_DYNAMIC_FREE_ROUTER,
      },
    ],
    models: MODEL_REGISTRY.map((model) => ({
      ...model,
      providerConfigured: isProviderConfigured(model.provider),
    })),
    policy: {
      allowPaidModels: config.AI_ALLOW_PAID_MODELS,
      allowedProviders: config.AI_ALLOWED_PROVIDERS_LIST,
      allowedModels: config.AI_ALLOWED_MODELS_LIST,
      maxDailyCostUsd: config.AI_MAX_DAILY_COST_USD,
      defaultTimeoutMs: config.AI_REQUEST_TIMEOUT_MS,
      intentSchemaVersion: LANGUAGE_INTERPRETATION_SCHEMA_VERSION,
    },
  };
}

export async function runPlaygroundRequest(rawInput: unknown) {
  const parsed = playgroundRunSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      httpStatus: 400,
      body: {
        status: "invalid_request",
        error: "Invalid playground payload",
        issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
    };
  }

  const input = parsed.data;
  const requestedProvider = input.provider;
  const requestedModel = input.modelId;
  const isStrict = input.modelId !== "auto" && !input.allowFallback;
  const preferredProvider: AiProviderId | undefined =
    input.provider !== "auto"
      ? input.provider
      : input.modelId !== "auto"
        ? getRegisteredModel(input.modelId)?.provider
        : undefined;

  let effectivePrompt = input.prompt;
  let effectiveExpectJson = Boolean(input.expectJson);
  let effectiveTask: AiTask = input.task;

  if (input.mode === "intent_understanding") {
    const loaded = await loadPrompt("language-understanding", {
      original_text: input.prompt.slice(0, MAX_CONVERSATION_INPUT_CHARS),
      bounded_context: input.boundedContext?.trim() || "none",
    });
    effectivePrompt = loaded.text;
    effectiveExpectJson = true;
    effectiveTask = "classification";
  }

  try {
    const answer = await orchestrateAiRequest(
      {
        tier: input.tier,
        task: effectiveTask,
        prompt: effectivePrompt,
        systemInstruction: input.systemInstruction,
        expectJson: effectiveExpectJson,
        timeoutMs: input.timeoutMs ?? config.AI_REQUEST_TIMEOUT_MS,
        allowPaid: input.allowPaid,
        preferredProvider,
        preferredModelId: input.modelId !== "auto" ? input.modelId : undefined,
      },
      {
        strictSingleModel: isStrict,
        recordUsage: true,
      }
    );

    let intentResult: Record<string, unknown> | null = null;
    if (input.mode === "intent_understanding") {
      const safety = analyzeOperationalSafety(input.prompt);
      const deterministic = resolveIntentDeterministic(input.prompt, { allowLlm: false });
      const rawJson = parseJsonObject(answer.text);
      const validated = rawJson ? languageInterpretationSchema.safeParse(rawJson) : null;
      if (validated && validated.success) {
        const resolved = interpretationToResolvedIntent(
          { ...validated.data, originalText: input.prompt },
          `playground:${answer.provider}/${answer.modelId}`
        );
        const arbitrated = arbitrateDestructiveInterpretations({
          deterministic,
          ai: resolved,
          originalText: input.prompt,
        });
        intentResult = {
          schemaValid: true,
          schemaVersion: LANGUAGE_INTERPRETATION_SCHEMA_VERSION,
          interpretation: validated.data,
          safetyClassification: safety,
          deterministicIntent: deterministic,
          finalBackendDecision: arbitrated,
          note: "Read-only evaluation. No database mutation or confirmation token executed.",
        };
      } else {
        intentResult = {
          schemaValid: false,
          schemaVersion: LANGUAGE_INTERPRETATION_SCHEMA_VERSION,
          validationErrors: validated && !validated.success ? validated.error.issues : ["Output was not valid JSON"],
          safetyClassification: safety,
          deterministicIntent: deterministic,
        };
      }
    }

    return {
      httpStatus: 200,
      body: {
        status: "ok",
        mode: input.mode,
        selectedProvider: requestedProvider,
        selectedModel: requestedModel,
        finalProvider: answer.provider,
        actualModelUsed: answer.modelId,
        requestedModelUsed: answer.requestedModelId,
        keySlot: answer.keySlot,
        quotaPool: answer.quotaPool,
        costTier: answer.costTier,
        latencyMs: answer.latencyMs,
        inputTokens: answer.inputTokens ?? null,
        outputTokens: answer.outputTokens ?? null,
        estimatedCostUsd: answer.estimatedCostUsd ?? null,
        timedOut: false,
        fallbackAttempts: answer.attempts,
        response: answer.text,
        intentResult,
        error: null,
      },
    };
  } catch (err) {
    const isAllUnavailable = err instanceof AllModelsUnavailableError;
    const attempts = isAllUnavailable ? err.attempts : [];
    const timedOut = attempts.some((a) => a.status === "timeout");
    return {
      httpStatus: isAllUnavailable ? 503 : 500,
      body: {
        status: timedOut ? "timeout" : isAllUnavailable ? "unavailable" : "error",
        mode: input.mode,
        selectedProvider: requestedProvider,
        selectedModel: requestedModel,
        finalProvider: null,
        actualModelUsed: null,
        requestedModelUsed: null,
        keySlot: null,
        quotaPool: null,
        costTier: null,
        latencyMs: attempts.reduce((sum, a) => sum + a.latencyMs, 0),
        inputTokens: null,
        outputTokens: null,
        estimatedCostUsd: null,
        timedOut,
        fallbackAttempts: attempts,
        response: null,
        intentResult: null,
        error: err instanceof Error ? redactSensitiveText(err, { maxLength: 250 }) : "Unknown error",
      },
    };
  }
}

const PLAYGROUND_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>PIOS Internal AI Playground</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b1020; --panel: #131a2f; --border: #253052;
      --text: #e6ecff; --muted: #9aa7c7; --accent: #5ea0ff;
      --ok: #3ad29f; --warn: #f5b942; --err: #ff6b7a;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); }
    header { padding: 16px 24px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; }
    header h1 { margin: 0; font-size: 18px; letter-spacing: 0.01em; }
    header span { font-size: 12px; color: var(--muted); }
    main { max-width: 1180px; margin: 0 auto; padding: 20px; display: grid; grid-template-columns: 380px 1fr; gap: 18px; }
    @media (max-width: 900px) { main { grid-template-columns: 1fr; } }
    .card { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
    label { display: block; font-size: 12px; color: var(--muted); margin: 10px 0 4px; }
    select, input, textarea { width: 100%; background: #0d1426; color: var(--text); border: 1px solid var(--border); border-radius: 7px; padding: 8px 10px; font-size: 13px; }
    textarea { min-height: 110px; resize: vertical; font-family: inherit; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .checks { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 10px; font-size: 12px; color: var(--muted); }
    .checks input { width: auto; margin-right: 4px; }
    button { margin-top: 14px; width: 100%; padding: 10px 14px; background: var(--accent); color: #071022; border: 0; border-radius: 7px; font-weight: 600; cursor: pointer; font-size: 14px; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 14px; }
    .metric { background: #0d1426; border: 1px solid var(--border); border-radius: 7px; padding: 8px 10px; }
    .metric .k { font-size: 11px; color: var(--muted); }
    .metric .v { font-size: 13px; font-weight: 600; margin-top: 2px; word-break: break-word; }
    pre { background: #0d1426; border: 1px solid var(--border); border-radius: 7px; padding: 12px; overflow: auto; font-size: 12px; max-height: 360px; white-space: pre-wrap; word-break: break-word; margin: 6px 0 0; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 500; }
    .ok { color: var(--ok); } .err { color: var(--err); } .warn { color: var(--warn); }
    .keys { font-size: 12px; color: var(--muted); margin-top: 12px; line-height: 1.5; }
  </style>
</head>
<body>
  <header>
    <h1>PIOS Internal AI Playground</h1>
    <span id="policyBadge">Loading catalogue…</span>
  </header>
  <main>
    <section class="card">
      <div class="row">
        <div>
          <label for="mode">Mode</label>
          <select id="mode">
            <option value="prompt">Standard Prompt</option>
            <option value="intent_understanding">Structured Intent Understanding</option>
          </select>
        </div>
        <div>
          <label for="tier">Tier</label>
          <select id="tier">
            <option value="routine">Routine</option>
            <option value="heavy">Heavy</option>
          </select>
        </div>
      </div>

      <div class="row">
        <div>
          <label for="provider">Provider</label>
          <select id="provider">
            <option value="auto">Auto (Orchestrated)</option>
            <option value="gemini">Google Gemini</option>
            <option value="openrouter">OpenRouter</option>
          </select>
        </div>
        <div>
          <label for="modelId">Model</label>
          <select id="modelId"><option value="auto">Auto (Best eligible)</option></select>
        </div>
      </div>

      <div class="row">
        <div>
          <label for="task">Task Policy</label>
          <select id="task">
            <option value="conversation">conversation</option>
            <option value="classification">classification</option>
            <option value="structured_extraction">structured_extraction</option>
            <option value="brief_selection">brief_selection</option>
            <option value="article_explanation">article_explanation</option>
            <option value="document_analysis">document_analysis</option>
            <option value="research_synthesis">research_synthesis</option>
          </select>
        </div>
        <div>
          <label for="timeoutMs">Timeout (ms)</label>
          <input id="timeoutMs" type="number" min="1000" max="60000" value="30000" />
        </div>
      </div>

      <label for="prompt">Prompt / User Message</label>
      <textarea id="prompt" placeholder="Keep reminder 1. Cancel reminder 2."></textarea>

      <label for="boundedContext">Bounded Context (optional, intent mode)</label>
      <textarea id="boundedContext" style="min-height:64px" placeholder="Active reminders: #1 Pay rent, #2 Call dentist"></textarea>

      <div class="checks">
        <label><input id="expectJson" type="checkbox" /> Expect JSON</label>
        <label><input id="allowFallback" type="checkbox" checked /> Allow Failover</label>
        <label><input id="allowPaid" type="checkbox" /> Allow Paid (if permitted)</label>
      </div>

      <button id="runBtn">Execute Live Request</button>
      <div class="keys" id="keySummary"></div>
    </section>

    <section class="card">
      <div class="metrics" id="metrics">
        <div class="metric"><div class="k">Status</div><div class="v" id="mStatus">Idle</div></div>
        <div class="metric"><div class="k">Selected</div><div class="v" id="mSelected">—</div></div>
        <div class="metric"><div class="k">Actual Provider / Model</div><div class="v" id="mActual">—</div></div>
        <div class="metric"><div class="k">Key Slot</div><div class="v" id="mKey">—</div></div>
        <div class="metric"><div class="k">Latency</div><div class="v" id="mLatency">—</div></div>
        <div class="metric"><div class="k">Tokens (in / out)</div><div class="v" id="mTokens">—</div></div>
        <div class="metric"><div class="k">Est. Cost (USD)</div><div class="v" id="mCost">—</div></div>
        <div class="metric"><div class="k">Timed Out</div><div class="v" id="mTimeout">—</div></div>
      </div>

      <label>Response</label>
      <pre id="responseBox">Run a request to inspect real model output and telemetry.</pre>

      <div id="intentSection" style="display:none">
        <label>Structured Intent &amp; Backend Safety Decision (Read-Only)</label>
        <pre id="intentBox"></pre>
      </div>

      <label>Fallback Attempts</label>
      <table>
        <thead>
          <tr><th>Provider</th><th>Requested</th><th>Actual</th><th>Key Slot</th><th>Status</th><th>Latency</th><th>Error</th></tr>
        </thead>
        <tbody id="attemptsBody"><tr><td colspan="7" style="color:var(--muted)">No attempts yet.</td></tr></tbody>
      </table>
    </section>
  </main>

  <script>
    let allModels = [];
    const el = (id) => document.getElementById(id);

    function renderModelOptions() {
      const prov = el("provider").value;
      const select = el("modelId");
      select.textContent = "";
      const autoOpt = document.createElement("option");
      autoOpt.value = "auto";
      autoOpt.textContent = "Auto (Best eligible)";
      select.appendChild(autoOpt);
      for (const m of allModels) {
        if (prov !== "auto" && m.provider !== prov) continue;
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.displayName + " [" + m.costTier + (m.providerConfigured ? "" : ", unconfigured") + "]";
        select.appendChild(opt);
      }
    }

    async function loadCatalogue() {
      const res = await fetch("/api/playground/catalogue");
      if (!res.ok) { el("policyBadge").textContent = "Catalogue error: HTTP " + res.status; return; }
      const data = await res.json();
      allModels = data.models || [];
      renderModelOptions();
      el("policyBadge").textContent =
        "Paid: " + (data.policy.allowPaidModels ? "ALLOWED" : "BLOCKED") +
        " | Daily Cap: $" + (data.policy.maxDailyCostUsd || 0).toFixed(2) +
        " | Schema: " + data.policy.intentSchemaVersion;
      if (data.policy.defaultTimeoutMs) {
        el("timeoutMs").value = String(data.policy.defaultTimeoutMs);
      }

      const gemini = data.providers.find((p) => p.id === "gemini");
      const openrouter = data.providers.find((p) => p.id === "openrouter");
      const lines = [];
      if (gemini) {
        const keyText = gemini.keys.map((k) => k.slot + ": " + (k.configured ? (k.authInvalid ? "auth_invalid" : "ready") : "missing") + " (" + k.quotaPool + ")").join(" | ");
        lines.push("Gemini keys: " + keyText);
      }
      if (openrouter) {
        lines.push("OpenRouter: " + (openrouter.configured ? "configured" : "not configured"));
      }
      el("keySummary").textContent = lines.join("  •  ");
    }

    el("provider").addEventListener("change", renderModelOptions);
    el("runBtn").addEventListener("click", async () => {
      const btn = el("runBtn");
      btn.disabled = true;
      el("mStatus").textContent = "Running…";
      el("mStatus").className = "v warn";
      try {
        const res = await fetch("/api/playground/run", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode: el("mode").value,
            provider: el("provider").value,
            modelId: el("modelId").value,
            tier: el("tier").value,
            task: el("task").value,
            prompt: el("prompt").value,
            boundedContext: el("boundedContext").value,
            expectJson: el("expectJson").checked,
            allowFallback: el("allowFallback").checked,
            allowPaid: el("allowPaid").checked,
            timeoutMs: Number(el("timeoutMs").value) || 30000,
          }),
        });
        const data = await res.json();
        el("mStatus").textContent = data.status || "error";
        el("mStatus").className = "v " + (data.status === "ok" ? "ok" : "err");
        el("mSelected").textContent = (data.selectedProvider || "?") + " / " + (data.selectedModel || "?");
        el("mActual").textContent = data.finalProvider ? data.finalProvider + " / " + data.actualModelUsed : "—";
        el("mKey").textContent = data.keySlot || "—";
        el("mLatency").textContent = typeof data.latencyMs === "number" ? data.latencyMs + " ms" : "—";
        el("mTokens").textContent = (data.inputTokens ?? "—") + " / " + (data.outputTokens ?? "—");
        el("mCost").textContent = data.estimatedCostUsd !== null && data.estimatedCostUsd !== undefined ? "$" + data.estimatedCostUsd : "n/a";
        el("mTimeout").textContent = data.timedOut ? "YES" : "NO";
        el("responseBox").textContent = data.error ? "ERROR: " + data.error : (data.response || "");

        if (data.intentResult) {
          el("intentSection").style.display = "block";
          el("intentBox").textContent = JSON.stringify(data.intentResult, null, 2);
        } else {
          el("intentSection").style.display = "none";
        }

        const tbody = el("attemptsBody");
        tbody.textContent = "";
        const attempts = data.fallbackAttempts || [];
        if (attempts.length === 0) {
          const tr = document.createElement("tr");
          const td = document.createElement("td");
          td.colSpan = 7;
          td.textContent = "No attempts recorded.";
          tr.appendChild(td);
          tbody.appendChild(tr);
        } else {
          for (const a of attempts) {
            const tr = document.createElement("tr");
            for (const val of [a.provider, a.requestedModelId, a.actualModelId || "—", a.keySlot || "—", a.status, a.latencyMs + "ms", a.error || ""]) {
              const td = document.createElement("td");
              td.textContent = String(val);
              tr.appendChild(td);
            }
            tbody.appendChild(tr);
          }
        }
      } catch (err) {
        el("mStatus").textContent = "error";
        el("mStatus").className = "v err";
        el("responseBox").textContent = "Network error: " + err.message;
      } finally {
        btn.disabled = false;
      }
    });

    loadCatalogue();
  </script>
</body>
</html>`;

export function registerPlaygroundRoutes(app: FastifyInstance): void {
  app.get("/playground", async (request, reply) => {
    if (!guardAccess(request, reply)) return;
    return reply.type("text/html; charset=utf-8").send(PLAYGROUND_HTML);
  });

  app.get("/api/playground/catalogue", async (request, reply) => {
    if (!guardAccess(request, reply)) return;
    return buildPlaygroundCatalogue();
  });

  app.post("/api/playground/run", async (request, reply) => {
    if (!guardAccess(request, reply)) return;
    const outcome = await runPlaygroundRequest(request.body);
    return reply.code(outcome.httpStatus).send(outcome.body);
  });

  app.get("/api/playground/usage", async (request, reply) => {
    if (!guardAccess(request, reply)) return;
    const query = request.query as { limit?: string };
    const limit = Number(query?.limit ?? 50);
    return getRecentAiUsage(Number.isFinite(limit) ? limit : 50);
  });
}
