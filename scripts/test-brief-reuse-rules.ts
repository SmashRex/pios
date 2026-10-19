import { inArray } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { briefs } from "../src/db/schema.js";
import { findStoriesForBrief } from "../src/brief/find-stories-for-brief.js";
import { getBrief } from "../src/brief/get-brief.js";
import { saveBrief } from "../src/brief/save-and-reuse-briefs.js";

const createdIds: string[] = [];

try {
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
    await db.delete(briefs).where(inArray(briefs.id, createdIds));
  }
  await pool.end();
}