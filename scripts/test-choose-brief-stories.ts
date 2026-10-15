import { pool } from "../src/db/client.js";
import { findStoriesForBrief } from "../src/brief/find-stories-for-brief.js";
import { chooseStoriesForBrief, parseStoryPicks } from "../src/brief/choose-stories-for-brief.js";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(ok ? "PASS" : "FAIL", "-", label, ok ? "" : `| got ${JSON.stringify(actual)}`);
}

check("valid answer", parseStoryPicks('{"picks":[{"id":2,"why":"a"},{"id":1,"why":"b"}]}', 5)?.length, 2);
check("fenced answer", parseStoryPicks('```json\n{"picks":[{"id":1,"why":"a"}]}\n```', 5)?.length, 1);
check("nothing picked is valid", parseStoryPicks('{"picks":[]}', 5), []);
check("number outside the list", parseStoryPicks('{"picks":[{"id":9,"why":"a"}]}', 5), null);
check("same story twice", parseStoryPicks('{"picks":[{"id":1,"why":"a"},{"id":1,"why":"b"}]}', 5), null);
check("more than five picks", parseStoryPicks(JSON.stringify({ picks: [1, 2, 3, 4, 5, 6].map((id) => ({ id, why: "x" })) }), 9), null);
check("reason too long", parseStoryPicks(JSON.stringify({ picks: [{ id: 1, why: "x".repeat(300) }] }), 5), null);
check("not JSON", parseStoryPicks("here are my picks", 5), null);
console.log(failures === 0 ? "answer checker: all passed\n" : `answer checker: ${failures} failed\n`);

try {
  const stories = await findStoriesForBrief();
  console.log(`${stories.length} stories offered to the AI`);

  const result = await chooseStoriesForBrief(stories);
  console.log(`chosen by ${result.modelId} (${result.tier} tier, prompt v${result.promptVersion})`);

result.picks.forEach((p, i) => {
    console.log(`\n${i + 1}. ${p.story.source} | ${p.story.title}`);
    console.log(`   summary: ${(p.story.summary ?? "none").slice(0, 200)}`);
    console.log(`   why: ${p.why}`);
  });
} finally {
  await pool.end();
}