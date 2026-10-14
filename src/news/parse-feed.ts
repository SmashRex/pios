import { XMLParser } from "fast-xml-parser";
import { canonicalizeUrl, htmlToPlainText } from "./feed-item-cleanup.js";

export type FeedItem = {
  url: string;
  canonicalUrl: string;
  title: string;
  summary: string | null;
  publishedAt: Date | null; // null when the feed gives no valid date
};

type Node = Record<string, any>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
});

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

// Text from a node that may be a string, a number, or an object with "#text".
function textOf(node: unknown): string | undefined {
  if (node === undefined || node === null) return undefined;
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (typeof node === "object") return textOf((node as Node)["#text"]);
  return undefined;
}

function linkOf(item: Node): string | undefined {
  const links = asArray<unknown>(item.link);

  // Atom: <link rel="alternate" href="..."/>
  const withHref = links.filter(
    (l): l is Node => typeof l === "object" && l !== null && typeof (l as Node)["@_href"] === "string"
  );
  const best = withHref.find((l) => !l["@_rel"] || l["@_rel"] === "alternate") ?? withHref[0];
  if (best) return best["@_href"] as string;

  // RSS: <link>https://...</link>
  for (const l of links) {
    const text = textOf(l)?.trim();
    if (text) return text;
  }

  // Last resort: an id or guid that is itself a web address.
  const id = textOf(item.guid)?.trim() ?? textOf(item.id)?.trim();
  return id && /^https?:\/\//i.test(id) ? id : undefined;
}

function dateOf(item: Node): Date | null {
  const raw =
    textOf(item.pubDate) ?? textOf(item.published) ?? textOf(item.updated) ?? textOf(item["dc:date"]);
  if (!raw) return null;
  const date = new Date(raw.trim());
  return Number.isNaN(date.getTime()) ? null : date;
}

function rawItemsOf(doc: Node): Node[] | null {
  if (doc.rss) return asArray<Node>(doc.rss.channel).flatMap((c) => asArray<Node>(c?.item));
  if (doc.feed) return asArray<Node>(doc.feed.entry);
  if (doc["rdf:RDF"]) return asArray<Node>(doc["rdf:RDF"].item);
  return null;
}

// Reads an RSS or Atom feed. Throws if the text is not a feed.
export function parseFeed(xml: string): FeedItem[] {
  const doc = parser.parse(xml) as Node;
  const rawItems = rawItemsOf(doc ?? {});
  if (!rawItems) throw new Error("not a recognized RSS or Atom feed");

  const seen = new Set<string>();
  const items: FeedItem[] = [];

  for (const raw of rawItems) {
    const url = linkOf(raw);
    const canonicalUrl = url ? canonicalizeUrl(url) : null;
    const title = htmlToPlainText(textOf(raw.title), 300);
    if (!url || !canonicalUrl || !title || seen.has(canonicalUrl)) continue;
    seen.add(canonicalUrl);

    items.push({
      url,
      canonicalUrl,
      title,
      summary: htmlToPlainText(
        textOf(raw.description) ?? textOf(raw.summary) ?? textOf(raw["content:encoded"]) ?? textOf(raw.content)
      ),
      publishedAt: dateOf(raw),
    });
  }

  return items;
}