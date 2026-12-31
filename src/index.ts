import { config, isDatabaseConfigured, isTelegramConfigured } from "./config.js";
import { redactSensitiveText } from "./security/redact-error.js";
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
let telegramPollerStarted = false;

app.addHook("onClose", async () => {
  await scheduler.stop();
  await telegramRunner?.stop();
  telegramPollerStarted = false;
  await pool.end();
});

let databaseReady = false;
if (isDatabaseConfigured) {
  try {
    await enqueueRecurringJobs({
      collectionIntervalSeconds: config.NEWS_COLLECTION_INTERVAL_SECONDS,
      dailyBriefTime: config.DAILY_BRIEF_LOCAL_TIME,
      timeZone: config.OWNER_TIME_ZONE,
    });
    databaseReady = true;
  } catch (err) {
    app.log.warn(
      { err: redactSensitiveText(err) },
      "Database unavailable during startup — continuing without recurring scheduler"
    );
  }
} else {
  app.log.warn("DATABASE_URL is not configured — running with mock database; scheduler disabled");
}

try {
  await app.listen({ port: 3000, host: "0.0.0.0" });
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

if (databaseReady) {
  scheduler.start();
}

if (config.TELEGRAM_MODE === "polling") {
  if (isTelegramConfigured && !telegramPollerStarted) {
    telegramPollerStarted = true;
    try {
      await bot.init();
      telegramRunner = run(bot);
      app.log.info(`Telegram polling started as @${bot.botInfo.username}`);
    } catch (err) {
      telegramPollerStarted = false;
      const message = (err as Error).message ?? "";
      if (/409|Conflict|getUpdates|terminated by other getUpdates/i.test(message)) {
        app.log.warn(
          "Telegram polling conflict (409): another getUpdates poller is active; PIOS HTTP server remains available"
        );
      } else {
      app.log.warn(
        { err: redactSensitiveText(err) },
        "Telegram polling could not start — continuing with HTTP server only"
      );
      }
    }
  } else if (!isTelegramConfigured) {
    app.log.warn("TELEGRAM_BOT_TOKEN or TELEGRAM_OWNER_CHAT_ID1 not configured — polling skipped");
  }
}