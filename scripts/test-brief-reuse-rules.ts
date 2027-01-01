import { inArray } from "drizzle-orm";
import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const fetchTrap = installNoExternalFetchTrap("test-brief-reuse-rules");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { briefs },
  { findStoriesForBrief },
  { getBrief },
  { saveBrief },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
  import("../src/brief/find-stories-for-brief.js"),
  import("../src/brief/get-brief.js"),
  import("../src/brief/save-and-reuse-briefs.js"),
]);

const createdIds: string[] = [];

try {
  await assertDisposableTestDatabase(db);
  const count = (await findStoriesForBrief()).length;

  createdIds.push(
    await saveBrief({ messageText: "", storiesOffered: count, modelId: "test-model", promptVersion: 0, picks: [] })
  );
  const emptyAgain = await getBrief();
  console.log(
    "1) empty brief and no new stories ->",
    emptyAgain.text === null && emptyAgain.note.includes("empty"),
    "(expect true)"
  );

  createdIds.push(
    await saveBrief({ messageText: "TEST BRIEF", storiesOffered: count, modelId: "test-model", promptVersion: 0, picks: [] })
  );
  const reused = await getBrief();
  console.log("2) non-empty brief is reused ->", reused.text === "TEST BRIEF", "(expect true)");
} finally {
  if (createdIds.length > 0) {
    await db.delete(briefs).where(inArray(briefs.id, createdIds)).catch(() => {});
  }
  await pool.end().catch(() => {});
  fetchTrap.restore();
}