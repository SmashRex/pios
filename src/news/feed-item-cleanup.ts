import { createHash } from "node:crypto";

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|ref_src$)/i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  euro: "€",
  pound: "£",
  yen: "¥",
  copy: "©",
  reg: "®",
  trade: "™",
  middot: "·",
  bull: "•",
  times: "×",
  deg: "°",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
};

const WIN1252_MAP: Record<number, string> = {
  128: "€",
  130: "‚",
  131: "ƒ",
  132: "„",
  133: "…",
  134: "†",
  135: "‡",
  136: "ˆ",
  137: "‰",
  138: "Š",
  139: "‹",
  140: "Œ",
  142: "Ž",
  145: "‘",
  146: "’",
  147: "“",
  148: "”",
  149: "•",
  150: "–",
  151: "—",
  152: "˜",
  153: "™",
  154: "š",
  155: "›",
  156: "œ",
  158: "ž",
  159: "Ÿ",
};

function decodeCodePoint(codePoint: number, skipMarkupChars: boolean): string | null {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return null;
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return null;
  if (skipMarkupChars && (codePoint === 0x3c || codePoint === 0x3e)) return null; // '<' or '>'
  if (codePoint in WIN1252_MAP) return WIN1252_MAP[codePoint]!;
  if (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d || codePoint === 0x20 || codePoint === 0xa0) {
    return codePoint === 0xa0 ? " " : String.fromCodePoint(codePoint);
  }
  if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f)) return null;
  return String.fromCodePoint(codePoint);
}

/**
 * Safely decodes common named and numeric HTML entities (including curly quotes,
 * apostrophes, dashes, and encoded spaces such as &#x20;).
 * When skipMarkupChars is true, < and > entities are left untouched so display
 * pipelines can safely escape markup afterwards without ever creating HTML tags.
 */
export function decodeHtmlEntities(
  input: string,
  options: { skipMarkupChars?: boolean; maxPasses?: number } = {}
): string {
  const skipMarkupChars = options.skipMarkupChars ?? false;
  const maxPasses = options.maxPasses ?? 2;
  let text = input;

  for (let pass = 0; pass < maxPasses; pass += 1) {
    const next = text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const codePoint = Number.parseInt(body.slice(2), 16);
        return decodeCodePoint(codePoint, skipMarkupChars) ?? match;
      }
      if (body.startsWith("#")) {
        const codePoint = Number.parseInt(body.slice(1), 10);
        return decodeCodePoint(codePoint, skipMarkupChars) ?? match;
      }
      const key = body.toLowerCase();
      if (skipMarkupChars && (key === "lt" || key === "gt")) return match;
      return NAMED_ENTITIES[key] ?? match;
    });

    if (next === text) break;
    text = next;
  }

  return text;
}

// Turns different spellings of the same address into one form,
// so the same story is not stored twice. Returns null if it is not a web address.
export function canonicalizeUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  url.protocol = "https:";
  url.hash = "";

  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();

  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }

  return url.toString();
}

// Turns HTML into plain text, capped in length. Returns null if nothing is left.
export function htmlToPlainText(
  input: string | undefined | null,
  maxLength = 500
): string | null {
  if (!input) return null;

  // Strip raw HTML tags first so encoded entities like &lt;script&gt; remain inert text.
  let text = input.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
  text = text.replace(/<[^>]*>/g, " ");
  text = decodeHtmlEntities(text, { skipMarkupChars: false, maxPasses: 2 });
  text = text.replace(/[\u00a0\s]+/g, " ").trim();

  if (!text) return null;
  return text.length > maxLength ? text.slice(0, maxLength - 1).trimEnd() + "…" : text;
}

// A fingerprint of a story's content. If it changes, the story was edited.
export function makeContentFingerprint(title: string, summary: string | null): string {
  const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
  return createHash("sha256")
    .update(`${normalize(title)}\n${normalize(summary ?? "")}`)
    .digest("hex");
}