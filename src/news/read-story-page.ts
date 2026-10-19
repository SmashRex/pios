import * as cheerio from "cheerio";

const USER_AGENT = "PersonalIntelligenceOS/0.1 (personal research project)";
const MAX_PAGE_CHARACTERS = 3_000_000;
export const MAX_STORY_TEXT_CHARACTERS = 12_000;

export type PageReadResult =
  | { ok: true; text: string; truncated: boolean; finalUrl: string }
  | { ok: false; reason: string };

// Refuses addresses that should never be fetched on the owner's behalf.
export function isSafeToFetch(raw: string): { safe: boolean; reason?: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { safe: false, reason: "not a web address" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { safe: false, reason: "not http or https" };
  }
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return { safe: false, reason: "local address" };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) {
    return { safe: false, reason: "ip address" };
  }
  return { safe: true };
}

// Pulls the readable text out of a web page: headings, paragraphs and list items.
export function extractReadableText(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, noscript, nav, header, footer, aside, form, iframe, svg, button").remove();

  const article = $("article").first();
  const main = $("main").first();
  const root = article.length ? article : main.length ? main : $("body");

  const blocks: string[] = [];
  root.find("h1, h2, h3, p, li, blockquote").each((_, element) => {
    const text = $(element).text().replace(/\s+/g, " ").trim();
    if (text.length >= 20) blocks.push(text); // skips menu fragments and tiny labels
  });

  return [...new Set(blocks)].join("\n");
}

export async function readStoryPage(rawUrl: string): Promise<PageReadResult> {
  const check = isSafeToFetch(rawUrl);
  if (!check.safe) return { ok: false, reason: `blocked: ${check.reason}` };

  let res: Response;
  try {
    res = await fetch(rawUrl, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
      },
      signal: AbortSignal.timeout(15_000),
      redirect: "follow",
    });
  } catch (e) {
    return { ok: false, reason: `network error: ${(e as Error).message}` };
  }

  if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };

  const finalCheck = isSafeToFetch(res.url);
  if (!finalCheck.safe) return { ok: false, reason: `redirected to a blocked address: ${finalCheck.reason}` };

  const type = res.headers.get("content-type") ?? "";
  if (!/text\/html|application\/xhtml/i.test(type)) {
    return { ok: false, reason: `not a web page (${type || "unknown type"})` };
  }

  let html: string;
  try {
    html = await res.text();
  } catch (e) {
    return { ok: false, reason: `could not read the page: ${(e as Error).message}` };
  }
  if (html.length > MAX_PAGE_CHARACTERS) return { ok: false, reason: "page is too large" };

  const text = extractReadableText(html);
  if (text.length < 200) {
    return {
      ok: false,
      reason: `very little readable text (${text.length} characters); the page may need JavaScript or block bots`,
    };
  }

  const truncated = text.length > MAX_STORY_TEXT_CHARACTERS;
  return {
    ok: true,
    text: truncated ? text.slice(0, MAX_STORY_TEXT_CHARACTERS) : text,
    truncated,
    finalUrl: res.url,
  };
}