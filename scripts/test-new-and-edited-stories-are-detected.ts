import { desc, eq, inArray } from "drizzle-orm";
import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const allowLive = process.argv.includes("--live") || process.env.PIOS_ALLOW_LIVE_TESTS === "true";
const fetchTrap = allowLive ? null : installNoExternalFetchTrap("test-new-and-edited-stories-are-detected");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { newsItems, newsSources },
  { checkSource },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
  import("../src/news/check-one-source.js"),
]);

const SOURCE_NAME = "Node.js blog";

try {
  await assertDisposableTestDatabase(db);
  if (!allowLive) {
    throw new Error(
      "Refusing destructive feed-mutation test without --live / PIOS_ALLOW_LIVE_TESTS=true (deletes and edits real news_items rows during test)."
    );
  }
  const [source] = await db.select().from(newsSources).where(eq(newsSources.name, SOURCE_NAME));
  if (!source) throw new Error(`${SOURCE_NAME} is not in news_sources`);

  const newest = await db
    .select({ id: newsItems.id, canonicalUrl: newsItems.canonicalUrl, title: newsItems.title })
    .from(newsItems)
    .where(eq(newsItems.sourceId, source.id))
    .orderBy(desc(newsItems.publishedAt))
    .limit(3);

  const toDelete = newest.slice(0, 2);
  const toEdit = newest[2];
  if (toDelete.length < 2 || !toEdit) throw new Error("need at least 3 stored stories");

  // Simulate: two stories we have never seen, and one story that was edited.
  await db.delete(newsItems).where(inArray(newsItems.id, toDelete.map((s) => s.id)));
  await db
    .update(newsItems)
    .set({ title: "EDITED FOR TEST", contentHash: "fake-hash-for-test" })
    .where(eq(newsItems.id, toEdit.id));

  const result = await checkSource(source);
  console.log("check result ->", result.outcome, "| added:", result.added, "| changed:", result.changed);
  console.log("expect: ok | added: 2 | changed: 1");

  const readded = await db
    .select({ title: newsItems.title, foundAtSetup: newsItems.foundAtSetup })
    .from(newsItems)
    .where(inArray(newsItems.canonicalUrl, toDelete.map((s) => s.canonicalUrl)));
  console.log(
    "re-added stories are flagged as NEW (found_at_setup false):",
    readded.length === 2 && readded.every((r) => r.foundAtSetup === false),
    "(expect true)"
  );

  const [restored] = await db
    .select({ title: newsItems.title })
    .from(newsItems)
    .where(eq(newsItems.id, toEdit.id));
  console.log("edited title was restored by the check:", restored?.title !== "EDITED FOR TEST", "(expect true)");

  // Cleanup: these stories are not really new, so mark them as found at setup again.
  await db
    .update(newsItems)
    .set({ foundAtSetup: true })
    .where(inArray(newsItems.canonicalUrl, toDelete.map((s) => s.canonicalUrl)));
  console.log("cleanup done");
} finally {
  await pool.end().catch(() => {});
  fetchTrap?.restore();
}