import Fastify from "fastify";
import { config } from "./config.js";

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

  return app;
}