import { config } from "./config.js";
import { buildServer } from "./server.js";
import { buildBot } from "./telegram/bot.js";
import { run } from "@grammyjs/runner";

const bot = buildBot();
const app = buildServer(bot);

try {
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Local development uses long polling. In production we'll switch to a webhook.
if (config.TELEGRAM_MODE === "polling") {
  await bot.init();
  run(bot);
  app.log.info(`Telegram polling started as @${bot.botInfo.username}`);
}