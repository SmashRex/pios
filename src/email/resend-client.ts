import { redactSensitiveText } from "../security/redact-error.js";

export type ResendEmailOptions = {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey: string;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchFn?: typeof fetch;
};

export type ResendSendResult = {
  providerMessageId: string | null;
  httpStatus: number;
  attempts: number;
};

export class ResendError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number | null,
    readonly retryable: boolean,
    readonly attempts: number
  ) {
    super(message);
    this.name = "ResendError";
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function sanitizeProviderErrorBody(rawBody: string, status: number, apiKey: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return `Email provider returned HTTP ${status}`;
  try {
    const parsed = JSON.parse(trimmed) as { message?: string; name?: string; error?: string };
    const msg = parsed.message ?? parsed.error ?? parsed.name;
    if (typeof msg === "string" && msg.trim()) {
      return `HTTP ${status}: ${redactSensitiveText(msg, { knownSecrets: [apiKey], maxLength: 220 })}`;
    }
  } catch {
    // Plain-text error response
  }
  return `HTTP ${status}: ${redactSensitiveText(trimmed, { knownSecrets: [apiKey], maxLength: 220 })}`;
}

export async function sendResendEmail(options: ResendEmailOptions): Promise<ResendSendResult> {
  const fetchImpl = options.fetchFn ?? fetch;
  const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 2));
  const retryDelayMs = Math.max(10, options.retryDelayMs ?? 400);

  let lastError: ResendError | null = null;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    try {
      const response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          "content-type": "application/json",
          "idempotency-key": options.idempotencyKey,
        },
        body: JSON.stringify({
          from: options.from,
          to: [options.to],
          subject: options.subject,
          text: options.text,
          ...(options.html ? { html: options.html } : {}),
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const rawBody = await response.text().catch(() => "");
      if (response.ok) {
        let providerMessageId: string | null = null;
        try {
          const parsed = JSON.parse(rawBody) as { id?: unknown };
          if (typeof parsed.id === "string" && parsed.id.trim()) {
            providerMessageId = parsed.id.trim();
          }
        } catch {
          providerMessageId = null;
        }
        return {
          providerMessageId,
          httpStatus: response.status,
          attempts: attempt,
        };
      }

      const retryable = isRetryableStatus(response.status);
      const err = new ResendError(
        sanitizeProviderErrorBody(rawBody, response.status, options.apiKey),
        response.status,
        retryable,
        attempt
      );
      lastError = err;
      if (!retryable || attempt > maxRetries) throw err;
    } catch (error) {
      if (error instanceof ResendError) {
        if (!error.retryable || attempt > maxRetries) throw error;
        lastError = error;
      } else {
        const message =
          error instanceof Error
            ? redactSensitiveText(error, { knownSecrets: [options.apiKey], maxLength: 200 })
            : "network error";
        const err = new ResendError(`Email request failed: ${message}`, null, true, attempt);
        lastError = err;
        if (attempt > maxRetries) throw err;
      }
    }

    await sleep(retryDelayMs * attempt);
  }

  throw lastError ?? new ResendError("Email send failed", null, false, maxRetries + 1);
}
