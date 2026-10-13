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
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.issues);
  process.exit(1);
}

export const config = parsed.data;