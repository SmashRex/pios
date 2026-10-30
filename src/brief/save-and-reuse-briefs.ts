import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "../db/client.js";
import { briefItems, briefs } from "../db/schema.js";
import type { BriefPick } from "./format-brief-message.js";

export const BRIEF_REUSE_HOURS = 6;

// The most recent brief built within the last few hours, or null.
export async function findRecentBrief(now: Date = new Date()) {
  const since = new Date(now.getTime() - BRIEF_REUSE_HOURS * 3_600_000);
  const rows = await db
    .select({
      id: briefs.id,
      messageText: briefs.messageText,
      storiesOffered: briefs.storiesOffered,
      createdAt: briefs.createdAt,
    })
    .from(briefs)
    .where(and(eq(briefs.kind, "daily"), gte(briefs.createdAt, since)))
    .orderBy(desc(briefs.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

// Saves a brief and its numbered items together, or nothing at all.
// An empty message and no picks records "the AI looked and found nothing".
export async function saveBrief(params: {
  messageText: string;
  storiesOffered: number;
  modelId: string | null;
  promptVersion: number | null;
  picks: BriefPick[];
  kind?: string;
}): Promise<string> {
  return db.transaction(async (tx) => {
    const [brief] = await tx
      .insert(briefs)
      .values({
        messageText: params.messageText,
        kind: params.kind ?? "daily",
        storiesOffered: params.storiesOffered,
        modelId: params.modelId,
        promptVersion: params.promptVersion,
      })
      .returning({ id: briefs.id });
    if (!brief) throw new Error("could not save the brief");

    if (params.picks.length > 0) {
      await tx.insert(briefItems).values(
        params.picks.map((pick, index) => ({
          briefId: brief.id,
          position: index + 1,
          newsItemId: pick.story.id,
          title: pick.story.title,
          source: pick.story.source,
          url: pick.story.url,
          publishedAt: pick.story.publishedAt,
          category: pick.category,
          line: pick.line,
        }))
      );
    }

    return brief.id;
  });
}