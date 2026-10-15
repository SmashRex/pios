import { formatBriefMessage } from "../src/brief/format-brief-message.js";
import type { BriefCandidate } from "../src/brief/find-stories-for-brief.js";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(ok ? "PASS" : "FAIL", "-", label, ok ? "" : `| got ${JSON.stringify(actual)}`);
}

const story = (n: number, title = `Story ${n}`): BriefCandidate => ({
  id: `id-${n}`,
  source: "Node.js blog",
  trustTier: 1,
  title,
  summary: null,
  url: `https://example.com/story-${n}`,
  publishedAt: new Date("2026-10-14T03:00:00Z"),
});

const two = formatBriefMessage(
  [
    { story: story(1), why: "Reason one" },
    { story: story(2), why: "Reason two" },
  ],
  new Date("2026-10-14T07:00:00Z")
);

console.log("\n--- sample message ---\n" + two + "\n--- end ---\n");

check("nothing picked gives no message", formatBriefMessage([]), null);
check("starts with the date line", two?.startsWith("Morning brief for"), true);
check("contains both links", two?.includes("https://example.com/story-1") && two?.includes("https://example.com/story-2"), true);
check("two analysis labels", (two?.match(/Why it may matter to you:/g) ?? []).length, 2);
check("official source is labeled", two?.includes("(official source)"), true);
check("has the analysis footer", two?.includes("AI's analysis"), true);

const long = formatBriefMessage(
  [1, 2, 3, 4, 5].map((n) => ({ story: story(n, "T".repeat(300)), why: "w".repeat(200) }))
);
check("stays under Telegram's limit", (long?.length ?? 0) <= 4096, true);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);