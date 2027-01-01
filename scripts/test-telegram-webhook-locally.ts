import { eq, inArray } from "drizzle-orm";
import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const allowLive = process.argv.includes("--live") || process.env.PIOS_ALLOW_LIVE_TESTS === "true";
const fetchTrap = allowLive ? null : installNoExternalFetchTrap("test-telegram-webhook-locally");
prepareIsolatedDbEnv();

const [
  { config },
  { db, pool },
  { telegramMessages },
] = await Promise.all([
  import("../src/config.js"),
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
]);

const url = `http://localhost:${config.PORT}/webhooks/telegram`;
const FAKE_UPDATE_ID = 900000001;

const fakeUpdate = {
  update_id: FAKE_UPDATE_ID,
  message: {
    message_id: 999001,
    date: Math.floor(Date.now() / 1000),
    chat: { id: config.TELEGRAM_OWNER_CHAT_ID1, type: "private" },
    from: { id: config.TELEGRAM_OWNER_CHAT_ID1, is_bot: false, first_name: "Test" },
    text: "webhook test",
  },
};

async function send(secret: string | null) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (secret) headers["x-telegram-bot-api-secret-token"] = secret;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(fakeUpdate),
  });
  return res.status;
}

try {
  await assertDisposableTestDatabase(db);
  if (!allowLive) {
    throw new Error(
      "Refusing local webhook POST test without --live / PIOS_ALLOW_LIVE_TESTS=true."
    );
  }
  console.log("no secret:         ", await send(null), "(expect 401)");
  console.log("correct secret:    ", await send(config.TELEGRAM_WEBHOOK_SECRET), "(expect 200)");
  console.log("same update again: ", await send(config.TELEGRAM_WEBHOOK_SECRET), "(expect 200)");

  const saved = await db
    .select()
    .from(telegramMessages)
    .where(eq(telegramMessages.updateId, FAKE_UPDATE_ID));
  console.log("rows saved for this update:", saved.length, "(expect 1)");
} finally {
  await db
    .delete(telegramMessages)
    .where(inArray(telegramMessages.text, ["webhook test", "You said: webhook test"]))
    .catch(() => {});
  await pool.end().catch(() => {});
  fetchTrap?.restore();
}