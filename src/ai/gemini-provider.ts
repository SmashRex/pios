import { config } from "../config.js";
import {
  ModelRateLimitedError,
  ModelUnavailableError,
  type AiProvider,
} from "./ai-provider.js";

type GeminiBody = {
  error?: { status?: string; message?: string };
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const geminiProvider: AiProvider = {
  name: "gemini",

  async generate(modelId, request) {
    let lastProblem = "";

    // Temporary problems (overload, network) get one retry after a short pause.
    for (let attempt = 1; attempt <= 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-goog-api-key": config.GEMINI_API_KEY1,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: request.prompt }] }],
              ...(request.expectJson
                ? { generationConfig: { responseMimeType: "application/json" } }
                : {}),
              ...(request.systemInstruction
                ? { systemInstruction: { parts: [{ text: request.systemInstruction }] } }
                : {}),
            }),
            signal: AbortSignal.timeout(request.timeoutMs ?? 30_000),
          }
        );
      } catch (err) {
        const cause = (err as { cause?: { code?: string; message?: string } }).cause;
        lastProblem = `${modelId}: network error or timeout (${(err as Error).message}${cause ? `: ${cause.code ?? cause.message}` : ""})`;
        if (attempt === 1) {
          await sleep(1500);
          continue;
        }
        throw new ModelUnavailableError(lastProblem, true);
      }

      const body = (await res.json().catch(() => ({}))) as GeminiBody;

      if (res.status === 429) {
        throw new ModelRateLimitedError(`${modelId}: ${body.error?.message ?? "rate limited"}`);
      }

      if (res.status === 502 || res.status === 503 || res.status === 504) {
        lastProblem = `${modelId}: HTTP ${res.status} ${body.error?.status ?? ""}`;
        if (attempt === 1) {
          await sleep(1500);
          continue;
        }
        throw new ModelUnavailableError(lastProblem, true);
      }

      if (res.status === 404 || res.status >= 500) {
        throw new ModelUnavailableError(
          `${modelId}: HTTP ${res.status} ${body.error?.status ?? ""}`,
          res.status !== 404
        );
      }

      if (!res.ok) {
        // Bad key, bad request, etc. Trying another model will not fix these.
        throw new Error(`Gemini error ${res.status} ${body.error?.status}: ${body.error?.message}`);
      }

      const text = (body.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join("");

      if (!text) {
        throw new ModelUnavailableError(`${modelId}: empty response`, true);
      }

      return {
        text,
        inputTokens: body.usageMetadata?.promptTokenCount,
        outputTokens: body.usageMetadata?.candidatesTokenCount,
      };
    }

    throw new ModelUnavailableError(lastProblem, true);
  },
};