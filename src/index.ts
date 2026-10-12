import { config } from "./config.js";
import { buildServer } from "./server.js";
import { buildBot } from "./telegram/bot.js";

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
  bot
    .start({
      onStart: (info) =>
        app.log.info(`Telegram polling started as @${info.username}`),
    })
    .catch((err) => app.log.error(err));
}