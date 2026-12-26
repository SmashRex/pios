import { z } from "zod";

// Load .env if it exists. On Render the variables come from the platform instead.
try {
  process.loadEnvFile();
} catch {
  // no .env file, that's fine
}

const isPlaceholder = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^replace_with_/i.test(trimmed)) return true;
  if (trimmed === "MY_GEMINI_API_KEY") return true;
  if (/USER:PASSWORD@HOST/i.test(trimmed)) return true;
  return false;
};

const sanitizeOptional = (value: unknown) =>
  typeof value === "string" && isPlaceholder(value) ? undefined : value;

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
  GEMINI_API_KEY1: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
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
  BRAVE_SEARCH_API_KEY: z.preprocess(sanitizeOptional, z.string().min(1).optional()),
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
const disableDbPersistence = process.env.PIOS_DISABLE_DB_PERSISTENCE === "true";
const effectiveDatabaseUrl = disableDbPersistence ? "" : raw.DATABASE_URL ?? "";

export const isDatabaseConfigured = Boolean(effectiveDatabaseUrl);
export const isTelegramConfigured = Boolean(
  raw.TELEGRAM_BOT_TOKEN && raw.TELEGRAM_OWNER_CHAT_ID1 !== undefined
);
export const isGeminiConfigured = Boolean(raw.GEMINI_API_KEY1);
export const isEmailConfigured = Boolean(
  raw.RESEND_API_KEY && raw.RESEND_FROM && raw.RESEND_TO
);

export const config = {
  ...raw,
  DATABASE_URL: effectiveDatabaseUrl,
  TELEGRAM_BOT_TOKEN: raw.TELEGRAM_BOT_TOKEN ?? "",
  TELEGRAM_OWNER_CHAT_ID1: raw.TELEGRAM_OWNER_CHAT_ID1 ?? 0,
  TELEGRAM_WEBHOOK_SECRET: raw.TELEGRAM_WEBHOOK_SECRET ?? "",
  GEMINI_API_KEY1: raw.GEMINI_API_KEY1 ?? "",
  TAVILY_API_KEY: raw.TAVILY_API_KEY ?? "",
  BRAVE_SEARCH_API_KEY: raw.BRAVE_SEARCH_API_KEY ?? "",
};