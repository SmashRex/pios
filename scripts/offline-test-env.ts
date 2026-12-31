/**
 * Shared offline test environment isolation helper.
 *
 * Call BEFORE dynamically importing any application module that imports `src/config.ts`.
 * Disables `.env` loading, clears all AI/database/external credentials, and provides a
 * global fetch trap so offline tests fail immediately if any outbound HTTP call is attempted.
 */

export const OFFLINE_CLEARED_ENV_VARS = [
  "DATABASE_URL",
  "GEMINI_API_KEY",
  "GEMINI_API_KEY1",
  "GEMINI_API_KEY_1",
  "GEMINI_API_KEY_2",
  "GEMINI_API_KEY_3",
  "GEMINI_API_KEY_4",
  "OPENROUTER_API_KEY",
  "OPENROUTER_SITE_URL",
  "RESEND_API_KEY",
  "RESEND_FROM",
  "RESEND_TO",
  "TAVILY_API_KEY",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_OWNER_CHAT_ID1",
  "TELEGRAM_WEBHOOK_SECRET",
  "AI_MAX_DAILY_COST_USD",
] as const;

export function isolateOfflineTestEnv(): void {
  process.env.NODE_ENV = "test";
  process.env.PIOS_DISABLE_ENV_FILE = "true";
  process.env.PIOS_DISABLE_DB_PERSISTENCE = "true";
  for (const name of OFFLINE_CLEARED_ENV_VARS) {
    process.env[name] = "";
  }
}

export function installNoExternalFetchTrap(label = "offline test"): {
  getAttemptCount: () => number;
  reinstall: () => void;
  restore: () => void;
} {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  const trapFetch = (async (input: RequestInfo | URL, _init?: RequestInit) => {
    attempts += 1;
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    throw new Error(`[${label}] Unexpected outbound fetch blocked: ${raw.slice(0, 120)}`);
  }) as typeof fetch;

  globalThis.fetch = trapFetch;

  return {
    getAttemptCount: () => attempts,
    reinstall: () => {
      globalThis.fetch = trapFetch;
    },
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}
