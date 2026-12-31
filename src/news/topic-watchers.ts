import { and, desc, eq, gte } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db } from "../db/client.js";
import {
  newsItems,
  newsSources,
  topicWatcherMatches,
  topicWatchers,
} from "../db/schema.js";
import { findMatchingKeywords, normalizeKeywords } from "./topic-matching.js";

export type TopicWatcher = typeof topicWatchers.$inferSelect;

export async function createTopicWatcher(nameInput: string, keywordInput: string[]) {
  const name = nameInput.trim();
  if (name.length < 2 || name.length > 80) throw new Error("Watcher name must be 2-80 characters");
  const keywords = normalizeKeywords(keywordInput);
  const inserted = await db
    .insert(topicWatchers)
    .values({ name, keywords })
    .onConflictDoNothing({ target: topicWatchers.name })
    .returning();
  if (!inserted[0]) throw new Error("A watcher with that name already exists");
  return inserted[0];
}

export async function listTopicWatchers() {
  return db.select().from(topicWatchers).orderBy(topicWatchers.name);
}

export async function deleteTopicWatcher(name: string): Promise<boolean> {
  const deleted = await db
    .delete(topicWatchers)
    .where(eq(topicWatchers.name, name.trim()))
    .returning({ id: topicWatchers.id });
  return deleted.length > 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidTopicWatchId(id: string): boolean {
  return typeof id === "string" && UUID_RE.test(id.trim());
}

export type ExpectedTopicWatchSnapshot = {
  name?: string;
  keywords?: string[];
  enabled?: boolean;
};

export function buildTopicWatchDeleteConditions(
  id: string,
  expected?: ExpectedTopicWatchSnapshot
) {
  const conditions = [eq(topicWatchers.id, id.trim())];
  if (expected?.name !== undefined) {
    conditions.push(eq(topicWatchers.name, expected.name));
  }
  if (expected?.enabled !== undefined) {
    conditions.push(eq(topicWatchers.enabled, expected.enabled));
  }
  if (expected?.keywords !== undefined) {
    const normalizedExpected = [...expected.keywords]
      .map((keyword) => keyword.trim())
      .sort();
    if (normalizedExpected.length === 0) {
      conditions.push(sql`cardinality(${topicWatchers.keywords}) = 0`);
    } else {
      const expectedArray = sql`ARRAY[${sql.join(
        normalizedExpected.map((keyword) => sql`${keyword}`),
        sql`, `
      )}]::text[]`;
      conditions.push(
        sql`(SELECT COALESCE(array_agg(btrim(k) ORDER BY btrim(k)), ARRAY[]::text[]) FROM unnest(${topicWatchers.keywords}) AS k) = ${expectedArray}`
      );
    }
  }
  return conditions;
}

export async function getTopicWatcherById(id: string): Promise<TopicWatcher | null> {
  if (!isValidTopicWatchId(id)) return null;
  const rows = await db
    .select()
    .from(topicWatchers)
    .where(eq(topicWatchers.id, id.trim()))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteTopicWatcherById(
  id: string,
  expected?: ExpectedTopicWatchSnapshot
): Promise<boolean> {
  if (!isValidTopicWatchId(id)) return false;
  const conditions = buildTopicWatchDeleteConditions(id, expected);
  const deleted = await db
    .delete(topicWatchers)
    .where(and(...conditions))
    .returning({ id: topicWatchers.id });
  return deleted.length > 0;
}

export async function queueTopicWatcherMatches(now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - 60 * 60_000);
  const [watchers, stories] = await Promise.all([
    db.select().from(topicWatchers).where(eq(topicWatchers.enabled, true)),
    db
      .select({
        id: newsItems.id,
        title: newsItems.title,
        summary: newsItems.summary,
      })
      .from(newsItems)
      .where(gte(newsItems.firstSeenAt, since))
      .orderBy(desc(newsItems.firstSeenAt))
      .limit(500),
  ]);
  const matches: (typeof topicWatcherMatches.$inferInsert)[] = [];

  for (const watcher of watchers) {
    for (const story of stories) {
      const matchedKeywords = findMatchingKeywords(story.title, story.summary, watcher.keywords);
      if (matchedKeywords.length > 0) {
        matches.push({ watcherId: watcher.id, newsItemId: story.id, matchedKeywords });
      }
    }
  }
  if (matches.length === 0) return 0;
  const inserted = await db
    .insert(topicWatcherMatches)
    .values(matches)
    .onConflictDoNothing({
      target: [topicWatcherMatches.watcherId, topicWatcherMatches.newsItemId],
    })
    .returning({ id: topicWatcherMatches.id });
  return inserted.length;
}

export async function claimTopicWatcherMatches(limit: number) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE topic_watcher_matches
      SET status = 'unknown', last_error = 'Delivery reservation expired; not retried to avoid duplicates'
      WHERE status = 'sending'
        AND created_at < now() - interval '5 minutes'
    `);
    const rows = await tx.execute(sql`
      WITH candidates AS (
        SELECT id FROM topic_watcher_matches
        WHERE status = 'pending'
        ORDER BY created_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE topic_watcher_matches AS matches
      SET status = 'sending'
      FROM candidates
      WHERE matches.id = candidates.id
      RETURNING matches.id, matches.watcher_id, matches.news_item_id,
        matches.matched_keywords
    `);
    const claimed = rows.rows as {
      id: string;
      watcher_id: string;
      news_item_id: string;
      matched_keywords: string[];
    }[];
    const results = [];
    for (const match of claimed) {
      const details = await tx
        .select({
          watcherName: topicWatchers.name,
          title: newsItems.title,
          summary: newsItems.summary,
          url: newsItems.url,
          source: newsSources.name,
        })
        .from(topicWatchers)
        .innerJoin(newsItems, eq(newsItems.id, match.news_item_id))
        .innerJoin(newsSources, eq(newsSources.id, newsItems.sourceId))
        .where(and(eq(topicWatchers.id, match.watcher_id), eq(topicWatchers.enabled, true)))
        .limit(1);
      if (details[0]) results.push({ ...match, ...details[0] });
      else {
        await tx
          .update(topicWatcherMatches)
          .set({ status: "skipped", lastError: "Watcher or story no longer available" })
          .where(eq(topicWatcherMatches.id, match.id));
      }
    }
    return results;
  });
}

export async function finishTopicWatcherMatch(
  id: string,
  status: "sent" | "unknown",
  error?: string
): Promise<void> {
  await db
    .update(topicWatcherMatches)
    .set({
      status,
      deliveredAt: status === "sent" ? new Date() : null,
      lastError: error?.slice(0, 300) ?? null,
    })
    .where(eq(topicWatcherMatches.id, id));
}
