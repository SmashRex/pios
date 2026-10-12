import { Bot } from "grammy";
import { config } from "../config.js";

export function buildBot() {
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);

    // Only the owner's chat may use the bot. Everyone else is ignored.
  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id;
    console.log(`update ${ctx.update.update_id} from chat ${chatId}`);

    if (chatId !== config.TELEGRAM_OWNER_CHAT_ID) {
      console.warn(`ignored update from unauthorized chat ${chatId}`);
      return;
    }

    await next();
  });
  
  bot.command("start", (ctx) =>
    ctx.reply(
      `Personal Intelligence OS is online.\nYour chat ID is ${ctx.chat.id}.`
    )
  );

  bot.on("message:text", (ctx) => ctx.reply(`You said: ${ctx.message.text}`));

  bot.catch((err) => {
    console.error("Telegram bot error:", err.message);
  });

  return bot;
}