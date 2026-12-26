import { z } from "zod";

// Load .env if it exists. On Render the variables come from the platform instead.
try {
  process.loadEnvFile();
} catch {
  // no .env file, that's fine
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  DATABASE_URL: z.string().startsWith("postgres"),
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_OWNER_CHAT_ID: z.coerce.number().int(),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16),
  TELEGRAM_MODE: z.enum(["polling", "webhook"]).default("polling"),
  GEMINI_API_KEY: z.string().min(1),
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
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_FROM: z.string().min(1).optional(),
  RESEND_TO: z.string().email().optional(),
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

export const config = parsed.data;