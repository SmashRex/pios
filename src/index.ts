import {
  config,
  isDatabaseConfigured,
  isTelegramConfigured,
  resendConfigurationStatus,
  telegramConfigurationIssue,
} from "./config.js";
import { redactDiagnosticError, redactSensitiveText } from "./security/redact-error.js";
import { buildServer } from "./server.js";
import { sharedRuntimeStatus } from "./health/runtime-status.js";
import { buildBot } from "./telegram/bot.js";
import { run } from "@grammyjs/runner";
import { pool } from "./db/client.js";
import { enqueueRecurringJobs } from "./scheduler/store.js";
import { createScheduler } from "./scheduler/worker.js";
import { createJobHandlers } from "./scheduler/handlers.js";

const KNOWN_SECRETS = [
  config.TELEGRAM_BOT_TOKEN,
  config.TELEGRAM_WEBHOOK_SECRET,
  config.DATABASE_URL,
  config.RESEND_API_KEY,
  config.OPENROUTER_API_KEY,
  config.GEMINI_API_KEY1,
  config.GEMINI_API_KEY_1,
  config.GEMINI_API_KEY_2,
  config.GEMINI_API_KEY_3,
  config.PLAYGROUND_ACCESS_TOKEN,
  config.TAVILY_API_KEY,
].filter((value): value is string => Boolean(value));

sharedRuntimeStatus.initializeFromConfig({
  databaseConfigured: isDatabaseConfigured,
  telegramConfigured: isTelegramConfigured,
  telegramMode: config.TELEGRAM_MODE,
  telegramConfigIssue: telegramConfigurationIssue,
});

const bot = buildBot();
const app = buildServer(bot, { runtimeStatus: sharedRuntimeStatus });
const scheduler = createScheduler({
  handlers: createJobHandlers(bot),
  pollIntervalMs: config.SCHEDULER_POLL_INTERVAL_MS,
  onCycleSuccess: () => sharedRuntimeStatus.recordSchedulerCycleSuccess(),
  onCycleError: (errorMessage) => sharedRuntimeStatus.setSchedulerStatus("error", errorMessage),
});
let telegramRunner: ReturnType<typeof run> | undefined;
let telegramPollerStarted = false;
let shutdownPromise: Promise<void> | null = null;
let isShuttingDown = false;

app.addHook("onClose", async () => {
  const closeSteps: Array<{ label: string; fn: () => Promise<unknown> }> = [
    {
      label: "scheduler",
      fn: async () => {
        await scheduler.stop();
        sharedRuntimeStatus.setSchedulerStatus("stopped");
      },
    },
    {
      label: "telegramRunner",
      fn: async () => {
        await telegramRunner?.stop();
        telegramPollerStarted = false;
        sharedRuntimeStatus.setTelegramStatus("stopped");
      },
    },
    {
      label: "postgresPool",
      fn: async () => {
        await pool.end();
      },
    },
  ];
  for (const step of closeSteps) {
    try {
      await step.fn();
    } catch (err) {
      app.log.error(
        { err: redactDiagnosticError(err, { knownSecrets: KNOWN_SECRETS }), step: step.label },
        "shutdown cleanup step failed"
      );
      process.exitCode = 1;
    }
  }
});

async function shutdown(reason: string, exitCode = 0): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  isShuttingDown = true;
  sharedRuntimeStatus.markShuttingDown();
  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
  app.log.info(`received ${reason}; stopping PIOS`);
  shutdownPromise = (async () => {
    const forceTimer = setTimeout(() => {
      app.log.error("graceful shutdown timed out after 10s; forcing exit");
      process.exit(process.exitCode || 1);
    }, 10_000);
    forceTimer.unref();
    try {
      await app.close();
    } catch (error) {
      app.log.error(
        { err: redactDiagnosticError(error, { knownSecrets: KNOWN_SECRETS }) },
        "graceful shutdown failed"
      );
      process.exitCode = 1;
    } finally {
      clearTimeout(forceTimer);
    }
    if (exitCode !== 0) {
      process.exit(process.exitCode || exitCode);
    }
  })();
  return shutdownPromise;
}

process.on("unhandledRejection", (reason) => {
  const safeMsg = redactDiagnosticError(reason, { knownSecrets: KNOWN_SECRETS });
  sharedRuntimeStatus.recordUnhandledError(safeMsg);
  app.log.error({ err: safeMsg }, "unhandled promise rejection");
});

process.on("uncaughtException", (error) => {
  const safeMsg = redactDiagnosticError(error, { knownSecrets: KNOWN_SECRETS });
  sharedRuntimeStatus.recordUnhandledError(safeMsg);
  app.log.fatal({ err: safeMsg }, "uncaught exception; initiating shutdown");
  void shutdown("uncaughtException", 1);
});

process.once("SIGINT", () => void shutdown("SIGINT", 0));
process.once("SIGTERM", () => void shutdown("SIGTERM", 0));

if (resendConfigurationStatus.configured && !resendConfigurationStatus.valid) {
  app.log.warn(
    { issues: resendConfigurationStatus.issues },
    "Resend email configuration has validation issues"
  );
} else if (resendConfigurationStatus.warnings.length > 0) {
  app.log.warn({ warnings: resendConfigurationStatus.warnings }, "Resend email configuration notice");
}

let databaseReady = false;
if (isDatabaseConfigured) {
  try {
    await enqueueRecurringJobs({
      collectionIntervalSeconds: config.NEWS_COLLECTION_INTERVAL_SECONDS,
      dailyBriefTime: config.DAILY_BRIEF_LOCAL_TIME,
      timeZone: config.OWNER_TIME_ZONE,
    });
    databaseReady = true;
    sharedRuntimeStatus.setDatabaseStatus("ready");
  } catch (err) {
    const safeMsg = redactSensitiveText(err, { knownSecrets: KNOWN_SECRETS });
    sharedRuntimeStatus.setDatabaseStatus("unavailable", safeMsg);
    app.log.warn(
      { err: safeMsg },
      "Database unavailable during startup — continuing without recurring scheduler"
    );
  }
} else {
  sharedRuntimeStatus.setDatabaseStatus("mocked");
  app.log.warn("DATABASE_URL is not configured — running with mock database; scheduler disabled");
}

try {
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
} catch (err) {
  app.log.error(
    { err: redactDiagnosticError(err, { knownSecrets: KNOWN_SECRETS }) },
    "server startup failed"
  );
  await app.close().catch(() => {});
  process.exit(1);
}

if (databaseReady) {
  sharedRuntimeStatus.setSchedulerStatus("running");
  scheduler.start();
}

if (config.TELEGRAM_MODE === "polling") {
  if (isTelegramConfigured && !telegramPollerStarted) {
    telegramPollerStarted = true;
    sharedRuntimeStatus.setTelegramStatus("starting");
    try {
      await bot.init();
      telegramRunner = run(bot);
      sharedRuntimeStatus.setTelegramStatus("active");
      void telegramRunner
        .task()
        ?.then(() => {
          if (!isShuttingDown) {
            sharedRuntimeStatus.setTelegramStatus(
              "stopped",
              "Telegram polling runner stopped unexpectedly"
            );
            app.log.warn("Telegram polling runner stopped unexpectedly");
          }
        })
        .catch((runnerErr) => {
          const message = redactSensitiveText(runnerErr, { knownSecrets: KNOWN_SECRETS });
          const state = /409|Conflict|getUpdates|terminated by other getUpdates/i.test(message)
            ? "conflict"
            : "error";
          sharedRuntimeStatus.setTelegramStatus(state, message);
          app.log.error({ err: message }, "Telegram polling runner stopped with error");
        });
      app.log.info(`Telegram polling started as @${bot.botInfo.username}`);
    } catch (err) {
      telegramPollerStarted = false;
      const message = redactSensitiveText(err, { knownSecrets: KNOWN_SECRETS });
      if (/409|Conflict|getUpdates|terminated by other getUpdates/i.test(message)) {
        sharedRuntimeStatus.setTelegramStatus("conflict", "Telegram polling conflict (409)");
        app.log.warn(
          "Telegram polling conflict (409): another getUpdates poller is active; PIOS HTTP server remains available"
        );
      } else {
        sharedRuntimeStatus.setTelegramStatus("error", message);
        app.log.warn(
          { err: message },
          "Telegram polling could not start — continuing with HTTP server only"
        );
      }
    }
  } else if (!isTelegramConfigured) {
    if (!telegramConfigurationIssue) {
      sharedRuntimeStatus.setTelegramStatus("disabled");
    }
    app.log.warn("TELEGRAM_BOT_TOKEN or TELEGRAM_OWNER_CHAT_ID1 not configured — polling skipped");
  }
}