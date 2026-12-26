import { and, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { telegramMessages } from "../db/schema.js";
import {
  defaultContextStore,
  type MessageContextRecord,
} from "../intelligence/interaction/context-resolver.js";
import { findEntityForMessage } from "./message-entity-links.js";

export type ReplyContext = {
  entity: { entityType: string; entityId: string } | null;
  repliedMessageText: string | null;
  messageContext: MessageContextRecord | null;
};

// Given the message someone replied to, returns its persisted message context (if any),
// the entity it is linked to (if any), and the saved text of that message (if we stored it).
export async function findWhatAReplyRefersTo(
  chatId: number,
  repliedToMessageId: number
): Promise<ReplyContext> {
  const [entity, messageContext, rows] = await Promise.all([
    findEntityForMessage(chatId, repliedToMessageId),
    defaultContextStore.getMessageContext
      ? defaultContextStore.getMessageContext(chatId, repliedToMessageId).catch(() => null)
      : Promise.resolve(null),
    db
      .select({ text: telegramMessages.text })
      .from(telegramMessages)
      .where(
        and(
          eq(telegramMessages.chatId, chatId),
          eq(telegramMessages.messageId, repliedToMessageId)
        )
      )
      .limit(1),
  ]);

  return {
    entity,
    repliedMessageText: rows[0]?.text ?? null,
    messageContext,
  };
}