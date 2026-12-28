import type { BriefCategory } from "../../brief/brief-categories.js";
import { CATEGORY_EMOJI } from "../../brief/format-brief-message.js";
import type { BriefItemDetails } from "../../brief/load-brief-items.js";
import type { ConversationStylePreferences } from "../../db/schema.js";
import { decodeHtmlEntities } from "../../news/feed-item-cleanup.js";
import { inferStoryCategory, type StoredNewsMatch } from "./stored-news-search.js";

const OWNER_TIME_ZONE = "Africa/Lagos";
const TELEGRAM_SAFE_LIMIT = 3900;

export type { StoredNewsMatch };

export type TopicWatchEntry = {
  id?: string;
  name: string;
  keywords: string[];
  enabled?: boolean;
};

export type DocumentMatchEntry = {
  id: string;
  filename: string;
  excerpt: string;
};

/**
 * Safely decodes non-markup HTML entities (curly quotes, apostrophes, dashes,
 * encoded spaces like &#x20;) while leaving markup entities (<, >) inert.
 * Collapses redundant inline spaces while preserving newlines and line indentation.
 */
export function normalizeDisplayText(text: string): string {
  const decoded = decodeHtmlEntities(text, { skipMarkupChars: true, maxPasses: 2 });
  return decoded
    .replace(/\u00a0/g, " ")
    .replace(/([^\S\n\r]{2,})/g, (match, _group, offset: number, full: string) =>
      offset === 0 || full[offset - 1] === "\n" || full[offset - 1] === "\r" ? match : " "
    );
}

function cleanInlineText(text: string): string {
  return decodeHtmlEntities(text, { skipMarkupChars: true, maxPasses: 2 })
    .replace(/[\u00a0\s]+/g, " ")
    .trim();
}

const DECORATIVE_EMOJI_RE =
  /(?:🤖|💻|🔐|⚛️?|🇳🇬|🌍|🌐|🔬|🚀|🎓|💼|🩺|🌱|📊|⚖️?|🧠|📰|📡|📄|ℹ️?|💡|🔗|🤔|⚙️?|🧭)\s*/gu;

export function applyStylePreferencesToText(
  text: string,
  prefs?: ConversationStylePreferences | null
): string {
  if (!prefs) return text;
  let result = text;
  if (prefs.emojis === "none") {
    result = result.replace(DECORATIVE_EMOJI_RE, "");
    result = result.replace(/\*\*\s+/g, "**");
  }
  return result.trim().slice(0, TELEGRAM_SAFE_LIMIT);
}

/**
 * Escapes HTML special characters so untrusted RSS/user text can never inject
 * Telegram HTML tags or break message delivery.
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Converts clean canonical **bold** headings into Telegram-safe HTML <b> tags.
 * Safe typographic/numeric entities are decoded strictly BEFORE escaping, and
 * markup characters (<, >) are never decoded into HTML tags.
 */
export function toTelegramHtml(text: string): string {
  const normalized = normalizeDisplayText(text);
  const escaped = escapeHtml(normalized);
  return escaped.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
}

/**
 * Formats a date as e.g. "24 December" in the owner's time zone.
 */
export function formatShortSourceDate(date: Date | string | null | undefined): string {
  if (!date) return "date unknown";
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return "date unknown";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: OWNER_TIME_ZONE,
    day: "numeric",
    month: "long",
  }).format(parsed);
}

function trustTierBadge(trustTier?: number | null): string {
  if (trustTier === 1) return " · official source";
  if (trustTier === 2) return " · reputable press";
  return "";
}

/**
 * Formats a source attribution line without exposing unsolicited URLs.
 */
export function formatSourceLine(
  source: string,
  publishedAt: Date | string | null | undefined,
  trustTier?: number | null
): string {
  const cleanSource = source.trim() || "Unknown source";
  const dateText = formatShortSourceDate(publishedAt);
  const tier = trustTierBadge(trustTier);
  return dateText === "date unknown"
    ? `Source: ${cleanSource}${tier}`
    : `Source: ${cleanSource} · ${dateText}${tier}`;
}

/**
 * Dynamically infers a relevant emoji from a watch name, keyword list, or
 * brief category — never hardcoded to specific watch records.
 */
export function inferTopicEmoji(
  label: string,
  keywords: readonly string[] = [],
  category?: BriefCategory | string | null,
  fallback = "📰"
): string {
  if (category && category in CATEGORY_EMOJI) {
    return CATEGORY_EMOJI[category as BriefCategory];
  }

  const haystack = `${label} ${keywords.join(" ")}`.toLowerCase();

  if (/\b(nigeria|nigerian|lagos|abuja|nitda|fmcide|cbn|ndpc|ncsc|ncc)\b/.test(haystack)) return "🇳🇬";
  if (/\b(africa|african|ecowas|kenya|ghana|south africa|rwanda)\b/.test(haystack)) return "🌍";
  if (/\b(quantum|qubit|qml|post-quantum|pqc)\b/.test(haystack)) return "⚛️";
  if (/\b(security|cyber|infosec|cve|vulnerabilit|ransomware|breach|threat|zero-day|encryption|auth)\b/.test(haystack)) return "🔐";
  if (/\b(ai|artificial intelligence|llm|gpt|gemini|claude|openai|anthropic|agent|agentic|machine learning|deep learning|neural|model|mcp)\b/.test(haystack)) return "🤖";
  if (/\b(scholarship|fellowship|grant|funding|bursary|phd|masters?|opportunity|opportunities|admission)\b/.test(haystack)) return "🎓";
  if (/\b(career|job|hiring|internship|resume|cv|developer role|backend role)\b/.test(haystack)) return "💼";
  if (/\b(space|nasa|esa|rocket|satellite|orbit|astronomy|mars|moon|hubble|curiosity)\b/.test(haystack)) return "🚀";
  if (/\b(science|scientific|physics|biology|chemistry|research|paper|study|lab)\b/.test(haystack)) return "🔬";
  if (/\b(health|medical|medicine|vaccine|biotech|clinical|hospital)\b/.test(haystack)) return "🩺";
  if (/\b(climate|energy|solar|battery|grid|renewable|carbon|weather|environment)\b/.test(haystack)) return "🌱";
  if (/\b(finance|fintech|economy|economic|market|bank|crypto|payment|startup|venture|funding)\b/.test(haystack)) return "📊";
  if (/\b(policy|regulation|law|government|eu|parliament|act|compliance|governance)\b/.test(haystack)) return "⚖️";
  if (/\b(chip|semiconductor|gpu|nvidia|hardware|silicon|processor)\b/.test(haystack)) return "🧠";
  if (/\b(cloud|kubernetes|docker|devops|database|postgres|node|python|rust|software|api|backend|developer|tech|technology|open[\s-]source|linux|programming)\b/.test(haystack)) return "💻";
  if (/\b(world|global|international|diplomacy|geopolitic)\b/.test(haystack)) return "🌐";

  return fallback;
}

function titleCaseLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return "News";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Formats stored news results clearly and engagingly without attaching
 * unsolicited article URLs.
 */
export function formatNewsListResponse(params: {
  label: string;
  windowLabel: string;
  category?: BriefCategory | null;
  matches: StoredNewsMatch[];
  stylePreferences?: ConversationStylePreferences | null;
}): string {
  const { label, windowLabel, category, matches, stylePreferences } = params;
  const emoji = inferTopicEmoji(label, [], category, "🌍");
  const displayLabel = titleCaseLabel(label);
  const windowText = titleCaseLabel(windowLabel);
  const isNigeriaQuery = category === "Nigeria" || /\bnigeria/i.test(label);

  if (matches.length === 0) {
    const lines = [
      `**${emoji} ${displayLabel} · ${windowText}**`,
      "",
      `I didn't find any stored news items matching ${label} from the ${windowLabel}.`,
    ];
    if (isNigeriaQuery) {
      lines.push(
        "",
        "ℹ️ Nigerian source coverage in PIOS's configured RSS/Atom feeds is currently limited (and not all agencies publish working feeds), so I am reporting from stored feeds only rather than guessing."
      );
    } else {
      lines.push("", "ℹ️ Results come from PIOS's stored RSS/Atom feeds only — not live web search.");
    }
    return applyStylePreferencesToText(lines.join("\n"), stylePreferences);
  }

  const header = [
    `**${emoji} ${displayLabel} · ${windowText}**`,
    "",
    `Here ${matches.length === 1 ? "is 1 story" : `are ${matches.length} stories`} from your stored feeds:`,
    "",
  ].join("\n");

  const extraCoverageNote =
    isNigeriaQuery && matches.length <= 2
      ? "\nℹ️ Nigerian source coverage in PIOS's stored feeds is currently limited, so this list reflects only matching stored items."
      : "";

  const footer =
    stylePreferences?.verbosity === "brief"
      ? extraCoverageNote
      : [
          "",
          "💡 Reply with a number to explore a story (e.g. \"explain 2\"), or ask for its link (e.g. \"link for 2\").",
          extraCoverageNote,
        ]
          .filter(Boolean)
          .join("\n");

  const maxSummaryChars = stylePreferences?.verbosity === "brief" ? 95 : matches.length > 5 ? 140 : 180;
  const itemBlocks: string[] = [];
  let runningLength = header.length + footer.length;

  for (let i = 0; i < matches.length; i += 1) {
    const item = matches[i]!;
    const cleanTitle = cleanInlineText(item.title);
    const fullSummary = item.summary ? cleanInlineText(item.summary) : "";
    const cleanSummary = fullSummary.slice(0, maxSummaryChars);
    const summaryText =
      cleanSummary && fullSummary.length > maxSummaryChars
        ? `${cleanSummary.replace(/\s+\S*$/, "")}…`
        : cleanSummary;
    const itemCategory = inferStoryCategory(item);
    const itemEmoji = inferTopicEmoji(item.title, [item.source], itemCategory, "📰");

    const lines = [`${i + 1}. ${itemEmoji} **${cleanTitle}**`];
    if (summaryText) lines.push(summaryText);
    lines.push(
      formatSourceLine(cleanInlineText(item.source), item.publishedAt ?? item.firstSeenAt, item.trustTier)
    );
    const block = lines.join("\n");

    const separatorLen = itemBlocks.length > 0 ? 2 : 0;
    if (runningLength + separatorLen + block.length > TELEGRAM_SAFE_LIMIT && itemBlocks.length > 0) {
      break;
    }
    itemBlocks.push(block);
    runningLength += separatorLen + block.length;
  }

  return applyStylePreferencesToText(
    `${header}${itemBlocks.join("\n\n")}${footer ? `\n${footer}` : ""}`,
    stylePreferences
  );
}

/**
 * Formats an explicit link request response using the actual stored canonical URL.
 */
export function formatStoryLinkResponse(
  item: Pick<BriefItemDetails, "title" | "source" | "publishedAt" | "url" | "trustTier">,
  stylePreferences?: ConversationStylePreferences | null
): string {
  const hasValidUrl = Boolean(item.url && /^https?:\/\//i.test(item.url));
  const lines = [
    "**🔗 Original Source**",
    "",
    `**${cleanInlineText(item.title)}**`,
    formatSourceLine(cleanInlineText(item.source), item.publishedAt, item.trustTier),
    "",
    hasValidUrl
      ? item.url
      : "I don't have a saved original link for this story.",
  ];
  return applyStylePreferencesToText(lines.join("\n"), stylePreferences);
}

/**
 * Formats an explicit request for all links from a brief or search list.
 */
export function formatAllStoryLinksResponse(
  items: ReadonlyArray<Pick<BriefItemDetails, "position" | "title" | "url">>,
  stylePreferences?: ConversationStylePreferences | null
): string {
  const header = "**🔗 Source Links**\n\n";
  const entries = items.map((item) => {
    const urlLine = item.url && /^https?:\/\//i.test(item.url)
      ? item.url
      : "No saved link available.";
    return `${item.position}. **${cleanInlineText(item.title)}**\n${urlLine}`;
  });
  return applyStylePreferencesToText(`${header}${entries.join("\n\n")}`, stylePreferences);
}

/**
 * Wraps a story explanation with consistent emoji heading, source line,
 * and honest evidence disclosure — without attaching an unsolicited URL.
 */
export function formatStoryExplanationResponse(params: {
  item: BriefItemDetails;
  explanationText: string;
  usedPage: boolean;
  stylePreferences?: ConversationStylePreferences | null;
}): string {
  const { item, explanationText, usedPage, stylePreferences } = params;
  const effectiveCategory =
    item.category ?? inferStoryCategory({ title: item.title, source: item.source, summary: item.summary });
  const emoji = inferTopicEmoji(item.title, [item.source], effectiveCategory, "📰");
  const cleanTitle = cleanInlineText(item.title);
  const body = normalizeDisplayText(explanationText).trim();
  const hasHeading =
    body.startsWith(`**${emoji}`) ||
    body.toLowerCase().startsWith(`**${cleanTitle.slice(0, 20).toLowerCase()}`);

  const lines: string[] = [];
  if (!hasHeading) {
    lines.push(`**${emoji} ${cleanTitle}**`, "");
  }
  lines.push(body);

  if (!/source:/i.test(body)) {
    lines.push(
      "",
      `**Source:** ${cleanInlineText(item.source)} · ${formatShortSourceDate(item.publishedAt)}${trustTierBadge(item.trustTier)}`
    );
  }

  if (!usedPage) {
    lines.push(
      "",
      "ℹ️ Based on the stored headline and feed summary — I couldn't retrieve the full article text. Ask \"original link\" if you'd like the source URL."
    );
  } else {
    lines.push(
      "",
      "ℹ️ Based on text extracted from the source page, not only the stored headline and feed summary."
    );
    if (stylePreferences?.verbosity !== "brief") {
      lines.push("", "💡 Ask \"original link\" if you'd like to read the full source page.");
    }
  }

  return applyStylePreferencesToText(lines.join("\n"), stylePreferences);
}

/**
 * Fallback explanation when AI models are temporarily unavailable.
 */
export function formatStoryDiscussionFallback(
  item: BriefItemDetails,
  usedQuestion: string | null,
  stylePreferences?: ConversationStylePreferences | null
): string {
  const effectiveCategory =
    item.category ?? inferStoryCategory({ title: item.title, source: item.source, summary: item.summary });
  const emoji = inferTopicEmoji(item.title, [item.source], effectiveCategory, "📰");
  const summary = item.summary
    ? cleanInlineText(item.summary)
    : "No saved feed summary was stored.";
  const lines = [
    `**${emoji} ${cleanInlineText(item.title)}**`,
    "",
    summary,
    "",
    `**Source:** ${cleanInlineText(item.source)} · ${formatShortSourceDate(item.publishedAt)}${trustTierBadge(item.trustTier)}`,
    "",
    usedQuestion
      ? `ℹ️ I couldn't reach my analysis models to answer "${usedQuestion}", so I'm sharing the stored summary only. Ask "original link" if you'd like the source URL.`
      : "ℹ️ My analysis models are temporarily unavailable, so I'm sharing the stored summary only. Ask \"original link\" if you'd like the source URL.",
  ];
  return applyStylePreferencesToText(lines.join("\n"), stylePreferences);
}

/**
 * Formats /watch list and natural-language watch listing identically using
 * dynamic category emojis, bold names, and ·-separated keywords.
 */
export function formatWatchListResponse(
  watchers: readonly TopicWatchEntry[],
  stylePreferences?: ConversationStylePreferences | null
): string {
  if (watchers.length === 0) {
    return applyStylePreferencesToText(
      [
        "**📡 Your Active Topic Watches**",
        "",
        "You don't have any topic watches configured yet.",
        "",
        "💡 Say \"monitor AI agents\" or use `/watch add name | keyword1, keyword2` to start tracking a topic.",
      ].join("\n"),
      stylePreferences
    );
  }

  const count = watchers.length;
  const activeCount = watchers.filter((w) => w.enabled !== false).length;
  const intro =
    activeCount === count
      ? `You're currently monitoring ${count} ${count === 1 ? "topic" : "topics"}:`
      : `You have ${count} configured topic ${count === 1 ? "watch" : "watches"} (${activeCount} active):`;

  const lines = ["**📡 Your Active Topic Watches**", "", intro, ""];
  watchers.forEach((watcher, index) => {
    const emoji = inferTopicEmoji(watcher.name, watcher.keywords, null, "📡");
    const statusSuffix = watcher.enabled === false ? " (paused)" : "";
    const keywordLine = watcher.keywords.join(" · ");
    lines.push(`${index + 1}. ${emoji} **${watcher.name}**${statusSuffix}`);
    if (keywordLine) lines.push(`   ${keywordLine}`);
    if (index < watchers.length - 1) lines.push("");
  });

  lines.push("", "ℹ️ Matching runs against your stored RSS/Atom feeds using literal keywords.");
  return applyStylePreferencesToText(lines.join("\n"), stylePreferences);
}

/**
 * Formats stored document search results cleanly and consistently.
 */
export function formatDocumentMatchesResponse(
  query: string,
  matches: readonly DocumentMatchEntry[],
  excerptFormatter: (excerpt: string, q: string) => string,
  stylePreferences?: ConversationStylePreferences | null
): string {
  if (matches.length === 0) {
    return applyStylePreferencesToText(
      [
        "**📄 Document Search**",
        "",
        `No stored document passages matched "${query}".`,
        "",
        "ℹ️ Search checks exact text matches in your extracted stored documents only.",
      ].join("\n"),
      stylePreferences
    );
  }

  const header = [
    "**📄 Matching Documents**",
    "",
    `Found ${matches.length} stored ${matches.length === 1 ? "match" : "matches"} for "${query}":`,
    "",
  ].join("\n");

  const blocks = matches.map((doc, idx) => {
    const snippet = excerptFormatter(doc.excerpt, query).trim();
    return `${idx + 1}. **${doc.filename}**\n   ID: ${doc.id}\n   ${snippet}`;
  });

  return applyStylePreferencesToText(`${header}${blocks.join("\n\n")}`, stylePreferences);
}

/**
 * Formats confirmation when the owner updates conversational style preferences.
 */
export function formatStylePreferenceConfirmation(prefs: ConversationStylePreferences): string {
  const active: string[] = [];
  if (prefs.emojis === "more") active.push("Emojis enabled");
  if (prefs.emojis === "minimal") active.push("Minimal emojis");
  if (prefs.emojis === "none") active.push("No emojis");
  if (prefs.verbosity === "brief") active.push("Brief answers");
  if (prefs.verbosity === "detailed") active.push("Detailed explanations");
  if (prefs.verbosity === "balanced") active.push("Balanced length");
  if (prefs.language === "simple") active.push("Simple, plain English");
  if (prefs.language === "standard") active.push("Standard language");
  if (prefs.structure === "structured") active.push("Structured formatting");

  const lead =
    prefs.emojis === "none"
      ? "Got it. I've updated your response style preferences:"
      : "✅ Got it! I've updated your response style preferences:";
  const summary =
    active.length > 0 ? active.map((entry) => `• ${entry}`).join("\n") : "• Default style active";

  return applyStylePreferencesToText(
    `${lead}\n\n${summary}\n\nI'll apply this in our conversation going forward.`,
    prefs
  );
}

/**
 * Formats clarification questions in a warm, natural assistant style.
 */
export function formatClarificationQuestion(
  question: string,
  stylePreferences?: ConversationStylePreferences | null
): string {
  const trimmed = question.trim();
  const base = !trimmed
    ? "Which story do you mean? 🤔"
    : trimmed.includes("🤔")
      ? trimmed
      : `🤔 ${trimmed}`;
  return applyStylePreferencesToText(base, stylePreferences);
}

