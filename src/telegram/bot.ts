import { Bot } from "grammy";
import { config } from "../config.js";
import { saveIncoming, replyAndStore } from "./store.js";
import { handleTextMessage } from "./handle-text-message.js";
import { finishWorkingOnMessage, startWorkingOnMessage } from "./track-overlapping-messages.js";
import { sequentialize } from "@grammyjs/runner";
import { buildBrief } from "../brief/build-brief.js";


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

  // 1b. Note which messages are being worked on, so replies can be tagged when messages overlap.
  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id;
    const messageId = ctx.message?.message_id;
    if (!chatId || !messageId) return next();

    startWorkingOnMessage(chatId, messageId);
    try {
      await next();
    } finally {
      finishWorkingOnMessage(chatId, messageId);
    }
  });

    // 1c. Handle one message at a time per chat, in the order they arrived (a queue).
  bot.use(sequentialize((ctx) => ctx.chat?.id.toString()));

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

  bot.command("brief", async (ctx) => {
    await ctx.replyWithChatAction("typing").catch(() => {});
    try {
      const brief = await buildBrief();
      console.log(
        `[brief] ${brief.storyCount} stories offered, ${brief.picked} picked (${brief.modelId ?? "no AI call"})`
      );
      if (!brief.text) {
        return replyAndStore(ctx, "Nothing from the last 24 hours looked worth your attention.");
      }
      return replyAndStore(ctx, brief.text, { disableLinkPreview: true });
    } catch (e) {
      console.error("[brief] failed:", (e as Error).message);
      return replyAndStore(ctx, "I couldn't build the brief right now. Please try again in a few minutes.");
    }
  });

  bot.on("message:text", (ctx) => handleTextMessage(ctx));

  bot.catch((err) => {
    console.error("Telegram bot error:", err.message);
  });

  return bot;
}