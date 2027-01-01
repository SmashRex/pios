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
  resendConfigurationStatus,
  telegramConfigurationIssue,
} from "./config.js";
import { getSharedQuotaPoolSummary } from "./ai/gemini-keys.js";
import { db } from "./db/client.js";
import { sharedRuntimeStatus, type RuntimeStatusTracker } from "./health/runtime-status.js";
import { registerPlaygroundRoutes } from "./playground/playground-routes.js";
import { redactSensitiveText } from "./security/redact-error.js";

export function evaluateWebhookStartupConfig(params: {
  telegramMode: "polling" | "webhook";
  telegramConfigured: boolean;
  webhookSecret: string;
}): {
  mode: "polling" | "webhook";
  enabled: boolean;
  warning: string | null;
} {
  if (params.telegramMode !== "webhook") {
    return { mode: "polling", enabled: false, warning: null };
  }
  if (!params.telegramConfigured || !params.webhookSecret.trim()) {
    return {
      mode: "webhook",
      enabled: false,
      warning:
        "TELEGRAM_MODE=webhook is set without TELEGRAM_BOT_TOKEN and/or TELEGRAM_WEBHOOK_SECRET; /webhooks/telegram disabled.",
    };
  }
  return { mode: "webhook", enabled: true, warning: null };
}

export function buildServer(
  bot: Bot,
  options: { runtimeStatus?: RuntimeStatusTracker } = {}
) {
  const runtimeStatus = options.runtimeStatus ?? sharedRuntimeStatus;
  const app = Fastify({
    logger:
      config.NODE_ENV === "development"
        ? { level: config.LOG_LEVEL, transport: { target: "pino-pretty" } }
        : { level: config.LOG_LEVEL },
  });

  app.get("/", async () => {
    const snapshot = runtimeStatus.getSnapshot();
    return {
      service: "Personal Intelligence OS",
      status: snapshot.status,
      ready: snapshot.ready,
      uptime: snapshot.uptimeSeconds,
      degradedReasons: snapshot.degradedReasons,
      telegramMode: config.TELEGRAM_MODE,
      integrations: {
        database: isDatabaseConfigured ? "configured" : "mocked",
        telegram: isTelegramConfigured
          ? "configured"
          : telegramConfigurationIssue
            ? "invalid_config"
            : "not_configured",
        gemini: isGeminiConfigured ? "configured" : "not_configured",
        geminiKeySlotsConfigured: getSharedQuotaPoolSummary().configuredCount,
        openrouter: isOpenRouterConfigured ? "configured" : "not_configured",
        playground: isPlaygroundEnabled ? "enabled" : "disabled",
        email: isEmailConfigured
          ? resendConfigurationStatus.valid
            ? "configured"
            : "invalid_config"
          : "not_configured",
      },
      runtime: snapshot.checks,
    };
  });

  app.get("/health", async (_request, reply) => {
    const snapshot = runtimeStatus.getSnapshot();
    const statusCode = snapshot.ready ? 200 : 503;
    return reply.code(statusCode).send({
      status: snapshot.status,
      ready: snapshot.ready,
      uptime: snapshot.uptimeSeconds,
      degradedReasons: snapshot.degradedReasons,
      checks: snapshot.checks,
      unhandledErrorCount: snapshot.unhandledErrorCount,
    });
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
      request.log.error(
        { code: cause?.code, cause: redactSensitiveText(cause ?? err) },
        "db health check failed"
      );
      return reply.code(503).send({
        status: "error",
        message: "Database health check failed",
      });
    }
  });

  // Telegram delivers updates here in production.
  const webhookConfig = evaluateWebhookStartupConfig({
    telegramMode: config.TELEGRAM_MODE,
    telegramConfigured: isTelegramConfigured,
    webhookSecret: config.TELEGRAM_WEBHOOK_SECRET,
  });
  if (webhookConfig.warning) {
    console.warn(webhookConfig.warning);
    runtimeStatus.setTelegramStatus("error", webhookConfig.warning);
  }
  if (webhookConfig.enabled) {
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