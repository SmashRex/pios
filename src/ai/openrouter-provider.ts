import { config } from "../config.js";
import {
  ModelAuthError,
  ModelQuotaExhaustedError,
  ModelRateLimitedError,
  ModelUnavailableError,
  PaidModelBlockedError,
  parseRetryAfterMs,
  type AiProvider,
  type ProviderCallContext,
} from "./ai-provider.js";
import {
  estimateCostUsd,
  getRegisteredModel,
  isOpenRouterVerifiedFree,
  isPrivacyEligible,
} from "./model-registry.js";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const RETRY_DELAY_MS = 1_500;
const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type OpenRouterResponse = {
  id?: string;
  model?: string;
  error?: { code?: number | string; message?: string; metadata?: Record<string, unknown> };
  choices?: Array<{
    finish_reason?: string | null;
    message?: { content?: string | Array<{ type?: string; text?: string }> | null };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    cost?: number;
  };
};

export type OpenRouterLiveModel = {
  id: string;
  name: string;
  contextLength: number | null;
  promptPrice: string | null;
  completionPrice: string | null;
  costTier: "free" | "paid" | "unknown";
  supportedParameters: string[];
};

function resolveTimeoutMs(timeoutMs?: number): number {
  if (typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    return Math.floor(timeoutMs);
  }
  return config.AI_REQUEST_TIMEOUT_MS;
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String((err as { name?: unknown }).name ?? "") : "";
  const message = "message" in err ? String((err as { message?: unknown }).message ?? "") : "";
  return (
    name === "TimeoutError" ||
    name === "AbortError" ||
    /\b(?:aborted due to timeout|timed out|timeout)\b/i.test(message)
  );
}

function sanitize(message: string, apiKey: string): string {
  let clean = message
    .replace(/sk-or-[0-9A-Za-z._-]+/g, "[REDACTED]")
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, "Bearer [REDACTED]");
  if (apiKey) {
    clean = clean.split(apiKey).join("[REDACTED]");
  }
  return clean;
}

function parseOpenRouterRetryMs(headers: Headers | undefined, nowMs = Date.now()): number | null {
  const retryAfter = parseRetryAfterMs(headers?.get?.("retry-after"), nowMs);
  if (retryAfter !== null) return retryAfter;

  const resetRaw = headers?.get?.("x-ratelimit-reset")?.trim();
  if (!resetRaw || !/^\d+(?:\.\d+)?$/.test(resetRaw)) return null;
  const num = Number(resetRaw);
  if (!Number.isFinite(num) || num <= 0) return null;

  let deltaMs: number;
  if (num > 1_000_000_000_000) {
    // Epoch milliseconds
    deltaMs = num - nowMs;
  } else if (num > 1_000_000_000) {
    // Epoch seconds
    deltaMs = num * 1000 - nowMs;
  } else {
    // Delta seconds
    deltaMs = num * 1000;
  }
  if (deltaMs <= 0) return null;
  return Math.min(MAX_RETRY_DELAY_MS, Math.max(1000, Math.round(deltaMs)));
}

function extractRawMetadataDetail(raw: unknown): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        return extractRawMetadataDetail(parsed) || trimmed;
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const nestedErr = obj.error && typeof obj.error === "object" ? (obj.error as Record<string, unknown>) : null;
    const msg =
      (typeof nestedErr?.message === "string" && nestedErr.message) ||
      (typeof obj.message === "string" && obj.message) ||
      (typeof obj.detail === "string" && obj.detail) ||
      (typeof nestedErr?.status === "string" && nestedErr.status) ||
      "";
    if (msg) return msg.trim();
    try {
      return JSON.stringify(obj);
    } catch {
      return "";
    }
  }
  return "";
}

function formatOpenRouterError(
  body: OpenRouterResponse,
  apiKey: string
): { detail: string; isDailyOrQuota: boolean } {
  const baseMsg = sanitize((body.error?.message ?? "").trim(), apiKey);
  const metadata = body.error?.metadata;
  const providerName =
    metadata && typeof metadata.provider_name === "string" ? sanitize(metadata.provider_name.trim(), apiKey) : "";
  const rawDetail = metadata ? sanitize(extractRawMetadataDetail(metadata.raw), apiKey) : "";

  const parts: string[] = [];
  if (baseMsg) parts.push(baseMsg);
  if (providerName) parts.push(`[provider=${providerName}]`);
  if (rawDetail && rawDetail.toLowerCase() !== baseMsg.toLowerCase()) {
    parts.push(rawDetail);
  }

  const combined = parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 320);
  const searchSpace = `${baseMsg} ${rawDetail}`;
  const isDailyOrQuota =
    /per\s*day|daily|free-models-per-day|insufficient\s+credits|payment\s+required|exceeded\s+your\s+current\s+quota|\bquota\b/i.test(
      searchSpace
    );
  return { detail: combined, isDailyOrQuota };
}

function extractContent(content: string | Array<{ type?: string; text?: string }> | null | undefined): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => typeof part?.text === "string")
      .map((part) => part.text ?? "")
      .join("");
  }
  return "";
}

/**
 * Fetches the public OpenRouter model catalogue (no API key required) for
 * capability/pricing verification without inventing model IDs or prices.
 */
export async function fetchOpenRouterCatalogue(timeoutMs = 10_000): Promise<OpenRouterLiveModel[]> {
  const res = await fetch(`${OPENROUTER_BASE_URL}/models`, {
    method: "GET",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(resolveTimeoutMs(timeoutMs)),
  });
  if (!res.ok) {
    throw new Error(`OpenRouter catalogue HTTP ${res.status}`);
  }
  let body: {
    data?: Array<{
      id?: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string; completion?: string };
      supported_parameters?: string[];
    }>;
  };
  try {
    body = (await res.json()) as typeof body;
  } catch (err) {
    if (isTimeoutError(err)) {
      throw new ModelUnavailableError(
        `OpenRouter catalogue timeout while reading response after ${resolveTimeoutMs(timeoutMs)}ms`,
        true,
        { timedOut: true }
      );
    }
    throw err;
  }
  return (body.data ?? [])
    .filter((entry): entry is NonNullable<typeof entry> & { id: string } => typeof entry.id === "string" && entry.id.length > 0)
    .map((entry) => {
      const pRaw = entry.pricing?.prompt;
      const cRaw = entry.pricing?.completion;
      const pNum = pRaw !== undefined ? Number(pRaw) : Number.NaN;
      const cNum = cRaw !== undefined ? Number(cRaw) : Number.NaN;
      let costTier: "free" | "paid" | "unknown" = "unknown";
      if (Number.isFinite(pNum) && Number.isFinite(cNum)) {
        costTier = pNum === 0 && cNum === 0 ? "free" : "paid";
      }
      return {
        id: entry.id,
        name: entry.name ?? entry.id,
        contextLength: typeof entry.context_length === "number" ? entry.context_length : null,
        promptPrice: pRaw ?? null,
        completionPrice: cRaw ?? null,
        costTier,
        supportedParameters: Array.isArray(entry.supported_parameters) ? entry.supported_parameters : [],
      };
    });
}

export const openRouterProvider: AiProvider = {
  name: "openrouter",

  async generate(modelId, request, context: ProviderCallContext = {}) {
    const apiKey = context.apiKey ?? config.OPENROUTER_API_KEY;
    if (!apiKey) {
      throw new ModelAuthError("OPENROUTER_API_KEY is not configured", 401);
    }

    const meta = getRegisteredModel(modelId);
    // ABSOLUTE FREE-ONLY POLICY: OpenRouter may NEVER call a paid or unverified model.
    // A ":free" suffix alone is NEVER trusted; pricing must be verified prompt=0 & completion=0.
    // AI_ALLOW_PAID_MODELS, allowPaid, and AI_MAX_DAILY_COST_USD cannot override this rule.
    if (!meta || !isOpenRouterVerifiedFree(meta)) {
      const reason = !meta
        ? `Unregistered OpenRouter model "${modelId}" is unconditionally blocked (cannot verify free pricing)`
        : `Paid or unverified OpenRouter model "${modelId}" is unconditionally blocked by PIOS free-only policy`;
      throw new PaidModelBlockedError(reason);
    }

    const sensitivity = request.sensitivity ?? "standard";
    const privacy = isPrivacyEligible(meta, sensitivity);
    if (!privacy.eligible) {
      throw new ModelUnavailableError(
        `OpenRouter model "${modelId}" blocked for sensitive data: ${privacy.reason}`,
        false,
        { statusCode: 403 }
      );
    }

    const isDynamicRouter = Boolean(meta.isDynamicRouter);

    const timeoutMs = resolveTimeoutMs(request.timeoutMs);
    const messages: Array<{ role: "system" | "user"; content: string }> = [];
    if (request.systemInstruction) {
      messages.push({ role: "system", content: request.systemInstruction });
    }
    messages.push({ role: "user", content: request.prompt });

    const payload: Record<string, unknown> = {
      model: modelId,
      messages,
      stream: false,
    };

    const freeRoutingGuard: Record<string, unknown> = {
      allow_fallbacks: true,
      max_price: { prompt: 0, completion: 0 },
      ...(sensitivity === "sensitive" ? { data_collection: "deny" } : {}),
    };

    if (request.expectJson) {
      if (request.jsonSchema && meta?.capabilities.structuredOutput) {
        payload.response_format = {
          type: "json_schema",
          json_schema: {
            name: "pios_structured_output",
            strict: false,
            schema: request.jsonSchema,
          },
        };
        payload.provider = { ...freeRoutingGuard, require_parameters: true };
      } else {
        payload.response_format = { type: "json_object" };
        // For dynamic `openrouter/free` without a strict JSON schema, avoid require_parameters=true
        // so healthy free endpoints without the explicit parameter tag are not excluded.
        payload.provider = isDynamicRouter
          ? { ...freeRoutingGuard }
          : { ...freeRoutingGuard, require_parameters: true };
      }
    } else {
      // Allow OpenRouter to fail over across backup free endpoints while enforcing $0 max_price.
      payload.provider = { ...freeRoutingGuard };
    }

    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
      "x-title": config.OPENROUTER_APP_NAME,
    };
    if (config.OPENROUTER_SITE_URL) {
      headers["http-referer"] = config.OPENROUTER_SITE_URL;
    }

    let lastProblem = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const detail = sanitize((err as Error).message, apiKey);
        if (isTimeoutError(err)) {
          throw new ModelUnavailableError(`${modelId}: timeout after ${timeoutMs}ms (${detail})`, true, {
            timedOut: true,
          });
        }
        lastProblem = `${modelId}: OpenRouter network error (${detail})`;
        if (attempt === 1 && timeoutMs > RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw new ModelUnavailableError(lastProblem, true);
      }

      let body: OpenRouterResponse = {};
      try {
        body = (await res.json()) as OpenRouterResponse;
      } catch (err) {
        if (isTimeoutError(err)) {
          throw new ModelUnavailableError(
            `${modelId}: timeout while reading OpenRouter response after ${timeoutMs}ms`,
            true,
            { timedOut: true }
          );
        }
        body = {};
      }

      const { detail: rawErrorMsg, isDailyOrQuota } = formatOpenRouterError(body, apiKey);

      if (res.status === 401 || res.status === 403) {
        throw new ModelAuthError(
          `${modelId}: OpenRouter auth error HTTP ${res.status} (${rawErrorMsg || "unauthorized"})`,
          res.status
        );
      }

      if (res.status === 402) {
        throw new ModelQuotaExhaustedError(
          `${modelId}: OpenRouter insufficient credits (HTTP 402: ${rawErrorMsg || "payment required"})`
        );
      }

      if (res.status === 429) {
        const retryAfterMs = parseOpenRouterRetryMs(res.headers);
        const msg = `${modelId}: ${rawErrorMsg || "OpenRouter rate limited"}`;
        if (isDailyOrQuota) {
          throw new ModelQuotaExhaustedError(msg, retryAfterMs);
        }
        throw new ModelRateLimitedError(msg, retryAfterMs);
      }

      if (res.status === 502 || res.status === 503 || res.status === 504) {
        lastProblem = `${modelId}: OpenRouter HTTP ${res.status} ${rawErrorMsg}`.trim();
        if (attempt === 1 && timeoutMs > RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw new ModelUnavailableError(lastProblem, true, { statusCode: res.status });
      }

      if (res.status === 404 || res.status >= 500) {
        throw new ModelUnavailableError(
          `${modelId}: OpenRouter HTTP ${res.status} ${rawErrorMsg}`.trim(),
          res.status !== 404,
          { statusCode: res.status }
        );
      }

      if (!res.ok) {
        if (/unauthorized|invalid\s+api\s+key|invalid\s+credentials/i.test(rawErrorMsg)) {
          throw new ModelAuthError(
            `${modelId}: OpenRouter auth error HTTP ${res.status} (${rawErrorMsg})`,
            res.status
          );
        }
        throw new ModelUnavailableError(
          `${modelId}: OpenRouter HTTP ${res.status} (${rawErrorMsg || "request rejected"})`,
          false,
          { statusCode: res.status }
        );
      }

      const text = extractContent(body.choices?.[0]?.message?.content);
      if (!text.trim()) {
        throw new ModelUnavailableError(`${modelId}: OpenRouter returned empty response`, true);
      }

      const inputTokens = body.usage?.prompt_tokens;
      const outputTokens = body.usage?.completion_tokens;
      const totalTokens = body.usage?.total_tokens;
      const reportedCost =
        typeof body.usage?.cost === "number" && Number.isFinite(body.usage.cost)
          ? body.usage.cost
          : estimateCostUsd(meta, inputTokens, outputTokens);

      return {
        text,
        actualModelId: body.model || modelId,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostUsd: reportedCost,
        rawFinishReason: body.choices?.[0]?.finish_reason ?? null,
      };
    }

    throw new ModelUnavailableError(lastProblem, true);
  },
};
