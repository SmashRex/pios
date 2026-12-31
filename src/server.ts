import Fastify from "fastify";
import { sql } from "drizzle-orm";
import { webhookCallback } from "grammy";
import type { Bot } from "grammy";
import {
  config,
  isDatabaseConfigured,
  isEmailConfigured,
  isGeminiConfigured,
  isOpenRouterConfigured,
  isPlaygroundEnabled,
  isTelegramConfigured,
} from "./config.js";
import { getSharedQuotaPoolSummary } from "./ai/gemini-keys.js";
import { db } from "./db/client.js";
import { registerPlaygroundRoutes } from "./playground/playground-routes.js";

export function buildServer(bot: Bot) {
  const app = Fastify({
    logger:
      config.NODE_ENV === "development"
        ? { level: config.LOG_LEVEL, transport: { target: "pino-pretty" } }
        : { level: config.LOG_LEVEL },
  });

  app.get("/", async () => {
    return {
      service: "Personal Intelligence OS",
      status: "ok",
      uptime: process.uptime(),
      telegramMode: config.TELEGRAM_MODE,
      integrations: {
        database: isDatabaseConfigured ? "configured" : "mocked",
        telegram: isTelegramConfigured ? "configured" : "not_configured",
        gemini: isGeminiConfigured ? "configured" : "not_configured",
        geminiKeySlotsConfigured: getSharedQuotaPoolSummary().configuredCount,
        openrouter: isOpenRouterConfigured ? "configured" : "not_configured",
        playground: isPlaygroundEnabled ? "enabled" : "disabled",
        email: isEmailConfigured ? "configured" : "not_configured",
      },
    };
  });

  app.get("/health", async () => {
    return { status: "ok", uptime: process.uptime() };
  });

  app.get("/health/db", async (request, reply) => {
    if (!isDatabaseConfigured) {
      return {
        status: "mocked",
        message: "DATABASE_URL is not configured; using in-memory mock database",
      };
    }
    const started = Date.now();
    try {
      const result = await db.execute(sql`select now() as db_time`);
      return {
        status: "ok",
        latencyMs: Date.now() - started,
        dbTime: result.rows[0]?.db_time,
      };
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      request.log.error({ code: cause?.code, cause: cause?.message }, "db health check failed");
      return reply.code(500).send({
        status: "error",
        message: "Database health check failed",
      });
    }
  });

   // Telegram delivers updates here in production.
  if (config.TELEGRAM_MODE === "webhook" && isTelegramConfigured && config.TELEGRAM_WEBHOOK_SECRET) {
    app.post(
      "/webhooks/telegram",
      webhookCallback(bot, "fastify", {
        secretToken: config.TELEGRAM_WEBHOOK_SECRET,
      })
    );
  }

  registerPlaygroundRoutes(app);

  return app;
}