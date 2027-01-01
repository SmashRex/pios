import { z } from "zod";
import { AI_ALLOWED_MODELS_LIST, AI_ALLOWED_PROVIDERS_LIST } from "./ai/ai-policy.js";

// Load .env if it exists. On Render the variables come from the platform instead.
// Offline automated tests set PIOS_DISABLE_ENV_FILE=true so .env cannot reactivate live providers.
if (process.env.PIOS_DISABLE_ENV_FILE !== "true") {
  try {
    process.loadEnvFile();
  } catch {
    // no .env file, that's fine
  }
}

const isPlaceholder = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^replace_with_/i.test(trimmed)) return true;
  if (trimmed === "MY_GEMINI_API_KEY") return true;
  if (/USER:PASSWORD@HOST/i.test(trimmed)) return true;
  return false;
};

const sanitizeOptional = (value: unknown) => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return isPlaceholder(trimmed) ? undefined : trimmed;
};

const TELEGRAM_TOKEN_FORMAT_RE = /^\d{5,}:[A-Za-z0-9_-]{8,}$/;
const TELEGRAM_PRODUCTION_TOKEN_RE = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;
const SIMPLE_EMAIL_RE = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
const DISPLAY_NAME_EMAIL_RE = /^[^<>]+<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>$/;

export function extractEmailAddress(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (SIMPLE_EMAIL_RE.test(trimmed)) return trimmed;
  const displayMatch = DISPLAY_NAME_EMAIL_RE.exec(trimmed);
  return displayMatch ? displayMatch[1]!.trim() : null;
}

export function validateTelegramTokenFormat(token: string | null | undefined): {
  valid: boolean;
  looksProductionLength: boolean;
  reason: string | null;
} {
  if (typeof token !== "string" || !token.trim()) {
    return {
      valid: false,
      looksProductionLength: false,
      reason: "TELEGRAM_BOT_TOKEN is not configured",
    };
  }
  const trimmed = token.trim();
  if (trimmed === "000000:NOT_CONFIGURED") {
    return {
      valid: false,
      looksProductionLength: false,
      reason: "TELEGRAM_BOT_TOKEN uses an inactive placeholder value",
    };
  }
  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      looksProductionLength: false,
      reason: "TELEGRAM_BOT_TOKEN contains unexpected whitespace",
    };
  }
  if (!TELEGRAM_TOKEN_FORMAT_RE.test(trimmed)) {
    return {
      valid: false,
      looksProductionLength: false,
      reason: "TELEGRAM_BOT_TOKEN does not match expected <bot_id>:<secret> format",
    };
  }
  return {
    valid: true,
    looksProductionLength: TELEGRAM_PRODUCTION_TOKEN_RE.test(trimmed),
    reason: null,
  };
}

export function validateResendConfiguration(params: {
  apiKey?: string | null;
  from?: string | null;
  to?: string | null;
}): {
  configured: boolean;
  valid: boolean;
  issues: string[];
  warnings: string[];
} {
  const apiKey = typeof params.apiKey === "string" ? params.apiKey.trim() : "";
  const from = typeof params.from === "string" ? params.from.trim() : "";
  const to = typeof params.to === "string" ? params.to.trim() : "";
  const anyPresent = Boolean(apiKey || from || to);
  const allPresent = Boolean(apiKey && from && to);
  const issues: string[] = [];
  const warnings: string[] = [];

  if (!anyPresent) {
    return { configured: false, valid: false, issues: [], warnings: [] };
  }
  if (!allPresent) {
    issues.push("RESEND_API_KEY, RESEND_FROM, and RESEND_TO must all be set together");
  }
  if (apiKey) {
    if (/^bearer\s+/i.test(apiKey)) {
      issues.push("RESEND_API_KEY must not include a leading 'Bearer ' prefix (causes HTTP 401)");
    } else if (/[\s\r\n]/.test(apiKey)) {
      issues.push("RESEND_API_KEY contains whitespace or line breaks");
    } else if (!apiKey.startsWith("re_")) {
      issues.push("RESEND_API_KEY does not start with expected 're_' Resend key prefix");
    } else if (apiKey.length < 16) {
      warnings.push("RESEND_API_KEY is shorter than a standard Resend API key");
    }
  }
  if (from) {
    const parsedFrom = extractEmailAddress(from);
    if (!parsedFrom) {
      issues.push("RESEND_FROM must be a valid email address or 'Display Name <email@domain>'");
    } else if (/@resend\.dev$/i.test(parsedFrom) && to && parsedFrom.toLowerCase() !== to.toLowerCase()) {
      warnings.push(
        "RESEND_FROM uses resend.dev sandbox sender; Resend restricts delivery unless domain is verified"
      );
    }
  }
  if (to && !SIMPLE_EMAIL_RE.test(to)) {
    issues.push("RESEND_TO must be a valid email address");
  }

  return {
    configured: allPresent,
    valid: allPresent && issues.length === 0,
    issues,
    warnings,
  };
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  DATABASE_URL: z.preprocess(
    sanitizeOptional,
    z.string().startsWith("postgres").optional()
  ),
  TELEGRAM_BOT_TOKEN: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  TELEGRAM_OWNER_CHAT_ID1: z.preprocess(
    sanitizeOptional,
    z.coerce.number().int().optional()
  ),
  TELEGRAM_WEBHOOK_SECRET: z.preprocess(
    sanitizeOptional,
    z.string().min(16).optional()
  ),
  TELEGRAM_MODE: z.enum(["polling", "webhook"]).default("polling"),
  // Generic GEMINI_API_KEY is parsed only to ignore it cleanly; it is never mapped to an active slot.
  GEMINI_API_KEY: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  GEMINI_API_KEY1: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  GEMINI_API_KEY_1: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  GEMINI_API_KEY_2: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  GEMINI_API_KEY_3: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  GEMINI_KEY_1_QUOTA_POOL: z.preprocess(sanitizeOptional, z.string().min(1).max(80).optional()),
  GEMINI_KEY_2_QUOTA_POOL: z.preprocess(sanitizeOptional, z.string().min(1).max(80).optional()),
  GEMINI_KEY_3_QUOTA_POOL: z.preprocess(sanitizeOptional, z.string().min(1).max(80).optional()),
  GEMINI_KEY_4_QUOTA_POOL: z.preprocess(sanitizeOptional, z.string().min(1).max(80).optional()),
  OPENROUTER_API_KEY: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  OPENROUTER_APP_NAME: z.string().min(1).max(80).default("Personal Intelligence OS"),
  OPENROUTER_SITE_URL: z.preprocess(sanitizeOptional, z.string().url().optional()),
  OPENROUTER_ALLOW_DYNAMIC_FREE_ROUTER: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  AI_ALLOW_PAID_MODELS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  AI_MAX_DAILY_COST_USD: z.preprocess(
    sanitizeOptional,
    z.coerce.number().min(0).max(1000).optional()
  ),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
  PLAYGROUND_ENABLED: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
  PLAYGROUND_ACCESS_TOKEN: z.preprocess(sanitizeOptional, z.string().min(8).optional()),
  DAILY_BRIEF_LOCAL_TIME: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
    .default("08:00"),
  OWNER_TIME_ZONE: z.string().min(1).default("Africa/Lagos"),
  NEWS_COLLECTION_INTERVAL_SECONDS: z.coerce.number().int().min(10).default(60),
  SCHEDULER_POLL_INTERVAL_MS: z.coerce.number().int().min(250).default(5_000),
  DOCUMENTS_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  RESEND_API_KEY: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  RESEND_FROM: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
  RESEND_TO: z.preprocess(sanitizeOptional, z.string().email().optional()),
  TAVILY_API_KEY: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
}).superRefine((values, context) => {
  const emailSettings = [values.RESEND_API_KEY, values.RESEND_FROM, values.RESEND_TO];
  if (emailSettings.some(Boolean) && !emailSettings.every(Boolean)) {
    context.addIssue({
      code: "custom",
      message: "RESEND_API_KEY, RESEND_FROM and RESEND_TO must be configured together",
      path: ["RESEND_API_KEY"],
    });
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.issues);
  process.exit(1);
}

const raw = parsed.data;
const MIN_EFFECTIVE_AI_REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_AI_REQUEST_TIMEOUT_MS = 30_000;
const effectiveAiRequestTimeoutMs =
  raw.AI_REQUEST_TIMEOUT_MS < MIN_EFFECTIVE_AI_REQUEST_TIMEOUT_MS
    ? DEFAULT_AI_REQUEST_TIMEOUT_MS
    : raw.AI_REQUEST_TIMEOUT_MS;
if (effectiveAiRequestTimeoutMs !== raw.AI_REQUEST_TIMEOUT_MS) {
  console.warn(
    `[config] AI_REQUEST_TIMEOUT_MS=${raw.AI_REQUEST_TIMEOUT_MS}ms is below ${MIN_EFFECTIVE_AI_REQUEST_TIMEOUT_MS}ms for remote LLM calls; using ${effectiveAiRequestTimeoutMs}ms instead.`
  );
}
const disableDbPersistence = process.env.PIOS_DISABLE_DB_PERSISTENCE === "true";
const effectiveDatabaseUrl = disableDbPersistence ? "" : raw.DATABASE_URL ?? "";

// Actual runtime Gemini key mapping (4 distinct slots, no overwriting, generic GEMINI_API_KEY ignored):
//   gemini-key-1 <- GEMINI_API_KEY1
//   gemini-key-2 <- GEMINI_API_KEY_2
//   gemini-key-3 <- GEMINI_API_KEY_1
//   gemini-key-4 <- GEMINI_API_KEY_3
const geminiKeySlot1 = raw.GEMINI_API_KEY1 ?? "";
const geminiKeySlot2 = raw.GEMINI_API_KEY_2 ?? "";
const geminiKeySlot3 = raw.GEMINI_API_KEY_1 ?? "";
const geminiKeySlot4 = raw.GEMINI_API_KEY_3 ?? "";

const telegramTokenCheck = validateTelegramTokenFormat(raw.TELEGRAM_BOT_TOKEN);
export const telegramConfigurationIssue =
  raw.TELEGRAM_BOT_TOKEN && !telegramTokenCheck.valid
    ? telegramTokenCheck.reason
    : null;
if (telegramConfigurationIssue) {
  console.error(`[config] ${telegramConfigurationIssue}; Telegram integration disabled.`);
}

export const resendConfigurationStatus = validateResendConfiguration({
  apiKey: raw.RESEND_API_KEY,
  from: raw.RESEND_FROM,
  to: raw.RESEND_TO,
});

export const isDatabaseConfigured = Boolean(effectiveDatabaseUrl);
export const isTelegramConfigured = Boolean(
  telegramTokenCheck.valid && raw.TELEGRAM_OWNER_CHAT_ID1 !== undefined
);
export const isGeminiConfigured = Boolean(
  geminiKeySlot1 || geminiKeySlot2 || geminiKeySlot3 || geminiKeySlot4
);
export const isOpenRouterConfigured = Boolean(raw.OPENROUTER_API_KEY);
export const isAnyAiConfigured = isGeminiConfigured || isOpenRouterConfigured;
export const isEmailConfigured = resendConfigurationStatus.configured;
export const isPlaygroundEnabled =
  raw.PLAYGROUND_ENABLED ?? raw.NODE_ENV !== "production";

const { GEMINI_API_KEY: _ignoredGenericGeminiKey, ...activeRaw } = raw;
void _ignoredGenericGeminiKey;

export const config = {
  ...activeRaw,
  DATABASE_URL: effectiveDatabaseUrl,
  TELEGRAM_BOT_TOKEN: telegramTokenCheck.valid ? (raw.TELEGRAM_BOT_TOKEN ?? "") : "",
  TELEGRAM_OWNER_CHAT_ID1: raw.TELEGRAM_OWNER_CHAT_ID1 ?? 0,
  TELEGRAM_WEBHOOK_SECRET: raw.TELEGRAM_WEBHOOK_SECRET ?? "",
  GEMINI_API_KEY1: geminiKeySlot1,
  GEMINI_API_KEY_1: geminiKeySlot3,
  GEMINI_API_KEY_2: geminiKeySlot2,
  GEMINI_API_KEY_3: geminiKeySlot4,
  GEMINI_KEY_1_QUOTA_POOL: raw.GEMINI_KEY_1_QUOTA_POOL ?? "gemini-pool-1",
  GEMINI_KEY_2_QUOTA_POOL: raw.GEMINI_KEY_2_QUOTA_POOL ?? "gemini-pool-2",
  GEMINI_KEY_3_QUOTA_POOL: raw.GEMINI_KEY_3_QUOTA_POOL ?? "gemini-pool-3",
  GEMINI_KEY_4_QUOTA_POOL: raw.GEMINI_KEY_4_QUOTA_POOL ?? "gemini-pool-4",
  OPENROUTER_API_KEY: raw.OPENROUTER_API_KEY ?? "",
  OPENROUTER_SITE_URL: raw.OPENROUTER_SITE_URL ?? "",
  AI_ALLOWED_PROVIDERS_LIST,
  AI_ALLOWED_MODELS_LIST,
  AI_MAX_DAILY_COST_USD: raw.AI_MAX_DAILY_COST_USD ?? 0,
  AI_REQUEST_TIMEOUT_MS: effectiveAiRequestTimeoutMs,
  PLAYGROUND_ACCESS_TOKEN: raw.PLAYGROUND_ACCESS_TOKEN ?? "",
  TAVILY_API_KEY: raw.TAVILY_API_KEY ?? "",
};