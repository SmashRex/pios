import { and, desc, eq, gte, ilike, isNull, lte, or, sql } from "drizzle-orm";
import type { BriefCategory } from "../../brief/brief-categories.js";
import { db } from "../../db/client.js";
import { newsItems, newsSources } from "../../db/schema.js";

export type StoredNewsMatch = {
  id: string;
  title: string;
  summary: string | null;
  url: string;
  source: string;
  trustTier: number;
  publishedAt: Date | null;
  firstSeenAt: Date;
};

export const SEARCH_STOPWORDS = new Set([
  "a",
  "about",
  "an",
  "and",
  "any",
  "anything",
  "are",
  "as",
  "at",
  "be",
  "by",
  "development",
  "developments",
  "do",
  "for",
  "from",
  "happening",
  "headline",
  "headlines",
  "how",
  "in",
  "info",
  "information",
  "is",
  "it",
  "latest",
  "me",
  "month",
  "new",
  "news",
  "of",
  "on",
  "or",
  "recent",
  "regarding",
  "show",
  "stories",
  "story",
  "summary",
  "tell",
  "that",
  "the",
  "this",
  "to",
  "today",
  "todays",
  "update",
  "updates",
  "was",
  "week",
  "were",
  "what",
  "whats",
  "with",
  "yesterday",
]);

const CATEGORY_KEYWORDS: Record<BriefCategory, string[]> = {
  AI: [
    "ai",
    "artificial intelligence",
    "llm",
    "llms",
    "agent",
    "agents",
    "agentic",
    "openai",
    "anthropic",
    "gemini",
    "claude",
    "chatgpt",
    "gpt",
    "model context protocol",
    "mcp",
    "machine learning",
    "deepmind",
    "neural",
  ],
  Tech: [
    "tech",
    "technology",
    "software",
    "backend",
    "api",
    "apis",
    "database",
    "cloud",
    "developer",
    "developers",
    "open source",
    "open-source",
    "infrastructure",
    "typescript",
    "javascript",
    "python",
    "rust",
    "node.js",
    "nodejs",
    "kubernetes",
    "docker",
    "semiconductor",
    "chip",
    "gpu",
    "startup",
    "startups",
  ],
  Security: [
    "security",
    "cybersecurity",
    "infosec",
    "vulnerability",
    "vulnerabilities",
    "cve",
    "breach",
    "ransomware",
    "exploit",
    "zero-day",
    "encryption",
    "malware",
  ],
  Quantum: [
    "quantum",
    "qubit",
    "qubits",
    "qml",
    "quantum computing",
    "quantum machine learning",
    "post-quantum",
  ],
  Nigeria: [
    "nigeria",
    "nigerian",
    "nitda",
    "fmcide",
    "ndpc",
    "lagos",
    "abuja",
    "cbn",
    "ncc",
    "techcabal",
    "3mtt",
  ],
  Africa: ["africa", "african", "kenya", "south africa", "ghana", "egypt", "rwanda", "ecowas"],
  World: [],
  Science: [
    "science",
    "scientific",
    "physics",
    "biology",
    "chemistry",
    "nasa",
    "esa",
    "hubble",
    "curiosity",
    "mars",
    "astronomy",
    "spacewalk",
    "orbit",
    "telescope",
    "spacecraft",
  ],
  Opportunities: ["scholarship", "scholarships", "fellowship", "fellowships", "grant", "grants", "internship", "graduate"],
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesTerm(haystack: string, term: string): boolean {
  const normalized = term.trim().toLowerCase();
  if (!normalized) return false;
  // Short/ambiguous words (<= 6 chars, e.g. "ai", "mcp", "cloud", "chip") MUST match whole words
  // so "ai" never matches "said" and "cloud" never matches astronomy "gas clouds".
  if (normalized.length <= 6 || /\s/.test(normalized)) {
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(normalized)}(?=$|[^a-z0-9])`, "i");
    return pattern.test(haystack);
  }
  const wordOrPrefix = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(normalized)}`, "i");
  return wordOrPrefix.test(haystack);
}

/**
 * Infers the single best category for an individual stored story based on its own
 * title, source, and summary (never blindly copying the search query's category).
 */
export function inferStoryCategory(item: {
  title: string;
  summary?: string | null;
  source: string;
}): BriefCategory {
  const titleAndSource = `${item.title} ${item.source}`.toLowerCase();
  const fullText = `${item.title} ${item.source} ${item.summary ?? ""}`.toLowerCase();

  // Check Nigeria first (geographic scope)
  if (CATEGORY_KEYWORDS.Nigeria.some((kw) => matchesTerm(fullText, kw))) {
    return "Nigeria";
  }
  if (CATEGORY_KEYWORDS.Quantum.some((kw) => matchesTerm(fullText, kw))) {
    return "Quantum";
  }
  if (CATEGORY_KEYWORDS.Security.some((kw) => matchesTerm(titleAndSource, kw)) ||
      CATEGORY_KEYWORDS.Security.filter((kw) => matchesTerm(fullText, kw)).length >= 2) {
    return "Security";
  }
  if (CATEGORY_KEYWORDS.AI.some((kw) => matchesTerm(titleAndSource, kw)) ||
      CATEGORY_KEYWORDS.AI.some((kw) => matchesTerm(fullText, kw))) {
    return "AI";
  }
  if (CATEGORY_KEYWORDS.Science.some((kw) => matchesTerm(titleAndSource, kw)) ||
      CATEGORY_KEYWORDS.Science.some((kw) => matchesTerm(fullText, kw))) {
    return "Science";
  }
  if (CATEGORY_KEYWORDS.Tech.some((kw) => matchesTerm(titleAndSource, kw)) ||
      CATEGORY_KEYWORDS.Tech.some((kw) => matchesTerm(fullText, kw))) {
    return "Tech";
  }
  if (CATEGORY_KEYWORDS.Opportunities.some((kw) => matchesTerm(fullText, kw))) {
    return "Opportunities";
  }
  if (CATEGORY_KEYWORDS.Africa.some((kw) => matchesTerm(fullText, kw))) {
    return "Africa";
  }
  return "World";
}

export function extractSearchTerms(topic?: string | null): {
  phrase: string | null;
  tokens: string[];
  expandedKeywords: string[];
} {
  const cleanedTopic = (topic ?? "")
    .replace(/[?.!,;:()"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanedTopic) {
    return { phrase: null, tokens: [], expandedKeywords: [] };
  }

  const rawWords = cleanedTopic
    .split(/\s+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length >= 2 && !SEARCH_STOPWORDS.has(w));

  const expanded = new Set<string>(rawWords);
  for (const word of rawWords) {
    if (word === "technology" || word === "tech") {
      for (const kw of CATEGORY_KEYWORDS.Tech) expanded.add(kw);
    }
    if (word === "ai" || word === "artificial") {
      for (const kw of CATEGORY_KEYWORDS.AI) expanded.add(kw);
    }
    if (word === "nigeria" || word === "nigerian") {
      for (const kw of CATEGORY_KEYWORDS.Nigeria) expanded.add(kw);
    }
    if (word === "quantum") {
      for (const kw of CATEGORY_KEYWORDS.Quantum) expanded.add(kw);
    }
    if (word === "security" || word === "cybersecurity") {
      for (const kw of CATEGORY_KEYWORDS.Security) expanded.add(kw);
    }
    if (word === "science" || word === "space") {
      for (const kw of CATEGORY_KEYWORDS.Science) expanded.add(kw);
    }
  }

  const phrase = rawWords.length >= 2 ? rawWords.join(" ") : null;
  return {
    phrase,
    tokens: [...new Set(rawWords)],
    expandedKeywords: [...expanded],
  };
}

function scoreFieldMatches(
  title: string,
  source: string,
  summary: string,
  terms: readonly string[],
  weights = { title: 4, source: 3, summary: 1.5 }
): { score: number; matchedTerms: number } {
  let score = 0;
  let matchedTerms = 0;
  for (const term of terms) {
    let hit = false;
    if (matchesTerm(title, term)) {
      score += weights.title;
      hit = true;
    }
    if (matchesTerm(source, term)) {
      score += weights.source;
      hit = true;
    }
    if (matchesTerm(summary, term)) {
      score += weights.summary;
      hit = true;
    }
    if (hit) matchedTerms += 1;
  }
  return { score, matchedTerms };
}

/**
 * Deterministic relevance filter and ranker for stored news items.
 * Exported directly so both DB-backed search and offline black-box tests share
 * the exact same ranking behavior without mocking away search quality.
 */
export function rankAndFilterNewsMatches(
  candidates: StoredNewsMatch[],
  options: {
    category?: BriefCategory | null;
    topic?: string | null;
    limit?: number;
  }
): StoredNewsMatch[] {
  const limit = Math.max(1, Math.min(20, options.limit ?? 8));
  const { phrase, tokens, expandedKeywords } = extractSearchTerms(options.topic);
  const categoryKeywords =
    options.category && CATEGORY_KEYWORDS[options.category].length > 0
      ? CATEGORY_KEYWORDS[options.category]
      : [];

  const hasTopicText = Boolean(options.topic && options.topic.trim().length > 0);
  const isUnfilteredWorld =
    !hasTopicText && tokens.length === 0 && (!options.category || options.category === "World");

  if (hasTopicText && tokens.length === 0 && categoryKeywords.length === 0) {
    return [];
  }

  if (isUnfilteredWorld) {
    return [...candidates]
      .sort((a, b) => {
        if (a.trustTier !== b.trustTier) return a.trustTier - b.trustTier;
        const aTime = (a.publishedAt ?? a.firstSeenAt).getTime();
        const bTime = (b.publishedAt ?? b.firstSeenAt).getTime();
        return bTime - aTime;
      })
      .slice(0, limit);
  }

  // Regional queries (e.g. "Nigeria" or "Nigeria AI"): require actual Nigeria relevance
  // so generic US/NASA or global articles never pollute Nigerian queries.
  const requiresNigeriaAnchor =
    options.category === "Nigeria" ||
    tokens.some((t) => t === "nigeria" || t === "nigerian" || t === "nitda" || t === "fmcide" || t === "lagos" || t === "abuja");

  const nonNigeriaTokens = tokens.filter(
    (t) => !["nigeria", "nigerian", "nitda", "fmcide", "ndpc", "ncc", "lagos", "abuja", "cbn"].includes(t)
  );
  const nonNigeriaExpanded = nonNigeriaTokens.flatMap((t) => {
    if (t === "ai") return CATEGORY_KEYWORDS.AI;
    if (t === "tech" || t === "technology") return CATEGORY_KEYWORDS.Tech;
    if (t === "policy" || t === "digital") return ["digital", "policy", "regulation", "ict", "broadband", "data", "tech"];
    return [t];
  });

  const scored: Array<{ item: StoredNewsMatch; score: number }> = [];

  for (const item of candidates) {
    const title = item.title;
    const source = item.source;
    const summary = item.summary ?? "";
    const fullText = `${title}\n${source}\n${summary}`;

    if (requiresNigeriaAnchor) {
      const nigeriaHit = scoreFieldMatches(title, source, summary, CATEGORY_KEYWORDS.Nigeria);
      if (nigeriaHit.score === 0) continue;

      let totalScore = nigeriaHit.score * 2;
      if (nonNigeriaExpanded.length > 0) {
        const domainHit = scoreFieldMatches(title, source, summary, [...new Set(nonNigeriaExpanded)]);
        totalScore += domainHit.score * 3;
      }
      if (phrase && matchesTerm(fullText, phrase)) {
        totalScore += 10;
      }
      scored.push({ item, score: totalScore });
      continue;
    }

    let score = 0;

    // 1. Direct query phrase match
    if (phrase && matchesTerm(fullText, phrase)) {
      score += 12;
    }

    // 2. Direct token hits from user's topic
    const directHit = scoreFieldMatches(title, source, summary, tokens, {
      title: 6,
      source: 4,
      summary: 2.5,
    });
    score += directHit.score;

    // Multi-token specific topics (e.g., "NASA Curiosity", "quantum computing") benefit
    // strongly from matching all core tokens, while "AI and technology" allows union of AI|Tech.
    if (tokens.length >= 2 && directHit.matchedTerms >= 2) {
      score += directHit.matchedTerms * 4;
    }
    if (
      tokens.length >= 2 &&
      !/\band\b/i.test(options.topic ?? "") &&
      directHit.matchedTerms < 2
    ) {
      continue;
    }

    // 3. Expanded category/synonym keyword hits (strictly bounded)
    const searchPool = [...new Set([...expandedKeywords, ...categoryKeywords])];
    const expandedHit = scoreFieldMatches(title, source, summary, searchPool, {
      title: 3.5,
      source: 2.5,
      summary: 1,
    });
    score += expandedHit.score;

    // Penalize unrelated categories when topic is purely Science vs AI/Tech etc.
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.item.trustTier !== b.item.trustTier) return a.item.trustTier - b.item.trustTier;
      const aTime = (a.item.publishedAt ?? a.item.firstSeenAt).getTime();
      const bTime = (b.item.publishedAt ?? b.item.firstSeenAt).getTime();
      return bTime - aTime;
    })
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function buildStoredNewsWhereClause(options: {
  since: Date;
  until: Date;
  category?: BriefCategory | null;
  topic?: string | null;
}) {
  const { tokens, expandedKeywords } = extractSearchTerms(options.topic);
  const categoryKeywords =
    options.category && CATEGORY_KEYWORDS[options.category].length > 0
      ? CATEGORY_KEYWORDS[options.category]
      : [];

  const baseConditions = [
    eq(newsSources.enabled, true),
    or(
      and(gte(newsItems.publishedAt, options.since), lte(newsItems.publishedAt, options.until)),
      and(
        isNull(newsItems.publishedAt),
        gte(newsItems.firstSeenAt, options.since),
        lte(newsItems.firstSeenAt, options.until)
      )
    ),
  ];

  // SQL prefilter only uses meaningful tokens / category keywords (>= 4 chars via ILIKE,
  // or Postgres word-boundary ~* for 2-3 char tokens like "ai", "mcp", "cve", "ncc").
  const prefilterTerms = [...new Set([...tokens, ...expandedKeywords, ...categoryKeywords])]
    .filter((term) => term.trim().length >= 2 && !SEARCH_STOPWORDS.has(term.toLowerCase()))
    .slice(0, 18);

  const termConditions = prefilterTerms.map((term) => {
    const clean = term.trim();
    if (clean.length <= 3) {
      const escapedRegex = escapeRegex(clean);
      const pgWordRegex = `\\m${escapedRegex}\\M`;
      return or(
        sql`${newsItems.title} ~* ${pgWordRegex}`,
        sql`coalesce(${newsItems.summary}, '') ~* ${pgWordRegex}`,
        sql`${newsSources.name} ~* ${pgWordRegex}`
      );
    }
    const escapedLike = clean.replace(/[\\%_]/g, "\\$&");
    return or(
      ilike(newsItems.title, `%${escapedLike}%`),
      ilike(newsItems.summary, `%${escapedLike}%`),
      ilike(newsSources.name, `%${escapedLike}%`)
    );
  });

  const whereClause =
    termConditions.length > 0
      ? and(...baseConditions, or(...termConditions))
      : and(...baseConditions);

  return { whereClause, prefilterTerms };
}

export async function searchStoredNews(options: {
  since: Date;
  until: Date;
  category?: BriefCategory | null;
  topic?: string | null;
  limit?: number;
}): Promise<StoredNewsMatch[]> {
  const limit = Math.max(1, Math.min(20, options.limit ?? 8));
  const { whereClause } = buildStoredNewsWhereClause(options);

  const rows = await db
    .select({
      id: newsItems.id,
      title: newsItems.title,
      summary: newsItems.summary,
      url: newsItems.url,
      source: newsSources.name,
      trustTier: newsSources.trustTier,
      publishedAt: newsItems.publishedAt,
      firstSeenAt: newsItems.firstSeenAt,
    })
    .from(newsItems)
    .innerJoin(newsSources, eq(newsItems.sourceId, newsSources.id))
    .where(whereClause)
    .orderBy(newsSources.trustTier, desc(newsItems.publishedAt), desc(newsItems.firstSeenAt))
    .limit(Math.max(limit * 12, 100));

  return rankAndFilterNewsMatches(rows as StoredNewsMatch[], {
    category: options.category,
    topic: options.topic,
    limit,
  });
}
