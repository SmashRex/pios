import { Bot } from "grammy";
import { config } from "../config.js";
import { saveIncoming, replyAndStore } from "./store.js";
import { findEntityForMessage } from "./message-entity-links.js";

export function buildBot() {
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);

  // 1. Only the owner's chat may use the bot. Everyone else is ignored.
  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id;
    console.log(`update ${ctx.update.update_id} from chat ${chatId}`);

    if (chatId !== config.TELEGRAM_OWNER_CHAT_ID) {
      console.warn(`ignored update from unauthorized chat ${chatId}`);
      return;
    }

    await next();
  });

  // 2. Save the message. If we have already seen it, stop here.
  bot.use(async (ctx, next) => {
    const isNew = await saveIncoming(ctx);
    if (!isNew) {
      console.log(`duplicate update ${ctx.update.update_id} skipped`);
      return;
    }
    await next();
  });

  bot.command("start", (ctx) =>
    replyAndStore(
      ctx,
      `Personal Intelligence OS is online.\nYour chat ID is ${ctx.chat.id}.`
    )
  );

    bot.on("message:text", async (ctx) => {
    const repliedTo = ctx.message.reply_to_message?.message_id;

    if (repliedTo) {
      const entity = await findEntityForMessage(ctx.chat.id, repliedTo);
      if (entity) {
        return replyAndStore(
          ctx,
          `You replied about: ${entity.entityType} / ${entity.entityId}`
        );
      }
      return replyAndStore(ctx, "You replied to a message that isn't linked to anything.");
    }

    return replyAndStore(ctx, `You said: ${ctx.message.text}`);
  });

  bot.catch((err) => {
    console.error("Telegram bot error:", err.message);
  });

  return bot;
}