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

export const geminiProvider: AiProvider = {
  name: "gemini",

  async generate(modelId, request) {
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": config.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: request.prompt }] }],
            ...(request.systemInstruction
              ? { systemInstruction: { parts: [{ text: request.systemInstruction }] } }
              : {}),
          }),
          signal: AbortSignal.timeout(30_000),
        }
      );
    } catch (err) {
      throw new ModelUnavailableError(`${modelId}: network error or timeout (${(err as Error).message})`);
    }

    const body = (await res.json().catch(() => ({}))) as GeminiBody;

    if (res.status === 429) {
      throw new ModelRateLimitedError(`${modelId}: ${body.error?.message ?? "rate limited"}`);
    }
    if (res.status === 404 || res.status >= 500) {
      throw new ModelUnavailableError(`${modelId}: HTTP ${res.status} ${body.error?.status ?? ""}`);
    }
    if (!res.ok) {
      // Bad key, bad request, etc. Trying another model will not fix these.
      throw new Error(`Gemini error ${res.status} ${body.error?.status}: ${body.error?.message}`);
    }

    const text = (body.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("");

    if (!text) {
      throw new ModelUnavailableError(`${modelId}: empty response`);
    }

    return {
      text,
      inputTokens: body.usageMetadata?.promptTokenCount,
      outputTokens: body.usageMetadata?.candidatesTokenCount,
    };
  },
};