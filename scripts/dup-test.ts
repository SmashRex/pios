import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { telegramMessages } from "../src/db/schema.js";

const TEST_UPDATE_ID = 999999999001;

const row = {
  direction: "in",
  chatId: 1,
  messageId: 1,
  updateId: TEST_UPDATE_ID,
  text: "dup test",
};

async function insertOnce() {
  const rows = await db
    .insert(telegramMessages)
    .values(row)
    .onConflictDoNothing()
    .returning({ id: telegramMessages.id });
  return rows.length;
}

try {
  const first = await insertOnce();
  const second = await insertOnce();
  console.log("first insert accepted rows:", first, "(expect 1)");
  console.log("second insert accepted rows:", second, "(expect 0)");
} finally {
  await db
    .delete(telegramMessages)
    .where(eq(telegramMessages.updateId, TEST_UPDATE_ID));
  await pool.end();
}
