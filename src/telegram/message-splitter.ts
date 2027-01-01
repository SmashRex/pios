import { toTelegramHtml } from "../intelligence/interaction/response-formatter.js";

/** Telegram Bot API hard character cap per sendMessage call. */
export const TELEGRAM_HARD_MAX_CHARS = 4096;
/** Target body size per split chunk, leaving headroom for HTML escaping & part headers. */
export const TELEGRAM_CHUNK_TARGET_CHARS = 3800;

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function measureRenderedLength(text: string, htmlMode: boolean): number {
  return htmlMode ? toTelegramHtml(text).length : text.length;
}

function findSafeSplitEnd(text: string, maxChars: number, htmlMode: boolean): number {
  if (text.length <= maxChars && measureRenderedLength(text, htmlMode) <= maxChars) {
    return text.length;
  }

  // Binary search the longest UTF-16-safe prefix whose rendered length fits within maxChars.
  let lo = 1;
  let hi = Math.min(text.length, maxChars);
  let best = 1;
  while (lo <= hi) {
    let mid = (lo + hi) >> 1;
    if (mid > 0 && mid < text.length && isHighSurrogate(text.charCodeAt(mid - 1))) {
      mid -= 1;
    }
    if (mid <= 0) {
      break;
    }
    const candidate = text.slice(0, mid);
    if (measureRenderedLength(candidate, htmlMode) <= maxChars) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (best >= text.length) return text.length;

  // Prefer natural semantic boundaries inside the second half of the window.
  const minPreferred = Math.floor(best * 0.5);
  const window = text.slice(0, best);

  const paraBreak = window.lastIndexOf("\n\n");
  if (paraBreak >= minPreferred) return paraBreak + 2;

  const lineBreak = window.lastIndexOf("\n");
  if (lineBreak >= minPreferred) return lineBreak + 1;

  const sentenceMatch = Math.max(
    window.lastIndexOf(". "),
    window.lastIndexOf("? "),
    window.lastIndexOf("! ")
  );
  if (sentenceMatch >= minPreferred) return sentenceMatch + 2;

  const spaceBreak = window.lastIndexOf(" ");
  if (spaceBreak >= minPreferred) return spaceBreak + 1;

  // Avoid splitting a UTF-16 surrogate pair on hard cut.
  if (best > 1 && isHighSurrogate(text.charCodeAt(best - 1))) {
    return best - 1;
  }
  return best;
}

/**
 * Splits long Telegram responses without dropping, reordering, or corrupting content.
 * Accounts for HTML entity escaping when htmlMode is enabled so every delivered part
 * strictly satisfies Telegram's 4,096-character limit.
 *
 * When a message already fits in a single Telegram message, returns [text] untouched.
 * When split across N parts, prefixes each part with "(i/N)\n" while guaranteeing
 * total rendered length (including header) stays <= maxChars.
 */
export function splitTelegramMessage(
  text: string,
  options: {
    maxChars?: number;
    targetChars?: number;
    htmlMode?: boolean;
  } = {}
): string[] {
  const maxChars = Math.min(options.maxChars ?? TELEGRAM_HARD_MAX_CHARS, TELEGRAM_HARD_MAX_CHARS);
  const htmlMode = options.htmlMode ?? false;
  const targetChars = Math.min(
    options.targetChars ?? TELEGRAM_CHUNK_TARGET_CHARS,
    maxChars - 16 // reserve space for "(99/99)\n" header
  );

  if (!text) return [""];
  if (measureRenderedLength(text, htmlMode) <= maxChars) {
    return [text];
  }

  // Reserve space conservatively for "(99/99)\n" headers on every part.
  const bodyLimit = Math.max(64, targetChars);
  const rawParts: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (measureRenderedLength(remaining, htmlMode) <= bodyLimit) {
      rawParts.push(remaining);
      break;
    }
    const end = findSafeSplitEnd(remaining, bodyLimit, htmlMode);
    const slice = remaining.slice(0, end);
    if (!slice) break;
    rawParts.push(slice);
    remaining = remaining.slice(end);
  }

  if (rawParts.length <= 1) {
    return rawParts;
  }

  const total = rawParts.length;
  return rawParts.map((part, idx) => {
    const header = `(${idx + 1}/${total})\n`;
    const candidate = `${header}${part}`;
    if (measureRenderedLength(candidate, htmlMode) <= maxChars) {
      return candidate;
    }
    // Safety net: should never trigger because bodyLimit reserves header room.
    const safeEnd = findSafeSplitEnd(part, maxChars - header.length - 1, htmlMode);
    return `${header}${part.slice(0, safeEnd)}`;
  });
}
