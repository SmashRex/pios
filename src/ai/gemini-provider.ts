import { config } from "../config.js";
import {
  ModelAuthError,
  ModelQuotaExhaustedError,
  ModelRateLimitedError,
  ModelUnavailableError,
  parseRetryAfterMs,
  type AiProvider,
  type ProviderCallContext,
} from "./ai-provider.js";
import { getFirstConfiguredGeminiKey } from "./gemini-keys.js";
import { getRegisteredModel } from "./model-registry.js";

type GeminiBody = {
  error?: { code?: number; status?: string; message?: string };
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  modelVersion?: string;
};

const RETRY_DELAY_MS = 1_500;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

function sanitizeErrorMessage(message: string, apiKey: string): string {
  let clean = message
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED]")
    .replace(/sk-or-[0-9A-Za-z._-]+/g, "[REDACTED]")
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, "Bearer [REDACTED]");
  if (apiKey) {
    clean = clean.split(apiKey).join("[REDACTED]");
  }
  return clean;
}

function isDailyQuotaMessage(message: string): boolean {
  return /\b(?:per\s*day|daily|rpd|billing|quota\s+exceeded|exceeded\s+your\s+current\s+quota|free\s*tier\s*quota)\b/i.test(
    message
  );
}

function isInvalidKeyResponse(status: number, body: GeminiBody): boolean {
  const errStatus = body.error?.status ?? "";
  const errMsg = body.error?.message ?? "";
  if (status === 401 || status === 403) return true;
  if (status === 400 && (/API_KEY_INVALID|API key not valid|API key expired|PERMISSION_DENIED/i.test(errMsg) || errStatus === "UNAUTHENTICATED" || errStatus === "PERMISSION_DENIED")) {
    return true;
  }
  return false;
}

export const geminiProvider: AiProvider = {
  name: "gemini",

  async generate(modelId, request, context: ProviderCallContext = {}) {
    const apiKey = context.apiKey ?? getFirstConfiguredGeminiKey({ modelId })?.apiKey ?? "";
    if (!apiKey) {
      throw new ModelAuthError("No Gemini API key is configured", 401);
    }
    if (!request.prompt || !request.prompt.trim()) {
      throw new Error("Gemini request prompt must be non-empty");
    }
    const timeoutMs = resolveTimeoutMs(request.timeoutMs);
    const meta = getRegisteredModel(modelId);
    let lastProblem = "";

    const generationConfig: Record<string, unknown> = {};
    if (request.expectJson) {
      generationConfig.responseMimeType = "application/json";
      if (request.jsonSchema && meta?.capabilities.structuredOutput !== false) {
        generationConfig.responseSchema = request.jsonSchema;
      }
    }

    // Temporary non-timeout problems (overload, transient network errors) get one retry.
    // Timeouts fail over immediately to the next healthy key/model rather than stalling twice.
    for (let attempt = 1; attempt <= 2; attempt++) {
      let res: Response;
      const signal = AbortSignal.timeout(timeoutMs);
      try {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: request.prompt }] }],
              ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
              ...(request.systemInstruction
                ? { systemInstruction: { parts: [{ text: request.systemInstruction }] } }
                : {}),
            }),
            signal,
          }
        );
      } catch (err) {
        const cause = (err as { cause?: { code?: string; message?: string } }).cause;
        const rawDetail = `${(err as Error).message}${cause ? `: ${cause.code ?? cause.message}` : ""}`;
        const detail = sanitizeErrorMessage(rawDetail, apiKey);
        if (isTimeoutError(err)) {
          lastProblem = `${modelId}: timeout after ${timeoutMs}ms (${detail})`;
          throw new ModelUnavailableError(lastProblem, true, { timedOut: true });
        }
        lastProblem = `${modelId}: network error or timeout (${detail})`;
        if (attempt === 1 && timeoutMs > RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw new ModelUnavailableError(lastProblem, true);
      }

      let body: GeminiBody = {};
      try {
        body = (await res.json()) as GeminiBody;
      } catch (err) {
        if (isTimeoutError(err)) {
          throw new ModelUnavailableError(
            `${modelId}: timeout while reading response after ${timeoutMs}ms (${sanitizeErrorMessage((err as Error).message, apiKey)})`,
            true,
            { timedOut: true }
          );
        }
        body = {};
      }

      const rawErrorMsg = sanitizeErrorMessage(body.error?.message ?? "", apiKey);

      if (res.status === 429) {
        const retryAfterMs = parseRetryAfterMs(res.headers?.get?.("retry-after"));
        const msg = `${modelId}: ${rawErrorMsg || "rate limited"}`;
        if (isDailyQuotaMessage(rawErrorMsg)) {
          throw new ModelQuotaExhaustedError(msg, retryAfterMs);
        }
        throw new ModelRateLimitedError(msg, retryAfterMs);
      }

      if (isInvalidKeyResponse(res.status, body)) {
        throw new ModelAuthError(
          `${modelId}: Gemini auth/permission error HTTP ${res.status} (${body.error?.status ?? ""} ${rawErrorMsg})`.trim(),
          res.status
        );
      }

      if (res.status === 502 || res.status === 503 || res.status === 504) {
        lastProblem = `${modelId}: HTTP ${res.status} ${body.error?.status ?? ""}`.trim();
        if (attempt === 1 && timeoutMs > RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw new ModelUnavailableError(lastProblem, true, { statusCode: res.status });
      }

      if (res.status === 404 || res.status >= 500) {
        throw new ModelUnavailableError(
          `${modelId}: HTTP ${res.status} ${body.error?.status ?? ""}`.trim(),
          res.status !== 404,
          { statusCode: res.status }
        );
      }

      if (!res.ok) {
        // Non-auth 4xx errors (e.g., parameter/schema incompatibility) are mapped to a
        // non-temporary ModelUnavailableError so the orchestrator skips sibling keys for
        // this model and safely fails over to another compatible model or provider.
        throw new ModelUnavailableError(
          `${modelId}: Gemini HTTP ${res.status} ${body.error?.status ?? ""}: ${rawErrorMsg}`.trim(),
          false,
          { statusCode: res.status }
        );
      }

      const text = (body.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join("");

      if (!text.trim()) {
        throw new ModelUnavailableError(`${modelId}: empty response`, true);
      }

      return {
        text,
        actualModelId: body.modelVersion || modelId,
        inputTokens: body.usageMetadata?.promptTokenCount,
        outputTokens: body.usageMetadata?.candidatesTokenCount,
        totalTokens: body.usageMetadata?.totalTokenCount,
        estimatedCostUsd: meta?.costTier === "free" ? 0 : null,
        rawFinishReason: body.candidates?.[0]?.finishReason ?? null,
      };
    }

    throw new ModelUnavailableError(lastProblem, true);
  },
};
