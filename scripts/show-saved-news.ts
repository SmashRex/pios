import { desc, eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { newsItems, newsSources } from "../src/db/schema.js";

try {
  const perSource = await db
    .select({
      source: newsSources.name,
      stories: sql<number>`count(${newsItems.id})::int`,
      foundAtSetup: sql<number>`count(*) filter (where ${newsItems.foundAtSetup})::int`,
      failures: newsSources.consecutiveFailures,
      lastError: newsSources.lastError,
      hasEtag: sql<boolean>`${newsSources.etag} is not null`,
    })
    .from(newsSources)
    .leftJoin(newsItems, eq(newsItems.sourceId, newsSources.id))
    .groupBy(newsSources.id)
    .orderBy(newsSources.name);
  console.table(perSource);

  const newest = await db
    .select({
      source: newsSources.name,
      title: sql<string>`left(${newsItems.title}, 45)`,
      published: newsItems.publishedAt,
      atSetup: newsItems.foundAtSetup,
    })
    .from(newsItems)
    .innerJoin(newsSources, eq(newsItems.sourceId, newsSources.id))
    .orderBy(desc(sql`coalesce(${newsItems.publishedAt}, ${newsItems.firstSeenAt})`))
    .limit(10);
  console.table(newest);
} finally {
  await pool.end();
}