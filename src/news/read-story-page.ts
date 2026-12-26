import * as cheerio from "cheerio";
import {
  SafeFetchError,
  safeFetchText,
  validateHttpUrl,
  type SafeFetchDependencies,
} from "./safe-http-fetch.js";

const USER_AGENT = "PersonalIntelligenceOS/0.1 (personal research project)";
export const MAX_PAGE_BYTES = 3_000_000;
export const MAX_STORY_TEXT_CHARACTERS = 12_000;

export type PageReadResult =
  | { ok: true; text: string; truncated: boolean; finalUrl: string }
  | { ok: false; reason: string };

// This is a syntactic pre-check; safeFetchText also resolves and pins DNS answers.
export function isSafeToFetch(raw: string): { safe: boolean; reason?: string } {
  try {
    validateHttpUrl(raw);
    return { safe: true };
  } catch (error) {
    return {
      safe: false,
      reason: error instanceof SafeFetchError ? error.message : "invalid URL",
    };
  }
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

export async function readStoryPage(
  rawUrl: string,
  dependencies?: SafeFetchDependencies
): Promise<PageReadResult> {
  const check = isSafeToFetch(rawUrl);
  if (!check.safe) return { ok: false, reason: `blocked: ${check.reason}` };

  let res;
  try {
    res = await safeFetchText(
      rawUrl,
      {
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        },
        acceptedContentTypes: ["application/xhtml+xml", "text/html"],
        requireContentType: true,
        maxBytes: MAX_PAGE_BYTES,
        timeoutMs: 15_000,
        connectionTimeoutMs: 5_000,
        maxRedirects: 3,
      },
      dependencies
    );
  } catch (e) {
    return {
      ok: false,
      reason: e instanceof SafeFetchError ? e.message : "request failed",
    };
  }

  if (res.status < 200 || res.status >= 300) return { ok: false, reason: `HTTP ${res.status}` };

  const text = extractReadableText(res.body);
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
    finalUrl: res.finalUrl,
  };
}