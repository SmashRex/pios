import { Bot } from "grammy";
import { config } from "../config.js";
import { saveIncoming, replyAndStore } from "./store.js";
import { handleTextMessage } from "./handle-text-message.js";
import { finishWorkingOnMessage, startWorkingOnMessage } from "./track-overlapping-messages.js";
import { sequentialize } from "@grammyjs/runner";
import { getBrief } from "../brief/get-brief.js";
import { linkMessageToEntity } from "./message-entity-links.js";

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

    // "/brief" covers the last 24 hours. "/brief 120" covers the last 120 hours (1 to 168).
    const requested = Number.parseInt(String(ctx.match ?? ""), 10);
    const hours = Number.isInteger(requested) && requested >= 1 && requested <= 168 ? requested : 24;

    try {
      const brief = await getBrief({ hours });
      console.log(`[brief] ${brief.note}`);

      if (!brief.text) {
        return replyAndStore(ctx, `Nothing from the last ${hours} hours looked worth your attention.`);
      }

      const sent = await replyAndStore(ctx, brief.text, { disableLinkPreview: true });
      if (brief.briefId) {
        await linkMessageToEntity({
          chatId: sent.chat.id,
          messageId: sent.message_id,
          entityType: "brief",
          entityId: brief.briefId,
        });
      }
      return sent;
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