import { pool } from "../src/db/client.js";
import { findStoriesForBrief } from "../src/brief/find-stories-for-brief.js";

const hoursArg = process.argv.find((a) => a.startsWith("--hours="));
const hours = hoursArg ? Number(hoursArg.split("=")[1]) : 24;

try {
  const stories = await findStoriesForBrief({ hours });
  console.log(`stories published in the last ${hours} hours: ${stories.length}`);

  const perSource = new Map<string, number>();
  for (const s of stories) perSource.set(s.source, (perSource.get(s.source) ?? 0) + 1);
  console.table([...perSource].map(([source, stories]) => ({ source, stories })));

  console.table(
    stories.slice(0, 15).map((s) => ({
      source: s.source,
      tier: s.trustTier,
      published: s.publishedAt.toISOString().slice(0, 16),
      title: s.title.slice(0, 50),
    }))
  );
} finally {
  await pool.end();
}