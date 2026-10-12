import Fastify from "fastify";
import { config } from "./config.js";
import { sql } from "drizzle-orm";
import { db } from "./db/client.js";

export function buildServer() {
  const app = Fastify({
    logger:
      config.NODE_ENV === "development"
        ? { level: config.LOG_LEVEL, transport: { target: "pino-pretty" } }
        : { level: config.LOG_LEVEL },
  });

  app.get("/health", async () => {
    return { status: "ok", uptime: process.uptime() };
  });

    app.get("/health/db", async () => {
    const started = Date.now();
    const result = await db.execute(sql`select now() as db_time`);
    return {
      status: "ok",
      latencyMs: Date.now() - started,
      dbTime: result.rows[0]?.db_time,
    };
  });

  return app;
}