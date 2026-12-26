import { config } from "./config.js";
import { buildServer } from "./server.js";
import { buildBot } from "./telegram/bot.js";
import { run } from "@grammyjs/runner";
import { pool } from "./db/client.js";
import { enqueueRecurringJobs } from "./scheduler/store.js";
import { createScheduler } from "./scheduler/worker.js";
import { createJobHandlers } from "./scheduler/handlers.js";

const bot = buildBot();
const app = buildServer(bot);
const scheduler = createScheduler({
  handlers: createJobHandlers(bot),
  pollIntervalMs: config.SCHEDULER_POLL_INTERVAL_MS,
});
let telegramRunner: ReturnType<typeof run> | undefined;

app.addHook("onClose", async () => {
  await scheduler.stop();
  await telegramRunner?.stop();
  await pool.end();
});

try {
  await enqueueRecurringJobs({
    collectionIntervalSeconds: config.NEWS_COLLECTION_INTERVAL_SECONDS,
    dailyBriefTime: config.DAILY_BRIEF_LOCAL_TIME,
    timeZone: config.OWNER_TIME_ZONE,
  });
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

async function shutdown(signal: string): Promise<void> {
  app.log.info(`received ${signal}; stopping PIOS`);
  try {
    await app.close();
  } catch (error) {
    app.log.error(error, "graceful shutdown failed");
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

scheduler.start();

if (config.TELEGRAM_MODE === "polling") {
  await bot.init();
  telegramRunner = run(bot);
  app.log.info(`Telegram polling started as @${bot.botInfo.username}`);
}