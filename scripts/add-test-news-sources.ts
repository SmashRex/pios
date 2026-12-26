import { db, pool } from "../src/db/client.js";
import { newsSources } from "../src/db/schema.js";

const SOURCES = [
  { name: "Node.js blog", feedUrl: "https://nodejs.org/en/feed/blog.xml", trustTier: 1 },
  { name: "TypeScript blog", feedUrl: "https://devblogs.microsoft.com/typescript/feed/", trustTier: 1 },
  { name: "OpenAI news", feedUrl: "https://openai.com/news/rss.xml", trustTier: 1 },
  { name: "Google DeepMind blog", feedUrl: "https://deepmind.google/blog/rss.xml", trustTier: 1 },
  // NITDA (https://nitda.gov.ng/feed/) migrated to Next.js HTML (/media/news) with no RSS feed;
  // FMCIDE is NITDA's supervising Nigerian Federal Ministry and publishes valid RSS/Atom XML.
  { name: "FMCIDE Nigeria", feedUrl: "https://fmcide.gov.ng/feed/", trustTier: 1 },
  { name: "TechCabal", feedUrl: "https://techcabal.com/feed/", trustTier: 2 },
  { name: "NASA", feedUrl: "https://www.nasa.gov/feed/", trustTier: 1 },
  { name: "WHO news", feedUrl: "https://www.who.int/rss-feeds/news-english.xml", trustTier: 1 },
  { name: "BBC News Africa", feedUrl: "https://feeds.bbci.co.uk/news/world/africa/rss.xml", trustTier: 2 },
];

try {
  const added = await db
    .insert(newsSources)
    .values(SOURCES)
    .onConflictDoNothing()
    .returning({ name: newsSources.name });
  console.log(`added ${added.length} new sources (existing ones are skipped)`);

  const rows = await db
    .select({
      name: newsSources.name,
      trustTier: newsSources.trustTier,
      enabled: newsSources.enabled,
      checkEveryMinutes: newsSources.checkEveryMinutes,
    })
    .from(newsSources)
    .orderBy(newsSources.name);
  console.table(rows);
} finally {
  await pool.end();
}