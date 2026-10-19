import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { briefItems, newsItems, newsSources } from "../db/schema.js";

// The stored items of one brief, in order. The summary and trust level come from the
// original story, if it still exists.
export async function loadBriefItems(briefId: string) {
  return db
    .select({
      position: briefItems.position,
      title: briefItems.title,
      source: briefItems.source,
      url: briefItems.url,
      publishedAt: briefItems.publishedAt,
      why: briefItems.why,
      summary: newsItems.summary,
      trustTier: newsSources.trustTier,
    })
    .from(briefItems)
    .leftJoin(newsItems, eq(briefItems.newsItemId, newsItems.id))
    .leftJoin(newsSources, eq(newsItems.sourceId, newsSources.id))
    .where(eq(briefItems.briefId, briefId))
    .orderBy(briefItems.position);
}

export type BriefItemDetails = Awaited<ReturnType<typeof loadBriefItems>>[number];