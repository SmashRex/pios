export {};

const CANDIDATES = [
  { name: "Node.js blog", url: "https://nodejs.org/en/feed/blog.xml" },
  { name: "TypeScript blog", url: "https://devblogs.microsoft.com/typescript/feed/" },
  { name: "OpenAI news", url: "https://openai.com/news/rss.xml" },
  { name: "Google DeepMind blog", url: "https://deepmind.google/blog/rss.xml" },
  { name: "NITDA", url: "https://nitda.gov.ng/feed/" },
  { name: "NASA", url: "https://www.nasa.gov/feed/" },
  { name: "WHO news", url: "https://www.who.int/rss-feeds/news-english.xml" },
  { name: "BBC News Africa", url: "https://feeds.bbci.co.uk/news/world/africa/rss.xml" },
];

const USER_AGENT = "PersonalIntelligenceOS/0.1 (personal research project)";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const cleanTitle = (raw: string | undefined) =>
  (raw ?? "")
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/<[^>]+>/g, "")
    .trim()
    .slice(0, 50);

async function check(name: string, url: string) {
  try {
    const res = await fetch(url, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      },
      signal: AbortSignal.timeout(15_000),
      redirect: "follow",
    });
    const body = await res.text();
    const items = (body.match(/<item[\s>]|<entry[\s>]/gi) ?? []).length;
    const firstTitle = body.match(/<(?:item|entry)[\s>][\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];

    return {
      name,
      status: res.status,
      isFeed: /<rss[\s>]|<feed[\s>]|<rdf:RDF/i.test(body),
      items,
      etag: res.headers.has("etag"),
      lastModified: res.headers.has("last-modified"),
      firstTitle: cleanTitle(firstTitle),
    };
  } catch (e) {
    return { name, status: "ERROR", isFeed: false, items: 0, etag: false, lastModified: false, firstTitle: (e as Error).message.slice(0, 50) };
  }
}

const results = [];
for (const c of CANDIDATES) {
  results.push(await check(c.name, c.url));
  await sleep(1000);
}
console.table(results);