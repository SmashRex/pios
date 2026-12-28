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
  [/\boppotunity|opportunity\b/gi, "opportunity"],
  [/\bquatum\b/gi, "quantum"],
  [/\bteck\b/gi, "tech"],
  [/\blatest\s+ai\s+gist\b/gi, "latest AI news"],
];

export function normalizeLanguage(rawText: string): LanguageNormalizationResult {
  let normalized = rawText.replace(/\s+/g, " ").trim();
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
