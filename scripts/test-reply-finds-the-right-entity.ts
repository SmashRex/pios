import { eq } from "drizzle-orm";
import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const fetchTrap = installNoExternalFetchTrap("test-reply-finds-the-right-entity");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { telegramMessageEntityLinks },
  { findEntityForMessage, linkMessageToEntity },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
  import("../src/telegram/message-entity-links.js"),
]);

const FAKE_CHAT_ID = 1;

try {
  await assertDisposableTestDatabase(db);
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
    .where(eq(telegramMessageEntityLinks.entityType, "test_entity"))
    .catch(() => {});
  await pool.end().catch(() => {});
  fetchTrap.restore();
}