import { canonicalizeUrl, htmlToPlainText, makeContentFingerprint } from "../src/news/feed-item-cleanup.js";
import { parseFeed } from "../src/news/parse-feed.js";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    ok ? "PASS" : "FAIL",
    "-",
    label,
    ok ? "" : `| got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`
  );
}

// Web address cleanup
check("messy address", canonicalizeUrl("HTTP://Example.COM/a/b/?utm_source=x&id=5#top"), "https://example.com/a/b?id=5");
check("query order", canonicalizeUrl("http://example.com/x?b=2&a=1"), "https://example.com/x?a=1&b=2");
check("not an address", canonicalizeUrl("not a url"), null);
check("not a web address", canonicalizeUrl("ftp://example.com/file"), null);

// Text cleanup
check("html to text", htmlToPlainText("<p>Hello &amp; <b>welcome</b></p>"), "Hello & welcome");
check("long text is cut", htmlToPlainText("a".repeat(600))?.length, 500);
check("nothing left", htmlToPlainText("   <p> </p> "), null);

// Fingerprints
check("same content, same fingerprint", makeContentFingerprint("Title", "Body") === makeContentFingerprint("  Title ", "Body\n"), true);
check("changed content, new fingerprint", makeContentFingerprint("Title", "Body") === makeContentFingerprint("Title", "Body edited"), false);

// RSS
const rss = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Test</title>
<item><title>First story</title><link>https://Example.com/news/1/?utm_source=rss</link>
<description><![CDATA[<p>Hello &amp; <b>welcome</b></p>]]></description>
<pubDate>Wed, 14 Oct 2026 08:00:00 GMT</pubDate></item>
<item><title>Same story again</title><link>https://example.com/news/1</link></item>
<item><title>No date story</title><link>https://example.com/news/2</link></item>
<item><title>No link story</title></item>
</channel></rss>`;
const rssItems = parseFeed(rss);
check("rss: repeats and linkless items dropped", rssItems.length, 2);
check("rss: clean address", rssItems[0]?.canonicalUrl, "https://example.com/news/1");
check("rss: plain summary", rssItems[0]?.summary, "Hello & welcome");
check("rss: date", rssItems[0]?.publishedAt?.toISOString(), "2026-10-14T08:00:00.000Z");
check("rss: missing date stays empty", rssItems[1]?.publishedAt, null);

// Atom
const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>
<entry><title>Atom story</title>
<link rel="alternate" href="https://example.org/a"/>
<link rel="enclosure" href="https://example.org/file.mp3"/>
<updated>2026-10-13T10:30:00Z</updated>
<summary>Short &lt;i&gt;summary&lt;/i&gt;</summary></entry></feed>`;
const atomItems = parseFeed(atom);
check("atom: one entry", atomItems.length, 1);
check("atom: alternate link chosen", atomItems[0]?.url, "https://example.org/a");
check("atom: date", atomItems[0]?.publishedAt?.toISOString(), "2026-10-13T10:30:00.000Z");
check("atom: plain summary", atomItems[0]?.summary, "Short summary");

// Edge cases
check("empty feed is fine", parseFeed('<rss version="2.0"><channel><title>x</title></channel></rss>'), []);
let threw = false;
try {
  parseFeed("<html><body>Not a feed</body></html>");
} catch {
  threw = true;
}
check("non-feed text is rejected", threw, true);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);