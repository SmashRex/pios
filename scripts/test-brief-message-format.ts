import { BRIEF_CATEGORIES } from "../src/brief/brief-categories.js";
import { CATEGORY_EMOJI, formatBriefMessage } from "../src/brief/format-brief-message.js";
import type { BriefCandidate } from "../src/brief/find-stories-for-brief.js";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(ok ? "PASS" : "FAIL", "-", label, ok ? "" : `| got ${JSON.stringify(actual)}`);
}

const story = (n: number): BriefCandidate => ({
  id: `id-${n}`,
  source: "Node.js blog",
  trustTier: 1,
  title: `Story ${n}`,
  summary: null,
  url: `https://example.com/story-${n}`,
  publishedAt: new Date("2026-10-14T03:00:00Z"),
});

const picks = [
  { story: story(1), category: "AI" as const, line: "Line one." },
  { story: story(2), category: "Nigeria" as const, line: "Line two." },
];
const now = new Date("2026-10-14T07:00:00Z");
const message = formatBriefMessage(picks, now);

console.log("\n--- sample message ---\n" + message + "\n--- end ---\n");

check("nothing picked gives no message", formatBriefMessage([]), null);
check("daily header", message?.startsWith("Morning brief for"), true);
check("numbered line with emoji and category", message?.includes("1. 🤖 AI: Line one."), true);
check("second line", message?.includes("2. 🇳🇬 Nigeria: Line two."), true);
check("no web addresses", message?.includes("http"), false);
check("tells how to ask for a link", message?.includes("link for 2"), true);
check("custom window header", formatBriefMessage(picks, now, 72)?.includes("last 72 hours"), true);
check(
  "every category has an emoji",
  BRIEF_CATEGORIES.every((c) => Boolean(CATEGORY_EMOJI[c])),
  true
);

const long = formatBriefMessage(
  [1, 2, 3, 4, 5, 6, 7].map((n) => ({ story: story(n), category: "World" as const, line: "x".repeat(400) }))
);
check("stays under Telegram's limit", (long?.length ?? 0) <= 4096, true);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);