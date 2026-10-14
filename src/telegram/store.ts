import type { Context } from "grammy";
import { db } from "../db/client.js";
import { telegramMessages } from "../db/schema.js";
import { isOverlapped } from "./track-overlapping-messages.js";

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
// The reply quotes the original message only when it is late.
export async function replyAndStore(ctx: Context, text: string) {
  const incomingMessageId = ctx.message?.message_id;
  const chatId = ctx.chat?.id;
  const quote = Boolean(
    incomingMessageId && chatId && isOverlapped(chatId, incomingMessageId)
  );


  const sent = await ctx.reply(
    text,
    quote && incomingMessageId
      ? {
          reply_parameters: {
            message_id: incomingMessageId,
            allow_sending_without_reply: true,
          },
        }
      : undefined
  );

  await db
    .insert(telegramMessages)
    .values({
      direction: "out",
      chatId: sent.chat.id,
      messageId: sent.message_id,
      replyToMessageId: quote ? (incomingMessageId ?? null) : null,
      text,
    })
    .onConflictDoNothing();

  return sent;
}