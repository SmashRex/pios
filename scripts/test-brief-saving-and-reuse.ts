import { eq, inArray } from "drizzle-orm";
import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const fetchTrap = installNoExternalFetchTrap("test-brief-saving-and-reuse");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { briefItems, briefs },
  { findStoriesForBrief },
  { findRecentBrief, saveBrief },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
  import("../src/brief/find-stories-for-brief.js"),
  import("../src/brief/save-and-reuse-briefs.js"),
]);

const createdIds: string[] = [];

try {
  await assertDisposableTestDatabase(db);
  const before = await findStoriesForBrief({ hours: 24 * 30 });
  const first = before[0];
  if (!first) throw new Error("no stored stories from the last 30 days to test with");

  const briefId = await saveBrief({
    messageText: "TEST BRIEF",
    storiesOffered: before.length,
    modelId: "test-model",
    promptVersion: 0,
    picks: [{ story: first, category: "AI", line: "test line" }],
  });
  createdIds.push(briefId);

  const after = await findStoriesForBrief({ hours: 24 * 30 });
  console.log("1) briefed story is left out next time ->", !after.some((s) => s.id === first.id), "(expect true)");
  console.log("2) other stories are unaffected ->", after.length === before.length - 1, "(expect true)");

  const items = await db.select().from(briefItems).where(eq(briefItems.briefId, briefId));
  console.log(
    "3) item saved with a copy of the story ->",
    items.length === 1 && items[0]?.position === 1 && items[0]?.title === first.title && items[0]?.url === first.url && items[0]?.category === "AI" && items[0]?.line === "test line",
    "(expect true)"
  );

  const now = new Date();
  const recent = await findRecentBrief(now);
  console.log("4) recent brief is found ->", recent?.id === briefId, "(expect true)");

  const later = await findRecentBrief(new Date(now.getTime() + 7 * 3_600_000));
  console.log("5) seven hours later it is too old ->", later === null, "(expect true)");

  const emptyId = await saveBrief({
    messageText: "",
    storiesOffered: 4,
    modelId: "test-model",
    promptVersion: 0,
    picks: [],
  });
  createdIds.push(emptyId);
  const latest = await findRecentBrief(new Date());
  console.log("6) an empty brief is saved and found ->", latest?.id === emptyId && latest.messageText === "", "(expect true)");
} finally {
  if (createdIds.length > 0) {
    await db.delete(briefs).where(inArray(briefs.id, createdIds)).catch(() => {});
  }
  await pool.end().catch(() => {});
  fetchTrap.restore();
}