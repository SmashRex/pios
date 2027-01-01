import { eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { newsItems, newsSources } from "../db/schema.js";
import { makeContentFingerprint } from "./feed-item-cleanup.js";
import { fetchFeed } from "./fetch-feed.js";
import { parseFeed, type FeedItem } from "./parse-feed.js";
import { fetchHtmlIndex, parseHtmlIndex } from "./parse-html-index.js";
import { SafeFetchError, type SafeFetchTextResponse } from "./safe-http-fetch.js";
import { redactSensitiveText } from "../security/redact-error.js";

export const MAX_ITEMS_PER_CHECK = 50;

type Source = typeof newsSources.$inferSelect;

export type CheckResult = {
  source: string;
  outcome: "ok" | "not_modified" | "failed";
  found: number;
  added: number;
  changed: number;
  note: string;
};

// Keeps the newest stories. If every story has a date, sort by date.
// Otherwise trust the order the feed gave us.
function newestItems(items: FeedItem[]): FeedItem[] {
  const allDated = items.length > 0 && items.every((i) => i.publishedAt);
  const ordered = allDated
    ? [...items].sort((a, b) => b.publishedAt!.getTime() - a.publishedAt!.getTime())
    : items;
  return ordered.slice(0, MAX_ITEMS_PER_CHECK);
}

async function recordFailure(source: Source, message: string) {
  await db
    .update(newsSources)
    .set({
      lastCheckedAt: new Date(),
      consecutiveFailures: sql`${newsSources.consecutiveFailures} + 1`,
      lastError: redactSensitiveText(message, { maxLength: 300 }),
    })
    .where(eq(newsSources.id, source.id));
}

export async function checkSource(source: Source): Promise<CheckResult> {
  const base = { source: source.name, found: 0, added: 0, changed: 0 };
  const isFirstCheck = source.lastSuccessAt === null;

  const fail = async (note: string): Promise<CheckResult> => {
    await recordFailure(source, note);
    return { ...base, outcome: "failed", note };
  };

  const useHtmlIndex = source.acquisitionMethod === "static_html_index";
  let res: SafeFetchTextResponse;
  try {
    res = useHtmlIndex
      ? await fetchHtmlIndex(source.feedUrl)
      : await fetchFeed(source.feedUrl, {
          etag: source.etag,
          lastModified: source.lastModified,
        });
  } catch (e) {
    return fail(
      `network error: ${redactSensitiveText(e instanceof SafeFetchError ? e.message : "request failed", { maxLength: 200 })}`
    );
  }

  const now = new Date();

  if (res.status === 304) {
    await db
      .update(newsSources)
      .set({ lastCheckedAt: now, lastSuccessAt: now, consecutiveFailures: 0, lastError: null })
      .where(eq(newsSources.id, source.id));
    return { ...base, outcome: "not_modified", note: "feed unchanged" };
  }

  if (res.status < 200 || res.status >= 300) return fail(`HTTP ${res.status}`);

  let items: FeedItem[];
  try {
    items = newestItems(
      useHtmlIndex ? parseHtmlIndex(res.body, res.finalUrl, MAX_ITEMS_PER_CHECK) : parseFeed(res.body)
    );
  } catch (e) {
    return fail(`could not read feed: ${redactSensitiveText(e, { maxLength: 200 })}`);
  }

  // Sort the stories into new, changed and unchanged.
  const existing = items.length
    ? await db
        .select({ canonicalUrl: newsItems.canonicalUrl, contentHash: newsItems.contentHash })
        .from(newsItems)
        .where(inArray(newsItems.canonicalUrl, items.map((i) => i.canonicalUrl)))
    : [];
  const hashByUrl = new Map(existing.map((r) => [r.canonicalUrl, r.contentHash]));

  const toInsert: (typeof newsItems.$inferInsert)[] = [];
  const changedItems: { item: FeedItem; hash: string }[] = [];
  const unchangedUrls: string[] = [];

  for (const item of items) {
    const hash = makeContentFingerprint(item.title, item.summary);
    const known = hashByUrl.get(item.canonicalUrl);

    if (known === undefined) {
      toInsert.push({
        sourceId: source.id,
        url: item.url,
        canonicalUrl: item.canonicalUrl,
        title: item.title,
        summary: item.summary,
        publishedAt: item.publishedAt,
        contentHash: hash,
        foundAtSetup: isFirstCheck,
        acquisitionMethod: source.acquisitionMethod || "rss_atom",
        retrievalStatus: "retrieved",
        evidenceStatus: item.summary ? "feed_summary" : "title_only",
      });
    } else if (known !== hash) {
      changedItems.push({ item, hash });
    } else {
      unchangedUrls.push(item.canonicalUrl);
    }
  }

  let added = 0;
  if (toInsert.length > 0) {
    const inserted = await db
      .insert(newsItems)
      .values(toInsert)
      .onConflictDoNothing()
      .returning({ id: newsItems.id });
    added = inserted.length;
  }

  for (const { item, hash } of changedItems) {
    await db
      .update(newsItems)
      .set({ title: item.title, summary: item.summary, contentHash: hash, lastSeenAt: now })
      .where(eq(newsItems.canonicalUrl, item.canonicalUrl));
  }

  if (unchangedUrls.length > 0) {
    await db
      .update(newsItems)
      .set({ lastSeenAt: now })
      .where(inArray(newsItems.canonicalUrl, unchangedUrls));
  }

  await db
    .update(newsSources)
    .set({
      etag: res.headers.get("etag"),
      lastModified: res.headers.get("last-modified"),
      lastCheckedAt: now,
      lastSuccessAt: now,
      consecutiveFailures: 0,
      lastError: null,
    })
    .where(eq(newsSources.id, source.id));

  return {
    ...base,
    outcome: "ok",
    found: items.length,
    added,
    changed: changedItems.length,
    note: isFirstCheck ? "first check: stories saved as found at setup" : "",
  };
}