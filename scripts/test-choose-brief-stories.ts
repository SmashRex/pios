import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const allowLive = process.argv.includes("--live") || process.env.PIOS_ALLOW_LIVE_TESTS === "true";
const fetchTrap = allowLive ? null : installNoExternalFetchTrap("test-choose-brief-stories");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { findStoriesForBrief },
  { chooseStoriesForBrief, parseStoryPicks },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/brief/find-stories-for-brief.js"),
  import("../src/brief/choose-stories-for-brief.js"),
]);

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(ok ? "PASS" : "FAIL", "-", label, ok ? "" : `| got ${JSON.stringify(actual)}`);
}

const pick = (id: number) => ({ id, category: "AI", line: "Line." });

check("valid answer", parseStoryPicks(JSON.stringify({ picks: [pick(2), pick(1)] }), 5)?.length, 2);
check("fenced answer", parseStoryPicks("```json\n" + JSON.stringify({ picks: [pick(1)] }) + "\n```", 5)?.length, 1);
check("nothing picked is valid", parseStoryPicks('{"picks":[]}', 5), []);
check("number outside the list", parseStoryPicks(JSON.stringify({ picks: [pick(9)] }), 5), null);
check("same story twice", parseStoryPicks(JSON.stringify({ picks: [pick(1), pick(1)] }), 5), null);
check("more than seven picks", parseStoryPicks(JSON.stringify({ picks: [1, 2, 3, 4, 5, 6, 7, 8].map(pick) }), 9), null);
check("unknown category", parseStoryPicks(JSON.stringify({ picks: [{ id: 1, category: "Sports", line: "x" }] }), 5), null);
check("missing line", parseStoryPicks(JSON.stringify({ picks: [{ id: 1, category: "AI" }] }), 5), null);
check("line too long", parseStoryPicks(JSON.stringify({ picks: [{ id: 1, category: "AI", line: "x".repeat(250) }] }), 5), null);
check("not JSON", parseStoryPicks("here are my picks", 5), null);
console.log(failures === 0 ? "answer checker: all passed\n" : `answer checker: ${failures} failed\n`);

try {
  await assertDisposableTestDatabase(db);
  const stories = await findStoriesForBrief({ hours: 168 });
  console.log(`${stories.length} stories offered to the AI`);

  if (allowLive) {
    const result = await chooseStoriesForBrief(stories);
    console.log(`chosen by ${result.modelId} (${result.tier} tier, prompt v${result.promptVersion})`);

    result.picks.forEach((p, i) => {
      console.log(`\n${i + 1}. [${p.category}] ${p.story.source} | ${p.story.title}`);
      console.log(`   summary: ${(p.story.summary ?? "none").slice(0, 160)}`);
      console.log(`   line: ${p.line}`);
    });
  } else {
    console.log("Live chooseStoriesForBrief call skipped (pass --live to authorize real provider request)");
  }
} finally {
  await pool.end().catch(() => {});
  fetchTrap?.restore();
}