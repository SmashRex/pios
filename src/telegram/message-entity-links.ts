import { and, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { telegramMessageEntityLinks } from "../db/schema.js";

// Records that a Telegram message is about one entity (a research item, a job, ...).
// If this message is already linked, the existing link is kept.
export async function linkMessageToEntity(params: {
  chatId: number;
  messageId: number;
  entityType: string;
  entityId: string;
}) {
  await db
    .insert(telegramMessageEntityLinks)
    .values(params)
    .onConflictDoNothing();
}

// Finds what a message is about. Returns null if it isn't linked to anything.
export async function findEntityForMessage(chatId: number, messageId: number) {
  const rows = await db
    .select({
      entityType: telegramMessageEntityLinks.entityType,
      entityId: telegramMessageEntityLinks.entityId,
    })
    .from(telegramMessageEntityLinks)
    .where(
      and(
        eq(telegramMessageEntityLinks.chatId, chatId),
        eq(telegramMessageEntityLinks.messageId, messageId)
      )
    )
    .limit(1);

  return rows[0] ?? null;
}