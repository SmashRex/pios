import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { telegramMessageEntityLinks } from "../src/db/schema.js";
import {
  linkMessageToEntity,
  findEntityForMessage,
} from "../src/telegram/message-entity-links.js";

const FAKE_CHAT_ID = 1;

try {
  await linkMessageToEntity({
    chatId: FAKE_CHAT_ID,
    messageId: 888001,
    entityType: "test_entity",
    entityId: "fake-123",
  });

  const linked = await findEntityForMessage(FAKE_CHAT_ID, 888001);
  console.log("linked message ->", linked, "(expect test_entity / fake-123)");

  const unlinked = await findEntityForMessage(FAKE_CHAT_ID, 888002);
  console.log("unlinked message ->", unlinked, "(expect null)");
} finally {
  await db
    .delete(telegramMessageEntityLinks)
    .where(eq(telegramMessageEntityLinks.entityType, "test_entity"));
  await pool.end();
}