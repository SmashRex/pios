import type { Context } from "grammy";
import { db } from "../db/client.js";
import { telegramMessages } from "../db/schema.js";
import { isOverlapped } from "./track-overlapping-messages.js";
import { toTelegramHtml } from "../intelligence/interaction/response-formatter.js";
import { redactSensitiveText } from "../security/redact-error.js";
import { splitTelegramMessage, TELEGRAM_HARD_MAX_CHARS } from "./message-splitter.js";

export class TelegramDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TelegramDeliveryError";
  }
}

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

// Sends a reply (splitting safely if longer than Telegram's 4,096-character limit)
// and saves every sent part so later replies can be understood.
// Only the first part quotes the original message when messages overlapped.
export async function replyAndStore(
  ctx: Context,
  text: string,
  options: { disableLinkPreview?: boolean; plainText?: boolean } = {}
) {
  const incomingMessageId = ctx.message?.message_id;
  const chatId = ctx.chat?.id;
  const quote = Boolean(
    incomingMessageId && chatId && isOverlapped(chatId, incomingMessageId)
  );
  const useHtml = !options.plainText && text.includes("**");
  const chunks = splitTelegramMessage(text, { htmlMode: useHtml });

  let firstSent: Awaited<ReturnType<Context["reply"]>> | undefined;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!;
    const shouldQuote = quote && i === 0 && Boolean(incomingMessageId);
    const chunkOptions = {
      ...(options.disableLinkPreview ? { link_preview_options: { is_disabled: true } } : {}),
      ...(shouldQuote
        ? {
            reply_parameters: {
              message_id: incomingMessageId!,
              allow_sending_without_reply: true,
            },
          }
        : {}),
    };

    let sent;
    try {
      const renderedHtml = useHtml && chunk.includes("**") ? toTelegramHtml(chunk) : null;
      if (renderedHtml && renderedHtml.length <= TELEGRAM_HARD_MAX_CHARS) {
        try {
          sent = await ctx.reply(renderedHtml, {
            ...chunkOptions,
            parse_mode: "HTML",
          });
        } catch (htmlErr) {
          const msg = htmlErr instanceof Error ? htmlErr.message : String(htmlErr);
          const isParseError = /can't parse entities|unsupported start tag|unexpected end tag|parse|entity|html/i.test(msg);
          if (!isParseError) {
            throw htmlErr;
          }
          const fallbackPlain = chunk.replace(/\*\*([^*\n]+)\*\*/g, "$1");
          sent = await ctx.reply(fallbackPlain, chunkOptions);
        }
      } else {
        const plainChunk = useHtml ? chunk.replace(/\*\*([^*\n]+)\*\*/g, "$1") : chunk;
        sent = await ctx.reply(plainChunk, chunkOptions);
      }
    } catch (err) {
      const reason = redactSensitiveText(err);
      throw new TelegramDeliveryError(
        chunks.length > 1
          ? `Telegram send failed on part ${i + 1}/${chunks.length}: ${reason}`
          : reason
      );
    }

    if (!firstSent) firstSent = sent;

    try {
      await db
        .insert(telegramMessages)
        .values({
          direction: "out",
          chatId: sent.chat.id,
          messageId: sent.message_id,
          replyToMessageId: shouldQuote ? (incomingMessageId ?? null) : null,
          text: chunk,
        })
        .onConflictDoNothing();
    } catch (err) {
      console.warn(
        "[telegram] outgoing message delivered but persistence failed:",
        redactSensitiveText(err)
      );
    }
  }

  return firstSent!;
}