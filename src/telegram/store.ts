import type { Context } from "grammy";
import { db } from "../db/client.js";
import { telegramMessages } from "../db/schema.js";

// Saves an incoming message. Returns false if it was already stored (a duplicate).
export async function saveIncoming(ctx: Context): Promise<boolean> {
  const msg = ctx.message;
  if (!msg) return true;

  const rows = await db
    .insert(telegramMessages)
    .values({
      direction: "in",
      chatId: msg.chat.id,
      messageId: msg.message_id,
      updateId: ctx.update.update_id,
      replyToMessageId: msg.reply_to_message?.message_id ?? null,
      text: msg.text ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: telegramMessages.id });

  return rows.length > 0;
}

// Sends a reply and saves it, so later replies to it can be understood.
export async function replyAndStore(ctx: Context, text: string) {
  const sent = await ctx.reply(text);

  await db
    .insert(telegramMessages)
    .values({
      direction: "out",
      chatId: sent.chat.id,
      messageId: sent.message_id,
      text,
    })
    .onConflictDoNothing();

  return sent;
}