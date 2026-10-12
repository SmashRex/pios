import Fastify from "fastify";
import { sql } from "drizzle-orm";
import { webhookCallback } from "grammy";
import type { Bot } from "grammy";
import { config } from "./config.js";
import { db } from "./db/client.js";

export function buildServer(bot: Bot) {
  const app = Fastify({
    logger:
      config.NODE_ENV === "development"
        ? { level: config.LOG_LEVEL, transport: { target: "pino-pretty" } }
        : { level: config.LOG_LEVEL },
  });

  app.get("/health", async () => {
    return { status: "ok", uptime: process.uptime() };
  });

  app.get("/health/db", async (request, reply) => {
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
        code: cause?.code,
        cause: cause?.message,
      });
    }
  });

   // Telegram delivers updates here in production.
  if (config.TELEGRAM_MODE === "webhook") {
    app.post(
      "/webhooks/telegram",
      webhookCallback(bot, "fastify", {
        secretToken: config.TELEGRAM_WEBHOOK_SECRET,
      })
    );
  }

  return app;
}