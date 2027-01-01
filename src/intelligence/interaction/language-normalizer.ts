export const LANGUAGE_RESOURCE_VERSION = "ng-language-v1";

export type LanguageNormalizationResult = {
  original: string;
  normalized: string;
  recognizedExpressions: string[];
};

const EXPRESSIONS: Array<{ phrase: RegExp; meaning: string; replacement?: string }> = [
  { phrase: /\bwetin\s+(?:dey\s+)?sup\b/gi, meaning: "what is happening", replacement: "what is happening" },
  { phrase: /\bwetin\s+happen(?:ed)?\b/gi, meaning: "what happened", replacement: "what happened" },
  { phrase: /\b(?:wetin|wey)\s+dey\s+sup\b/gi, meaning: "what is happening", replacement: "what is happening" },
  { phrase: /\bhow\s+far\b/gi, meaning: "greeting / how are you" },
  { phrase: /\bno\s+wahala\b/gi, meaning: "no problem / agreement" },
  { phrase: /\bsharp\s+sharp\b/gi, meaning: "quickly" },
  { phrase: /\babeg\b/gi, meaning: "please / polite emphasis" },
  { phrase: /\boya\b/gi, meaning: "go ahead / now / hurry" },
  { phrase: /\bi\s+wan\s+know\b/gi, meaning: "I want to know", replacement: "I want to know" },
  { phrase: /\bcheck\s+am\b/gi, meaning: "check it", replacement: "check it" },
  { phrase: /\bgive\s+me\s+the\s+full\s+gist\b/gi, meaning: "give me the full explanation", replacement: "give me the full explanation" },
  { phrase: /\b(?:latest|new)\s+gist\b/gi, meaning: "latest update" },
  { phrase: /\bfit\s+apply\s+for\b/gi, meaning: "can apply for", replacement: "can apply for" },
  { phrase: /\bwey\b/gi, meaning: "that / which", replacement: "that" },
];

const TYPO_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bdevlopment\b/gi, "development"],
  [/\bdevelopment\b/gi, "development"],
  [/\bscholorship\b/gi, "scholarship"],
  [/\bscolarship\b/gi, "scholarship"],
  [/\b(?:oppotunity|opportunity)\b/gi, "opportunity"],
  [/\bquatum\b/gi, "quantum"],
  [/\bteck\b/gi, "tech"],
  [/\blatest\s+ai\s+gist\b/gi, "latest AI news"],
];

// Curly apostrophes/primes normalized to ASCII apostrophe before safety/intent regexes.
const CURLY_APOSTROPHE_RE = /[\u2018\u2019\u2032\u02BC]/g;

// Unicode hyphen/dash variants used inside negation constructions or obfuscated UUIDs.
const UNICODE_HYPHEN_RE = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g;
const UNICODE_HYPHEN_TEST_RE = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/;
const NO_ONE_UNICODE_HYPHEN_RE = /\b(no)[\u2010\u2011\u2012\u2013\u2014\u2015\u2212](one)\b/gi;

// Combining diacritical marks (stripped only in the secondary fail-closed safety pass).
const COMBINING_MARKS_RE = /\p{M}+/gu;

// Invisible Unicode format characters, zero-width spaces, soft hyphen, bidi controls,
// Hangul fillers, and variation selectors used to obfuscate words or commands.
const INVISIBLE_CHAR_CLASS =
  "\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u206F\\u3164\\uFE00-\\uFE0F\\uFEFF\\uFFA0\\u{E0100}-\\u{E01EF}";

export const INVISIBLE_UNICODE_RE = new RegExp(`[${INVISIBLE_CHAR_CLASS}]`, "gu");

// Preserve boundaries both between word characters AND around hyphens/separators so
// invisible characters inside a UUID (e.g. "11111111-\u200B1111-...") can never be
// silently deleted to reconstruct a valid identifier.
const INVISIBLE_BETWEEN_WORDS_RE = new RegExp(
  `(?<=[\\p{L}\\p{N}\\-])[${INVISIBLE_CHAR_CLASS}]+(?=[\\p{L}\\p{N}\\-])`,
  "gu"
);

// Matches any UUID-shaped token containing one or more invisible format chars,
// combining marks, or Unicode hyphen/dash substitutes anywhere in the 8-4-4-4-12 span.
const CORRUPTED_UUID_RE = new RegExp(
  `[0-9a-f\\-\\u2010-\\u2015\\u2212${INVISIBLE_CHAR_CLASS}\\p{M}]{36,}`,
  "giu"
);
const STRICT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeApostrophes(text: string): string {
  return text.replace(CURLY_APOSTROPHE_RE, "'");
}

export function hasInvisibleUnicode(text: string): boolean {
  INVISIBLE_UNICODE_RE.lastIndex = 0;
  return INVISIBLE_UNICODE_RE.test(text);
}

export function hasCombiningMarks(text: string): boolean {
  COMBINING_MARKS_RE.lastIndex = 0;
  return COMBINING_MARKS_RE.test(text);
}

/**
 * Detects UUID-shaped identifiers that have invisible format characters, combining
 * marks, or Unicode hyphen/dash lookalikes embedded inside them so callers can fail
 * closed rather than repairing them.
 */
export function findCorruptedUuids(text: string): string[] {
  const found: string[] = [];
  const matches = text.match(CORRUPTED_UUID_RE) ?? [];
  for (const candidate of matches) {
    if (
      !hasInvisibleUnicode(candidate) &&
      !hasCombiningMarks(candidate) &&
      !UNICODE_HYPHEN_TEST_RE.test(candidate)
    ) {
      continue;
    }
    const stripped = candidate
      .replace(INVISIBLE_UNICODE_RE, "")
      .replace(COMBINING_MARKS_RE, "")
      .replace(UNICODE_HYPHEN_RE, "-");
    if (STRICT_UUID_RE.test(stripped)) {
      found.push(candidate);
    }
  }
  return found;
}

export function hasCorruptedUuid(text: string): boolean {
  return findCorruptedUuids(text).length > 0;
}

/**
 * Normalizes curly apostrophes and Unicode hyphens in "no-one" while removing
 * invisible Unicode format characters and preserving boundaries between word
 * characters and hyphens (so e.g. "did\u200Bnot" -> "did not", and
 * "11111111-\u200B1111-..." -> "11111111- 1111-..." instead of silently repairing).
 */
export function stripInvisibleUnicode(text: string): string {
  return normalizeApostrophes(text)
    .replace(NO_ONE_UNICODE_HYPHEN_RE, "$1-$2")
    .replace(INVISIBLE_BETWEEN_WORDS_RE, " ")
    .replace(INVISIBLE_UNICODE_RE, "");
}

/**
 * Collapses invisible Unicode format characters without inserting spaces.
 * Used exclusively as a secondary fail-closed safety pass to detect intra-word
 * negation/explanatory obfuscation (e.g., "do\u200Bn't", "wh\u200Bat would happen").
 */
export function collapseInvisibleUnicode(text: string): string {
  return normalizeApostrophes(text)
    .replace(NO_ONE_UNICODE_HYPHEN_RE, "$1-$2")
    .replace(INVISIBLE_UNICODE_RE, "");
}

/**
 * Secondary fail-closed safety normalization that also strips combining diacritical
 * marks and normalizes Unicode hyphens (e.g. "do n\u0301ot" -> "do not").
 * Never used to extract identifiers or authorize destructive targets.
 */
export function normalizeForSafetyCheck(text: string): string {
  return normalizeApostrophes(text)
    .normalize("NFKD")
    .replace(UNICODE_HYPHEN_RE, "-")
    .replace(INVISIBLE_UNICODE_RE, "")
    .replace(COMBINING_MARKS_RE, "");
}

export function normalizeLanguage(rawText: string): LanguageNormalizationResult {
  let normalized = stripInvisibleUnicode(rawText).replace(/\s+/g, " ").trim();
  const recognizedExpressions: string[] = [];

  // Phrases are only replaced with meanings that do not alter dates, amounts,
  // negation, names, URLs, technical identifiers, or destructive targets.
  for (const expression of EXPRESSIONS) {
    const matches = normalized.match(expression.phrase);
    if (matches?.length) {
      recognizedExpressions.push(expression.meaning);
      if (expression.replacement) normalized = normalized.replace(expression.phrase, expression.replacement);
    }
  }
  for (const [pattern, replacement] of TYPO_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  return { original: rawText, normalized, recognizedExpressions };
}
