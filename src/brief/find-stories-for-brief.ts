import { and, desc, eq, gte, lte, notExists, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { briefItems, newsItems, newsSources } from "../db/schema.js";

export type BriefCandidate = {
  id: string;
  source: string;
  trustTier: number;
  title: string;
  summary: string | null;
  url: string;
  publishedAt: Date;
};

// Stories published in the last N hours, official sources first, then newest.
// Stories without a publish date are left out, because we cannot say when they appeared.
// Stories that already appeared in an earlier brief are left out too.
export async function findStoriesForBrief(
  options: { hours?: number; now?: Date } = {}
): Promise<BriefCandidate[]> {
  const hours = options.hours ?? 24;
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - hours * 3_600_000);
  const tolerance = new Date(now.getTime() + 5 * 60_000); // ignore stories dated in the future

  const rows = await db
    .select({
      id: newsItems.id,
      source: newsSources.name,
      trustTier: newsSources.trustTier,
      title: newsItems.title,
      summary: newsItems.summary,
      url: newsItems.url,
      publishedAt: newsItems.publishedAt,
    })
    .from(newsItems)
    .innerJoin(newsSources, eq(newsItems.sourceId, newsSources.id))
    .where(
      and(
        eq(newsSources.enabled, true),
        gte(newsItems.publishedAt, since),
        lte(newsItems.publishedAt, tolerance),
        notExists(
          db
            .select({ one: sql`1` })
            .from(briefItems)
            .where(eq(briefItems.newsItemId, newsItems.id))
        )
      )
    )
    .orderBy(newsSources.trustTier, desc(newsItems.publishedAt));

  return rows.map((r) => ({ ...r, publishedAt: r.publishedAt as Date }));
}