import * as cheerio from "cheerio";
import { canonicalizeUrl, htmlToPlainText } from "./feed-item-cleanup.js";
import type { FeedItem } from "./parse-feed.js";
import { safeFetchText, validateHttpUrl, type SafeFetchDependencies } from "./safe-http-fetch.js";

export async function fetchHtmlIndex(
  indexUrl: string,
  dependencies: SafeFetchDependencies = {}
) {
  return safeFetchText(
    indexUrl,
    {
      headers: {
        "user-agent": "PersonalIntelligenceOS/1.0 (+rss-html-index-reader)",
        accept: "text/html, application/xhtml+xml;q=0.9",
      },
      acceptedContentTypes: ["text/html", "application/xhtml+xml"],
      requireContentType: true,
      maxBytes: 1_500_000,
      timeoutMs: 12_000,
      connectionTimeoutMs: 5_000,
      maxRedirects: 3,
    },
    dependencies
  );
}

/**
 * Bounded, sanitized static HTML news-index extractor for approved html_index sources.
 * Only accepts same-origin HTTP(S) article links with substantive anchor/heading text.
 */
export function parseHtmlIndex(html: string, baseUrl: string, maxItems = 30): FeedItem[] {
  const base = validateHttpUrl(baseUrl);
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const items: FeedItem[] = [];

  $("article a, h1 a, h2 a, h3 a, .post a, .news a, main a").each((_, el) => {
    if (items.length >= maxItems) return;
    const rawHref = $(el).attr("href")?.trim();
    if (!rawHref || rawHref.startsWith("#") || /^javascript:/i.test(rawHref)) return;

    let resolved: URL;
    try {
      resolved = validateHttpUrl(new URL(rawHref, base));
    } catch {
      return;
    }
    if (resolved.hostname !== base.hostname) return;
    if (resolved.pathname === base.pathname) return;
    if (/\/(?:tag|category|author|page|wp-login|contact|about)\b/i.test(resolved.pathname)) return;

    const title = htmlToPlainText($(el).text(), 240);
    if (!title || title.length < 18) return;

    const canonicalUrl = canonicalizeUrl(resolved.href);
    if (!canonicalUrl || seen.has(canonicalUrl)) return;
    seen.add(canonicalUrl);

    const card = $(el).closest("article");
    const parent = card.length > 0 ? card : $(el).closest("li, div");

    let publishedAt: Date | null = null;
    const rawDatetime = parent.find("time[datetime]").first().attr("datetime")?.trim();
    if (rawDatetime) {
      const parsedDate = new Date(rawDatetime);
      if (!Number.isNaN(parsedDate.getTime())) {
        publishedAt = parsedDate;
      }
    }

    let summary: string | null = null;
    parent.find("p").each((_, pEl) => {
      if (summary) return;
      if ($(pEl).find("time").length > 0 && $(pEl).text().trim() === $(pEl).find("time").text().trim()) {
        return;
      }
      const candidate = htmlToPlainText($(pEl).text(), 600);
      if (candidate && candidate.length >= 18 && candidate !== title) {
        summary = candidate;
      }
    });

    items.push({
      url: resolved.href,
      canonicalUrl,
      title,
      summary,
      publishedAt,
    });
  });

  return items;
}
