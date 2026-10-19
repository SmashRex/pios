import { desc, eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { briefItems, briefs } from "../src/db/schema.js";
import { extractReadableText, isSafeToFetch, readStoryPage } from "../src/news/read-story-page.js";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(ok ? "PASS" : "FAIL", "-", label, ok ? "" : `| got ${JSON.stringify(actual)}`);
}

check("normal address is safe", isSafeToFetch("https://nodejs.org/en/blog").safe, true);
check("localhost is blocked", isSafeToFetch("http://localhost:3000/x").safe, false);
check("private ip is blocked", isSafeToFetch("http://192.168.1.5/x").safe, false);
check("ftp is blocked", isSafeToFetch("ftp://example.com/file").safe, false);
check("nonsense is blocked", isSafeToFetch("not a url").safe, false);

const sample = `<html><body>
<nav><p>Home About Contact us today for more information</p></nav>
<article><h1>Big announcement today</h1>
<p>This is the first paragraph of the real story text.</p>
<p>This is the first paragraph of the real story text.</p>
<p>Second paragraph with more detail about the story.</p></article>
<script>var x = "script text should never appear";</script>
</body></html>`;
const text = extractReadableText(sample);
check("article text is kept", text.includes("first paragraph of the real story") && text.includes("Second paragraph"), true);
check("menu and script text are removed", !text.includes("Contact us") && !text.includes("script text"), true);
check("repeated paragraph appears once", text.split("first paragraph").length - 1, 1);
console.log(failures === 0 ? "\nlocal checks: all passed\n" : `\nlocal checks: ${failures} failed\n`);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  const items = await db
    .select({ title: briefItems.title, url: briefItems.url })
    .from(briefItems)
    .innerJoin(briefs, eq(briefItems.briefId, briefs.id))
    .orderBy(desc(briefs.createdAt), briefItems.position)
    .limit(4);

  const rows = [];
  for (const item of items) {
    const result = await readStoryPage(item.url);
    rows.push({
      story: item.title.slice(0, 38),
      readable: result.ok,
      detail: result.ok ? `${result.text.length} chars${result.truncated ? " (cut)" : ""}` : result.reason.slice(0, 70),
      start: result.ok ? result.text.slice(0, 90).replace(/\n/g, " | ") : "",
    });
    await sleep(1000);
  }
  console.table(rows);
} finally {
  await pool.end();
}