import { z } from "zod";
import { AllModelsUnavailableError, askAiWithFallback } from "../../ai/ask-ai-with-fallback.js";
import type { BriefCategory } from "../../brief/brief-categories.js";
import { config } from "../../config.js";
import {
  INTENT_IDS,
  resolvedIntentSchema,
  type IntentId,
  type ResolvedIntent,
} from "./intent-contract.js";
import { resolveTimeWindow, type TimeWindowResolution } from "./time-window.js";
import { normalizeLanguage } from "./language-normalizer.js";

const ORDINAL_MAP: Record<string, number> = {
  first: 1,
  "1st": 1,
  second: 2,
  "2nd": 2,
  third: 3,
  "3rd": 3,
  fourth: 4,
  "4th": 4,
  fifth: 5,
  "5th": 5,
  sixth: 6,
  "6th": 6,
  seventh: 7,
  "7th": 7,
  eighth: 8,
  "8th": 8,
  ninth: 9,
  "9th": 9,
  tenth: 10,
  "10th": 10,
};

const SPELLED_NUMBER_MAP: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i;

export type IntentResolverContext = {
  hasRecentBrief?: boolean;
  hasActiveStory?: boolean;
  hasRecentDocument?: boolean;
  isReply?: boolean;
  repliedEntityType?: string | null;
  repliedText?: string | null;
  lastUserMessage?: string | null;
  lastAssistantMessage?: string | null;
  lastIntent?: string | null;
  lastTopic?: string | null;
  now?: Date;
  timeZone?: string;
  allowLlm?: boolean;
};

function toTimeWindowParam(window: TimeWindowResolution | null) {
  if (!window) return null;
  return {
    label: window.label,
    hours: window.hours,
    sinceIso: window.since.toISOString(),
    untilIso: window.until.toISOString(),
    timeZone: window.timeZone,
    ambiguous: window.ambiguous,
  };
}

function buildIntent(
  intent: IntentId,
  partial: Partial<ResolvedIntent> = {}
): ResolvedIntent {
  return resolvedIntentSchema.parse({
    intent,
    confidence: 0.9,
    topic: null,
    category: null,
    timeWindow: null,
    storyReference: null,
    documentReference: null,
    reminderReference: null,
    watchName: null,
    watchKeywords: null,
    stylePreferences: null,
    needsClarification: false,
    clarificationQuestion: null,
    recommendedPlaybookId: null,
    reason: "",
    source: "deterministic",
    ...partial,
  });
}

export function extractStoryNumber(text: string): number | null {
  const lower = text.toLowerCase();
  const found = new Set<number>();

  for (const match of lower.matchAll(
    /\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th)\b/g
  )) {
    const value = ORDINAL_MAP[match[1]!];
    if (value) found.add(value);
  }
  for (const match of lower.matchAll(
    /\b(?:number|item|story|article|no\.?|#)\s*(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\b/g
  )) {
    const token = match[1]!;
    const value = SPELLED_NUMBER_MAP[token] ?? Number(token);
    if (Number.isInteger(value) && value >= 1 && value <= 99) found.add(value);
  }
  // Standalone short integer references like "link for 2" or "2"
  for (const match of lower.matchAll(/(?:^|[\s#(])(\d{1,2})(?=$|[\s.,!?)])/g)) {
    const value = Number(match[1]);
    if (Number.isInteger(value) && value >= 1 && value <= 99) {
      // Avoid mistaking "last 3 days" / "last 24 hours" for story numbers
      const prefix = lower.slice(Math.max(0, (match.index ?? 0) - 10), match.index ?? 0);
      const suffix = lower.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 10);
      if (!/\b(days?|hours?|hrs?|weeks?|months?|years?)\b/i.test(suffix) && !/\b(last|past)\s*$/i.test(prefix)) {
        found.add(value);
      }
    }
  }

  return found.size === 1 ? [...found][0]! : null;
}

export function extractReminderPosition(text: string): number | null {
  const match =
    /\b(?:reminder|alert)\s*(?:number|no\.?|#)?\s*(?:is\s*)?(\d{1,2})\b/i.exec(text) ??
    /\b(?:cancel|complete|mark\s+done|update|reschedule)\s+(?:the\s+)?(?:numbered\s+)?reminder\s*(?:number|no\.?|#)?\s*(\d{1,2})\b/i.exec(text);
  if (!match) return null;
  const position = Number(match[1]);
  return Number.isInteger(position) && position >= 1 && position <= 50 ? position : null;
}

export function extractReminderQuery(text: string): string | null {
  const match =
    /\b(?:cancel|complete|remove|delete|update|reschedule)\s+(?:the\s+)?reminder\s+(?:to|for|about|called|named)\s+(.+)$/i.exec(text) ??
    /\b(?:cancel|complete|remove|delete|update|reschedule)\s+(?:the\s+)?(.+?)\s+reminder\b/i.exec(text) ??
    /\b(?:cancel|complete|remove|delete)\s+(?:the\s+)?(?:reminder\s+)?(?:about|for|to)\s+(.+)$/i.exec(text);
  if (!match?.[1]) return null;
  return cleanTopicPhrase(match[1].replace(/[?.!]+$/g, "")) || null;
}

export function isNegatedOperationalInstruction(text: string): boolean {
  const lower = text.toLowerCase();
  if (/^(?:no|don'?t\s+want)\s+(?:more\s+)?news\b/i.test(lower)) return true;
  const hasDestructiveOrReminderAction =
    /\b(cancel|delete|remove|stop|clear|remind|reminder|news|watch)\b/.test(lower);
  if (!hasDestructiveOrReminderAction) return false;
  if (
    /\b(?:don'?t|do\s+not|never|no\s+longer|prefer\s+not|rather\s+not|would\s+rather\s+not)\b/.test(lower) ||
    /\b(?:am|is|are|was|were)\s+(?:not|never)\s+(?:going\s+to|planning\s+to|want(?:ing)?\s+to)\b/.test(lower) ||
    /\b(?:refrain\s+from|avoid)\s+(?:cancelling|canceling|deleting|removing|clearing|reminding)\b/.test(lower) ||
    /\b(?:not|except|excluding)\s+(?:reminder|document|watch|the\s+(?:reminder|document|watch)|that|this|it)\b/.test(lower) ||
    /\b(?:not\s+(?:cancel|delete|remove|stop|clear|remind)|don'?t\s+(?:cancel|delete|remove|stop|clear|remind))\b/.test(lower)
  ) {
    return true;
  }
  return false;
}

export function hasAmbiguousDestructivePronoun(text: string): boolean {
  return /^(?:delete|cancel|remove|stop)\s+(?:it|that|this)(?:\s+(?:one|reminder|document|watch))?[?.!]*$/i.test(text.trim());
}

function detectCategories(lower: string): BriefCategory[] {
  const matches: BriefCategory[] = [];
  if (/\b(nigeria|nigerian|nitda|fmcide|ndpc|ncc|lagos|abuja)\b/.test(lower)) matches.push("Nigeria");
  if (/\b(quantum|qml|qubit)\b/.test(lower)) matches.push("Quantum");
  if (/\b(ai|artificial intelligence|llm|agents?|agentic|gemini|openai|anthropic|mcp|model context protocol)\b/.test(lower)) matches.push("AI");
  if (/\b(cybersecurity|security|infosec|vulnerability|cve|ransomware)\b/.test(lower)) matches.push("Security");
  if (/\b(africa|african)\b/.test(lower)) matches.push("Africa");
  if (/\b(tech|technology|software|backend|developer|cloud|api|open[\s-]source|startup|startups|digital policy)\b/.test(lower)) matches.push("Tech");
  if (/\b(science|scientific|physics|research paper|nasa|astronomy|space mission)\b/.test(lower)) matches.push("Science");
  if (/\b(opportunit(?:y|ies)|scholarships?|fellowships?|grants?)\b/.test(lower)) matches.push("Opportunities");
  if (/\b(world|global)\b/.test(lower)) matches.push("World");
  return matches;
}

function cleanTopicPhrase(raw: string): string {
  return raw
    .replace(/^(?:the|a|an)\s+/i, "")
    // Strip "space" ONLY when used as an ecosystem noun ("AI space", "tech space", "Nigerian fintech space")
    .replace(/\b(ai|tech|technology|startup|fintech|policy|digital|nigeria|nigerian|african|quantum|crypto|security)\s+space\b/gi, "$1")
    .replace(/\b(?:today(?:'s)?|yesterday(?:'s)?|this week|past week|last week|this month|last \d+ (?:days?|hours?|hrs?)|since \w+|in the news|developments?|updates?|news|stories|happening)\b/gi, " ")
    .replace(/[?.!,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function proposeWatchFromTopic(topic: string): { watchName: string; watchKeywords: string[] } {
  const cleaned = cleanTopicPhrase(topic)
    .replace(/^developments?\s+(?:in|on|about)\s+/i, "")
    .replace(/^(?:in|on|about|for)\s+/i, "")
    .trim();
  const display = cleaned || topic.trim().slice(0, 60);
  const watchName = display.charAt(0).toUpperCase() + display.slice(1, 79);
  const parts = cleaned
    .split(/[,;&]+|\band\b/i)
    .map((part) => part.trim().toLocaleLowerCase())
    .filter((part) => part.length >= 2);
  const keywords = parts.length > 0 ? parts.slice(0, 8) : [display.toLocaleLowerCase()];
  return { watchName, watchKeywords: [...new Set(keywords)] };
}

function extractDocumentSearchQuery(text: string): string | null {
  const patterns = [
    /(?:find|search|look\s+for|locate|show|check)\s+(?:the\s+)?(?:document|file|pdf|docx|note|upload)s?\s+(?:containing|about|mentioning|for|with|named|called)\s+(.+)/i,
    /(?:find|search|locate|show)\s+(?:my\s+)?(.+?)\s+(?:document|file|pdf|docx)\b/i,
    /(?:find|search|locate|open)\s+my\s+(.+)/i,
    /(?:search\s+(?:my\s+)?documents?\s+for)\s+(.+)/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text.trim());
    if (match?.[1]) {
      const cleaned = match[1].replace(/[?.!]+$/g, "").replace(/^my\s+/i, "").trim();
      if (cleaned.length >= 2) return cleaned.slice(0, 120);
    }
  }
  return null;
}

function detectStylePreferences(text: string, hasStoryContext: boolean, lastIntent?: string | null) {
  const lower = text.trim().toLowerCase();
  const patch: {
    emojis?: "more" | "minimal" | "none";
    verbosity?: "brief" | "balanced" | "detailed";
    language?: "simple" | "standard";
    structure?: "structured" | "natural";
  } = {};

  if (/\b(?:no|stop|don'?t\s+use|without|remove|disable)\s+(?:any\s+)?emojis?\b/.test(lower)) {
    patch.emojis = "none";
  } else if (/\b(?:minimal|fewer|less)\s+emojis?\b/.test(lower)) {
    patch.emojis = "minimal";
  } else if (/\b(?:send|use|add|include|more)\s+emojis?\b|^emojis?[!.?\s]*$/i.test(lower)) {
    patch.emojis = "more";
  }

  if (/\b(?:be\s+brief|keep\s+(?:it|answers?|replies?|responses?)\s+(?:brief|short|concise)|shorter\s+(?:answers?|replies?|responses?))\b/.test(lower)) {
    patch.verbosity = "brief";
  } else if (
    /\b(?:be\s+more\s+detailed|give\s+more\s+details?(?:\s+in\s+(?:your\s+)?(?:answers?|replies?|responses?))?|detailed\s+(?:answers?|replies?|responses?)|longer\s+(?:answers?|replies?|responses?)|always\s+explain\s+more)\b/.test(lower) ||
    (/^explain\s+more[!.?\s]*$/i.test(lower) &&
      (!hasStoryContext ||
        lastIntent === "GENERAL_CONVERSATION" ||
        lastIntent === "UPDATE_STYLE_PREFERENCE" ||
        lastIntent === "GET_SYSTEM_INFO"))
  ) {
    patch.verbosity = "detailed";
  } else if (/\b(?:normal\s+length|balanced\s+answers?)\b/.test(lower)) {
    patch.verbosity = "balanced";
  }

  if (/\b(?:use\s+simple\s+(?:english|words|language)|simple\s+english|plain\s+english|speak\s+simply)\b/.test(lower)) {
    patch.language = "simple";
  } else if (/\bstandard\s+english\b/.test(lower)) {
    patch.language = "standard";
  }

  if (/\b(?:structure\s+(?:your\s+)?(?:answers?|replies?|responses?)|use\s+(?:structured\s+)?answers?|use\s+bullet\s+points|better\s+structured|well[\s-]structured)\b/.test(lower)) {
    patch.structure = "structured";
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

const CONVERSATIONAL_LAST_INTENTS = new Set([
  "GENERAL_CONVERSATION",
  "GET_SYSTEM_INFO",
  "UPDATE_STYLE_PREFERENCE",
  "UNSUPPORTED_CAPABILITY",
]);

/**
 * Deterministic-first intent resolver. Handles ordinary commands, style preferences,
 * runtime self-awareness, integration questions, news/topic/time queries, story
 * references, topic watches, documents, and planned capabilities without unnecessary LLM calls.
 */
export function resolveIntentDeterministic(
  rawText: string,
  context: IntentResolverContext = {}
): ResolvedIntent | null {
  const text = normalizeLanguage(rawText).normalized.trim();
  if (!text) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 1,
      recommendedPlaybookId: "general-conversation",
      reason: "empty message",
    });
  }

  const lower = text.toLowerCase();
  if (isNegatedOperationalInstruction(text)) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 1,
      recommendedPlaybookId: "general-conversation",
      reason: "Negated operational instruction; do not execute the negated action",
    });
  }
  if (hasAmbiguousDestructivePronoun(text)) {
    if (/^\s*cancel\s+(?:it|that|this)/i.test(text)) {
      return buildIntent("CANCEL_REMINDER", {
        confidence: 0.6,
        reminderReference: null,
        needsClarification: true,
        clarificationQuestion: "Which exact reminder should I cancel? Say the reminder number or title.",
        recommendedPlaybookId: "reminder-management",
        reason: "Ambiguous reminder pronoun requires explicit target",
      });
    }
    return buildIntent(
      /document|file|pdf|docx|cv|upload/i.test(text) ? "DELETE_DOCUMENT" : "GENERAL_CONVERSATION",
      {
        confidence: 0.6,
        needsClarification: true,
        clarificationQuestion: "Which exact item should I delete or remove? Please give its exact ID or name.",
        recommendedPlaybookId: /document|file|pdf|docx|cv|upload/i.test(text) ? "document-intelligence" : "general-conversation",
        reason: "Ambiguous destructive pronoun requires explicit target",
      }
    );
  }
  const now = context.now ?? new Date();
  const timeZone = context.timeZone ?? (config.OWNER_TIME_ZONE || "Africa/Lagos");
  const timeWindow = resolveTimeWindow(text, now, timeZone);
  const storyNumber = extractStoryNumber(text);
  const categories = detectCategories(lower);
  const category = categories[0] ?? null;
  const uuidMatch = UUID_RE.exec(text);
  const hasActiveStoryForStyleCheck = Boolean(
    context.repliedEntityType === "brief" ||
    context.repliedEntityType === "message_context" ||
    context.hasActiveStory
  );
  const hasStoryContextForFollowUp = Boolean(
    hasActiveStoryForStyleCheck || context.hasRecentBrief
  );

  // 0a. Runtime self-awareness questions ("What AI model are you using?", "What feeds do you track?")
  if (
    /\b(?:what|which)\s+(?:ai\s+model|models?|llm|gemini\s+model|engine)s?\s+(?:are\s+you|do\s+you|is\s+pios)\b|\b(?:what|which)\s+(?:ai\s+model|llm)s?\b.*\b(?:using|running|powered)\b|\b(?:what\s+can\s+you\s+do|your\s+(?:current\s+)?capabilities|what\s+playbooks|which\s+playbooks|system\s+status|runtime\s+status)\b|\b(?:what|which)\s+(?:news\s+)?(?:feeds?|sources?)\s+(?:do\s+you|are\s+you|are\s+configured|do\s+we)\b/i.test(lower)
  ) {
    return buildIntent("GET_SYSTEM_INFO", {
      confidence: 0.96,
      topic: cleanTopicPhrase(text) || "runtime configuration",
      recommendedPlaybookId: "general-conversation",
      reason: "Deterministic runtime self-awareness / introspection request",
    });
  }
  if (/^(?:what\s+can\s+you\s+(?:currently\s+)?do|list\s+all\s+your\s+active\s+capabilities|what\s+active\s+capabilities\s+do\s+you\s+have)[?.!]*$/i.test(lower)) {
    return buildIntent("GET_SYSTEM_INFO", {
      confidence: 0.96,
      topic: "available PIOS capabilities",
      recommendedPlaybookId: "general-conversation",
      reason: "Deterministic capability inventory question",
    });
  }

  // 0b. Conversational style directives ("Send emojis", "Be brief", "Use simple English", etc.)
  const stylePatch = detectStylePreferences(text, hasActiveStoryForStyleCheck, context.lastIntent);
  if (stylePatch && text.length <= 120) {
    return buildIntent("UPDATE_STYLE_PREFERENCE", {
      confidence: 0.95,
      topic: "conversation style preferences",
      stylePreferences: stylePatch,
      recommendedPlaybookId: "general-conversation",
      reason: "Deterministic conversational style instruction",
    });
  }

  // 0c. Constructive integration / capability how-to questions ("How can I make you see my Twitter feed?")
  if (
    /\b(?:how\s+(?:can|do|could|would)\s+i\s+(?:make\s+you|get\s+you\s+to|connect|give\s+you|let\s+you)|can\s+i\s+(?:connect|give\s+you|hook\s+up)|how\s+to\s+(?:connect|integrate))\b/i.test(lower)
  ) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 0.93,
      topic: cleanTopicPhrase(text) || "integration options",
      recommendedPlaybookId: "general-conversation",
      reason: "Integration / capability guidance question",
    });
  }

  if (/^(?:explain\s+(?:ai|mcp|quantum\s+computing|transformers|oauth|rest\s+apis?|cloud\s+computing)|what\s+is\s+(?:mcp|the\s+meaning\s+of\s+a\s+research\s+library))[?.!]*$/i.test(lower) ||
      /^how\s+(?:does|do)\s+(?:a\s+database|oauth|a\s+webhook)\s/.test(lower)) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 0.94,
      topic: cleanTopicPhrase(text) || "concept explanation",
      recommendedPlaybookId: "general-conversation",
      reason: "Conceptual explanation does not require research discovery",
    });
  }

  // 0d. Short elliptical conversational follow-ups ("How", "Why?", "Which one?", "Explain" after conversational turns)
  const isEllipticalFollowUp = /^(?:how|why|what|explain|clarify|which\s+one|meaning|go\s+on|continue|and\s+then|how\s+so|why\s+so|like\s+how|in\s+what\s+way|elaborate)[?.!\s]*$/i.test(text);
  const repliedIsNonStoryMessage = Boolean(
    context.isReply &&
    context.repliedText &&
    context.repliedEntityType !== "brief" &&
    context.repliedEntityType !== "message_context"
  );
  const lastTurnWasConversational = Boolean(
    !context.isReply &&
    context.lastAssistantMessage &&
    context.lastIntent &&
    CONVERSATIONAL_LAST_INTENTS.has(context.lastIntent)
  );
  if (
    isEllipticalFollowUp &&
    (repliedIsNonStoryMessage ||
      lastTurnWasConversational ||
      (!hasStoryContextForFollowUp && Boolean(context.lastAssistantMessage)))
  ) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 0.91,
      topic: context.lastTopic ?? null,
      recommendedPlaybookId: "general-conversation",
      reason: "Short elliptical follow-up in active conversation",
    });
  }

  // 1. Unsupported unimplemented action and integration requests
  if (
    /\b(?:google\s+scholar|linkedin|slack|whatsapp|mastodon|bank\s+account|email\s+inbox|iphone\s+notifications|send\s+(?:a\s+)?(?:text|message)|log\s+in\s+to\s+x|post\s+(?:a\s+)?message|read\s+(?:my\s+)?(?:twitter|x)\s+feed|connect\s+(?:my\s+)?(?:twitter|x)\s+(?:account|feed))\b/i.test(lower) ||
    /\b(?:schedule\s+(?:a\s+)?meeting|sync\s+(?:my\s+)?(?:google\s+)?calendar|read\s+(?:this\s+)?link\s+instead|upload\s+a\s+pdf|read\s+my\s+email)\b/i.test(lower)
  ) {
    return buildIntent("UNSUPPORTED_CAPABILITY", {
      confidence: 0.94,
      topic: cleanTopicPhrase(text) || "external integration",
      recommendedPlaybookId: "general-conversation",
      reason: "External integration or action is not implemented",
    });
  }

  // 1a. Unsupported unimplemented action requests (calendar sync & bookmarks remain unsupported!)
  if (/\b(my\s+schedule|my\s+calendar|google\s+calendar|save\s+this|bookmark\s+this)\b/.test(lower)) {
    return buildIntent("UNSUPPORTED_CAPABILITY", {
      confidence: 0.92,
      topic: lower.includes("schedule") || lower.includes("calendar")
        ? "external calendar syncing"
        : "saving or bookmarking items",
      reason: "Matched unimplemented calendar/bookmark request",
    });
  }

  if (
    /^how\s+(?:can|could|would|should|do)\s+(?:i|we)\s+(?:use|apply|work\s+with)\s+(?:it|that|this|those|these)\b/i.test(text)
  ) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 0.92,
      topic: context.lastTopic ?? null,
      recommendedPlaybookId: "general-conversation",
      reason: "How-to question refers to an item rather than requesting news",
    });
  }

  // 1b. Layer 11 Reminder Management (list / complete / cancel / update / create)
  if (
    /\b(?:list|show|what\s+are|what\s+reminders|check|see)\s+(?:all\s+)?(?:my\s+)?reminders?\b|\bmy\s+reminders?\b|\bupcoming\s+reminders?\b/.test(lower)
  ) {
    return buildIntent("LIST_REMINDERS", {
      confidence: 0.96,
      recommendedPlaybookId: "reminder-management",
      reason: "Deterministic list reminders request",
    });
  }

  if (
    /\b(?:mark|complete|finish|done\s+with)\b.*\breminder\b|\breminder\b.*\b(?:done|completed?)\b|^(?:mark\s+(?:it|that|this)\s+done|complete\s+(?:it|that|this\s+reminder))$/i.test(lower)
  ) {
    const query = cleanTopicPhrase(
      text.replace(/\b(?:mark|complete|finish|done|with|my|the|reminder|as)\b/gi, " ")
    );
    return buildIntent("COMPLETE_REMINDER", {
      confidence: 0.93,
      reminderReference: {
        reminderId: uuidMatch?.[0] ?? null,
        query: query && query.length >= 2 ? query : null,
        position: storyNumber,
        refersToPrevious: !uuidMatch && (!query || /^(?:it|that|this|last)$/i.test(query)),
      },
      recommendedPlaybookId: "reminder-management",
      reason: "Deterministic complete reminder request",
    });
  }

  if (
    /\b(?:cancel|delete|remove|stop|clear)\b.*\breminder\b|^(?:cancel|delete|remove)\s+(?:it|that|this\s+reminder)$/i.test(lower)
  ) {
    const position = extractReminderPosition(text);
    const query = extractReminderQuery(text);
    const pronounOnly = /^(?:cancel|delete|remove)\s+(?:it|that|this)(?:\s+reminder)?[?.!]*$/i.test(text);
    const needsClarification = pronounOnly || (!uuidMatch && position === null && query === null);
    return buildIntent("CANCEL_REMINDER", {
      confidence: needsClarification ? 0.6 : 0.93,
      reminderReference: {
        reminderId: uuidMatch?.[0] ?? null,
        query: query && query.length >= 2 ? query : null,
        position,
        refersToPrevious: false,
      },
      needsClarification,
      clarificationQuestion: needsClarification
        ? "Which exact reminder should I cancel? Say the reminder number or title."
        : null,
      recommendedPlaybookId: "reminder-management",
      reason: "Deterministic cancel/delete reminder request",
    });
  }

  if (
    /\b(?:move|reschedule|postpone|change|edit|update|shift|push)\b.*\breminder\b|\b(?:move|reschedule|postpone|push)\s+(?:it|that|this)\s+(?:to|until|for)\b/.test(lower)
  ) {
    const queryMatch =
      /\b(?:the|my)\s+(.+?)\s+reminder\b/i.exec(text) ??
      /\breminder\s+(?:for|about|on|called|named)\s+(.+?)\s+(?:to|at|until|for)\b/i.exec(text);
    const extractedQuery = queryMatch?.[1] ? cleanTopicPhrase(queryMatch[1]) : null;
    const needsClarification = /\b(?:by\s+two\s+days|sometime|asap|later)\b/i.test(lower) && !/\b(?:tomorrow|monday|today|tonight|\d{1,2}(?:am|pm|:\d{2}))\b/i.test(lower);
    return buildIntent("UPDATE_REMINDER", {
      confidence: 0.92,
      topic: text.slice(0, 160),
      reminderReference: {
        reminderId: uuidMatch?.[0] ?? null,
        query: extractedQuery && extractedQuery.length >= 2 ? extractedQuery : null,
        position: storyNumber,
        refersToPrevious: !uuidMatch && !extractedQuery,
      },
      needsClarification,
      clarificationQuestion: needsClarification ? "What exact date and time should I move the reminder to?" : null,
      recommendedPlaybookId: "reminder-management",
      reason: "Deterministic reschedule/update reminder request",
    });
  }

  if (
    /\b(?:remind\s+me|set\s+(?:a|an)\s+(?:urgent\s+)?(?:daily|weekly|monthly)?\s*reminder|add\s+(?:a|an|urgent)?\s*reminder)\b/.test(lower)
  ) {
    const hasBareSchedule = /\b(?:tomorrow|today|tonight|next\s+\w+|every\s+\w+|\b(?:at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|in\s+\d+\s+(?:minute|hour|day|week)s?)\b)/i.test(text);
    const needsClarification = !hasBareSchedule;
    return buildIntent("CREATE_REMINDER", {
      confidence: 0.95,
      topic: text.slice(0, 160),
      needsClarification,
      clarificationQuestion: needsClarification ? "When should I remind you?" : null,
      recommendedPlaybookId: "reminder-management",
      reason: "Deterministic create reminder request",
    });
  }

  // 2. Scholarships / fellowships / graduate funding (planned playbook)
  if (/\b(scholarships?|fellowships?|postgraduate\s+funding|fully\s+funded|phd\s+funding|master'?s?\s+funding|research\s+grants?|latest\s+opportunities?|new\s+opportunit(?:y|ies))\b/.test(lower)) {
    return buildIntent("GET_SCHOLARSHIP_INFORMATION", {
      confidence: 0.94,
      topic: cleanTopicPhrase(text) || "scholarships",
      recommendedPlaybookId: "scholarship-intelligence",
      reason: "Matched scholarship/fellowship opportunity request",
    });
  }

  // 3. Career / jobs / CV / professional profile (planned playbook)
  if (/\b(career\s+profile|my\s+profile|my\s+cv|my\s+resume|tailor\s+(?:my\s+)?cv|find\s+(?:me\s+)?jobs?|job\s+search|backend\s+(?:developer\s+)?jobs?|open\s+roles?|internships?|graduate\s+programmes?|jobs?\s+wey\s+i\s+fit)\b/.test(lower)) {
    return buildIntent("GET_CAREER_INFORMATION", {
      confidence: 0.93,
      topic: cleanTopicPhrase(text) || "career intelligence",
      recommendedPlaybookId: "career-intelligence",
      reason: "Matched career/job/CV request",
    });
  }

  // 4. Story link requests ("link for 2", "give me the link to the third story", "original link")
  const asksForLink = /\b(links?|urls?|source\s+link|original\s+link|where\s+can\s+i\s+read)\b/.test(lower);
  if (asksForLink) {
    const allItems = /\ball\s+(?:the\s+)?links?\b/.test(lower);
    const hasStoryContext = Boolean(
      storyNumber !== null ||
      allItems ||
      context.hasActiveStory ||
      context.hasRecentBrief ||
      context.repliedEntityType === "brief" ||
      context.repliedEntityType === "message_context" ||
      /\b(that|this|the|same)\s+(?:story|article|one|item)\b|\boriginal\s+link\b/.test(lower)
    );
    if (hasStoryContext) {
      return buildIntent("GET_STORY_LINK", {
        confidence: 0.95,
        storyReference: {
          itemNumber: allItems ? null : storyNumber,
          allItems,
          refersToPrevious: storyNumber === null && !allItems,
        },
        recommendedPlaybookId: "news-intelligence",
        reason: "Deterministic story link request",
      });
    }
  }

  // 5. Explicit story explanation ("tell me more about number 2", "explain the second article", "what is story 3 about")
  const asksForExplanation = /\b(tell\s+me\s+more|talk\s+more|more\s+about|more\s+details?|explain|what\s+(?:is|was)\s+(?:it|this|that|number|story|item|the\s+\w+)\s+about|summarize|summarise|break\s+(?:it|this|that)\s+down|continue|go\s+deeper|elaborate|what\s+does\s+(?:that|this)\s+mean|why\s+is\s+(?:this|that|it)\s+(?:important|significant|relevant))\b/.test(lower);
  const referencesStoryPhrase = /\b(number|item|story|article|one|first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|this|that|same|development)\b/.test(lower);
  const isBareNumberReply = /^(?:no\.?\s*)?#?\d{1,2}[?.!]*$/i.test(text);
  const isBareThisOne = /^(?:this\s+one|that\s+one|this\s+story|that\s+story|this)[?.!]*$/i.test(text);

  if (
    storyNumber !== null &&
    (asksForExplanation ||
      context.repliedEntityType === "brief" ||
      context.repliedEntityType === "message_context" ||
      (isBareNumberReply && hasStoryContextForFollowUp) ||
      /\b(story|item|article|number|first|second|third|fourth|fifth|sixth|seventh|eighth|1st|2nd|3rd|4th|5th|6th|7th|8th)\b/.test(lower))
  ) {
    return buildIntent("EXPLAIN_STORY", {
      confidence: 0.94,
      storyReference: {
        itemNumber: storyNumber,
        allItems: false,
        refersToPrevious: false,
      },
      recommendedPlaybookId: "news-intelligence",
      reason: `Deterministic reference to brief item #${storyNumber}`,
    });
  }

  if (
    hasStoryContextForFollowUp &&
    /\b(?:what\s+did\s+(?:the\s+)?(?:ai\s+)?story\s+say|which\s+one\s+is\s+most\s+important|why\s+is\s+that\s+approach\s+important|why\s+does\s+(?:this|that)\s+matter|compare\s+these\s+two\s+approaches|tell\s+me\s+more)\b/i.test(lower)
  ) {
    const needsClarification = /\b(?:which\s+one|compare\s+these\s+two)\b/i.test(lower);
    return buildIntent(needsClarification ? "CONTINUE_STORY_DISCUSSION" : "CONTINUE_STORY_DISCUSSION", {
      confidence: 0.91,
      topic: cleanTopicPhrase(text) || null,
      storyReference: {
        itemNumber: storyNumber,
        allItems: false,
        refersToPrevious: storyNumber === null,
      },
      needsClarification,
      clarificationQuestion: needsClarification ? "Which two approaches or items do you mean?" : null,
      recommendedPlaybookId: "news-intelligence",
      reason: "Deterministic contextual story discussion follow-up",
    });
  }

  // Follow-up discussion referencing active story, recent list, or replied story message
  if (
    hasStoryContextForFollowUp &&
    ((asksForExplanation &&
      (referencesStoryPhrase ||
        /^(?:continue|elaborate|explain(?:\s+further|\s+more)?|go\s+deeper|tell\s+me\s+more|talk\s+more(?:\s+on\s+this)?|more\s+please)[?.!]*$/i.test(text))) ||
      isBareThisOne)
  ) {
    const isContinuation = /\b(continue|mean\s+for|implications?|why\s+does|why\s+is\s+(?:this|that|it)\s+(?:important|significant|relevant)|who\s+is\s+affected|next|follow[\s-]?up|talk\s+more)\b/.test(lower);
    return buildIntent(
      isContinuation ? "CONTINUE_STORY_DISCUSSION" : "EXPLAIN_STORY",
      {
        confidence: 0.9,
        topic: cleanTopicPhrase(text) || null,
        storyReference: {
          itemNumber: null,
          allItems: false,
          refersToPrevious: true,
        },
        recommendedPlaybookId: "news-intelligence",
        reason: "Follow-up referencing active story or replied message",
      }
    );
  }

  // 6. Topic watches (list / create / remove)
  if (/^(?:what\s+am\s+i\s+following|what\s+topics?\s+am\s+i\s+following|do\s+i\s+watch\s+.+|show\s+all\s+current\s+topic\s+alerts)[?.!]*$/i.test(lower) ||
      /\b(?:list|show)\s+(?:all\s+)?(?:my\s+)?(?:topic\s+)?(?:watches|watchers|alerts)\b/i.test(lower)) {
    return buildIntent("LIST_TOPIC_WATCHES", {
      confidence: 0.96,
      recommendedPlaybookId: "topic-monitoring",
      reason: "Deterministic topic watch list request",
    });
  }
  if (/\b(what|which|show|list|see)\s+(?:topics?|watches?|watchers?|things?)\s+(?:am\s+i|are\s+we|i'?m)\s+(?:monitoring|watching|tracking)\b|\blist\s+(?:my\s+)?(?:topic\s+)?watch(?:es|ers)?\b|\bmy\s+(?:topic\s+)?watch(?:es|ers)?\b/.test(lower)) {
    return buildIntent("LIST_TOPIC_WATCHES", {
      confidence: 0.96,
      recommendedPlaybookId: "topic-monitoring",
      reason: "Deterministic list topic watches request",
    });
  }

  if (/^(?:unsubscribe\s+from|stop\s+(?:alerting\s+me\s+for|monitoring)|cancel\s+monitoring|do\s+not\s+alert\s+me\s+for|remove\s+all\s+watches)[?.!]*$/i.test(lower)) {
    return buildIntent("REMOVE_TOPIC_WATCH", {
      confidence: 0.92,
      watchName: null,
      needsClarification: /\ball\b|^unsubscribe|^stop monitoring|^cancel monitoring/i.test(lower),
      clarificationQuestion: "Which topic watch would you like me to remove?",
      recommendedPlaybookId: "topic-monitoring",
      reason: "Deterministic remove topic watch request",
    });
  }

  const removeWatchMatch = /^(?:stop\s+(?:monitoring|watching|tracking)|remove|delete)\s+(?:the\s+)?(?:topic\s+)?(?:watch(?:er)?\s+)?(?:for|on|about|named|called)?\s*(.+)$/i.exec(text);
  if (removeWatchMatch && /\b(monitor|watch|watching|tracking|tracker)\b/.test(lower)) {
    const watchName = removeWatchMatch[1]!.replace(/[?.!]+$/g, "").trim().slice(0, 80);
    return buildIntent("REMOVE_TOPIC_WATCH", {
      confidence: 0.9,
      watchName: watchName || null,
      needsClarification: !watchName,
      clarificationQuestion: watchName ? null : "Which topic watch would you like me to remove?",
      recommendedPlaybookId: "topic-monitoring",
      reason: "Deterministic remove topic watch request",
    });
  }

  if (/^(?:add(?:\s+(?:a|an))?\s+(?:watch(?:er)?|topic)|keep\s+an\s+eye\s+on|create\s+a\s+watch\s+for)\b/i.test(lower)) {
    const subject = text
      .replace(/^(?:please\s+)?(?:add(?:\s+(?:a|an))?\s+(?:watch(?:er)?|topic)|keep\s+an\s+eye\s+on|create\s+a\s+watch\s+for)\b\s*/i, "")
      .replace(/^(?:for|on|about)\s+/i, "")
      .replace(/[?.!]+$/g, "")
      .trim();
    const { watchName, watchKeywords } = proposeWatchFromTopic(subject);
    return buildIntent("CREATE_TOPIC_WATCH", {
      confidence: watchName.length >= 2 ? 0.92 : 0.6,
      topic: subject.slice(0, 120),
      watchName: watchName.length >= 2 ? watchName : null,
      watchKeywords: watchName.length >= 2 ? watchKeywords : null,
      needsClarification: watchName.length < 2,
      clarificationQuestion: "What topic and keywords would you like me to monitor?",
      recommendedPlaybookId: "topic-monitoring",
      reason: "Deterministic broad create topic watch request",
    });
  }

  const createWatchMatch = /^(?:please\s+)?(?:monitor|watch|track|alert\s+me\s+(?:on|about)|notify\s+me\s+(?:on|about))\s+(?:developments?\s+(?:in|on|about)\s+|news\s+(?:about|on)\s+)?(.+)$/i.exec(text);
  if (
    createWatchMatch &&
    !/\bwhat\s+topics?\b/i.test(lower) &&
    !/\b(?:policy\s+version|draft\s+bill|regulatory\s+diff|version\s+history)\b/i.test(lower)
  ) {
    const subject = createWatchMatch[1]!.replace(/[?.!]+$/g, "").trim();
    const { watchName, watchKeywords } = proposeWatchFromTopic(subject);
    const tooShort = watchName.length < 2;
    return buildIntent("CREATE_TOPIC_WATCH", {
      confidence: tooShort ? 0.6 : 0.92,
      topic: subject.slice(0, 120),
      watchName: tooShort ? null : watchName,
      watchKeywords: tooShort ? null : watchKeywords,
      needsClarification: tooShort,
      clarificationQuestion: tooShort
        ? "What topic and keywords would you like me to monitor?"
        : null,
      recommendedPlaybookId: "topic-monitoring",
      reason: "Deterministic create topic watch request",
    });
  }

  // 7. Documents (delete / search)
  if (/\b(delete|remove)\b/.test(lower) && /\b(documents?|files?|pdf|docx|proposal|cv|upload)\b/.test(lower)) {
    const documentId = uuidMatch?.[0] ?? null;
    const isAmbiguous = !documentId;
    return buildIntent("DELETE_DOCUMENT", {
      confidence: documentId ? 0.95 : 0.85,
      documentReference: {
        documentId,
        query: documentId ? null : cleanTopicPhrase(text.replace(/\b(delete|remove|old|the|my|document|file|pdf|docx)\b/gi, " ")),
        refersToPrevious: /\b(that|this|last|uploaded)\s+(?:document|file)\b/.test(lower),
      },
      needsClarification: isAmbiguous,
      clarificationQuestion: isAmbiguous
        ? "Which exact document should I delete? Please provide the document ID (or search first with /docsearch)."
        : null,
      recommendedPlaybookId: "document-intelligence",
      reason: "Deterministic document delete request",
    });
  }

  if (/\b(documents?|files?|pdf|docx|proposal|uploaded)\b/.test(lower) && /\b(find|search|locate|look|check|show|where|containing|about|mention)\b/.test(lower)) {
    const query = extractDocumentSearchQuery(text) ?? cleanTopicPhrase(text);
    const usable = Boolean(query && query.length >= 2);
    return buildIntent("SEARCH_DOCUMENTS", {
      confidence: usable ? 0.92 : 0.72,
      documentReference: {
        documentId: uuidMatch?.[0] ?? null,
        query: usable ? query : null,
        refersToPrevious: /\b(document\s+i\s+uploaded|last\s+document|that\s+document)\b/.test(lower),
      },
      needsClarification: !usable,
      clarificationQuestion: usable
        ? null
        : "What word or phrase should I search for in your stored documents?",
      recommendedPlaybookId: "document-intelligence",
      reason: "Deterministic document search request",
    });
  }

  // 7b. Planned Nigeria regulatory policy-version tracking (distinct from Nigeria news!)
  if (
    /\b(?:policy\s+version|draft\s+bill|regulatory\s+diff|version\s+history|track\s+(?:the\s+)?(?:nitda|ndpc|cbn|ncc|fmcide)\s+(?:bill|policy|guideline|framework|act|regulation)|compare\s+(?:policy|draft)\s+versions?)\b/i.test(lower)
  ) {
    return buildIntent("GET_NIGERIA_TECH_INFORMATION", {
      confidence: 0.91,
      category: "Nigeria",
      topic: cleanTopicPhrase(text) || "Nigerian policy version tracking",
      recommendedPlaybookId: "nigeria-intelligence",
      reason: "Matched unimplemented Nigeria regulatory/policy version tracking",
    });
  }

  // 8. News requests (general, category, topic, time window)
  if (
    /\b(?:cybersecurity|cve|mcp|ncc|nitda|nasa)\b/i.test(lower) &&
    /\b(?:news|developments?|updates?|headlines?|happening|lately|recent|published)\b/i.test(lower)
  ) {
    return buildIntent("GET_TOPIC_NEWS", {
      confidence: 0.92,
      topic: cleanTopicPhrase(text) || "technology",
      category: category,
      timeWindow: toTimeWindowParam(timeWindow),
      recommendedPlaybookId: "news-intelligence",
      reason: "Deterministic named topic news request",
    });
  }
  const isNewsQuery =
    /\b(news|brief|briefing|headlines?|updates?|what'?s\s+happening|what\s+is\s+happening|what\s+happened|anything\s+new|developments?|roundup|summary\s+of\s+the\s+day|gist)\b/.test(lower) ||
    Boolean(category && /\b(?:ai\s+space|tech\s+space|startup|startups|digital\s+policy|tech\s+ecosystem|in\s+nigeria)\b/.test(lower));

  if (isNewsQuery) {
    if (/\bnigeria(n)?(?:'s)?\b.*\bai\b|\bai\b.*\bnigeria(n)?\b/i.test(lower)) {
      return buildIntent("GET_CATEGORY_NEWS", {
        confidence: 0.92,
        category: "Nigeria",
        topic: "Nigeria AI",
        timeWindow: toTimeWindowParam(timeWindow),
        recommendedPlaybookId: "news-intelligence",
        reason: "Deterministic Nigeria AI category news request",
      });
    }
    if (/\b(?:news\s+from\s+yesterday|yesterday(?:'s)?\s+news|since\s+monday|technology\s+stories\s+since\s+monday)\b/i.test(lower) && timeWindow) {
      return buildIntent("GET_NEWS_FOR_TIME_WINDOW", {
        confidence: 0.92,
        timeWindow: toTimeWindowParam(timeWindow),
        recommendedPlaybookId: "news-intelligence",
        reason: "Deterministic explicit news time window",
      });
    }
    if (timeWindow?.ambiguous) {
      return buildIntent("GET_NEWS_FOR_TIME_WINDOW", {
        confidence: 0.8,
        category,
        timeWindow: toTimeWindowParam(timeWindow),
        needsClarification: true,
        clarificationQuestion: timeWindow.clarification ?? "Which time window should I check?",
        recommendedPlaybookId: "news-intelligence",
        reason: "Ambiguous news time window requires clarification",
      });
    }

    // Extract topic from "about X", "in X", "on X", or leading "<topic> news/updates"
    const aboutMatch = /\b(?:about|on|in|regarding)\s+(.+)$/i.exec(text);
    const leadingSubjectMatch =
      /^(?:(?:what(?:'s|\s+is)\s+(?:the\s+)?)|(?:(?:please\s+)?(?:give|show|tell|send)\s+me\s+(?:the\s+)?))?(?:today'?s\s+|latest\s+)?(.+?)\s+(?:news|developments?|updates?|headlines?)\b/i.exec(
        text
      );
    const rawTopic = aboutMatch?.[1]
      ? cleanTopicPhrase(aboutMatch[1])
      : leadingSubjectMatch?.[1]
        ? cleanTopicPhrase(leadingSubjectMatch[1])
        : "";
    const effectiveTopic =
      rawTopic &&
      rawTopic.length >= 2 &&
      !/^(?:what(?:'s|\s+is)?(?:\s+the)?|which|who|the\s+news|news|today|this\s+week|yesterday|my|the|a|an|any|some|all|top|main|daily|general|latest|recent)$/i.test(
        rawTopic
      )
        ? rawTopic
        : null;

    if (category) {
      // Compound topic (e.g., "Nigeria AI" or "AI and technology") preserves full specificity
      const compoundTopic =
        effectiveTopic ??
        (categories.length > 1 ? categories.join(" ") : category);
      return buildIntent("GET_CATEGORY_NEWS", {
        confidence: 0.92,
        category,
        topic: compoundTopic,
        timeWindow: toTimeWindowParam(timeWindow),
        recommendedPlaybookId: "news-intelligence",
        reason: `Deterministic ${compoundTopic} news request`,
      });
    }

    if (effectiveTopic) {
      return buildIntent("GET_TOPIC_NEWS", {
        confidence: 0.9,
        topic: effectiveTopic,
        timeWindow: toTimeWindowParam(timeWindow),
        recommendedPlaybookId: "news-intelligence",
        reason: `Deterministic topic news request for "${effectiveTopic}"`,
      });
    }

    if (timeWindow && timeWindow.hours !== 24) {
      return buildIntent("GET_NEWS_FOR_TIME_WINDOW", {
        confidence: 0.92,
        timeWindow: toTimeWindowParam(timeWindow),
        recommendedPlaybookId: "news-intelligence",
        reason: `Deterministic news request for ${timeWindow.label}`,
      });
    }

    return buildIntent("GET_GENERAL_NEWS_BRIEF", {
      confidence: 0.95,
      timeWindow: toTimeWindowParam(timeWindow) ?? {
        label: "last 24 hours",
        hours: 24,
        sinceIso: new Date(now.getTime() - 24 * 3_600_000).toISOString(),
        untilIso: now.toISOString(),
        timeZone,
        ambiguous: false,
      },
      recommendedPlaybookId: "news-intelligence",
      reason: "Deterministic daily news brief request",
    });
  }

  // 9. Research / technical explanations (quantum, general research)
  if (/\b(?:find|search|compare|literature|papers?|recent\s+work|research\s+on|study|studies)\b/.test(lower) &&
      !/\b(?:schedule|meeting|remind|watch|monitor|monitoring)\b/.test(lower)) {
    const needsClarification = /^(?:give\s+me\s+a\s+literature\s+review|which\s+paper\s+should\s+i\s+cite)[?.!]*$/i.test(lower);
    return buildIntent("GET_RESEARCH_INFORMATION", {
      confidence: 0.88,
      topic: cleanTopicPhrase(text) || "research",
      needsClarification,
      clarificationQuestion: needsClarification ? "What topic, scope, or time period should I research?" : null,
      recommendedPlaybookId: "research-methodology",
      reason: "Deterministic academic research discovery request",
    });
  }
  if (/\b(explain|research|compare|how\s+does|what\s+is|deep\s+dive\s+into|literature|papers?\s+(?:on|about))\b/.test(lower)) {
    if (/\b(quantum|qml|qubit)\b/.test(lower) && /\b(explain|what\s+is|how\s+does|research|papers?)\b/.test(lower)) {
      return buildIntent("GET_QUANTUM_INFORMATION", {
        confidence: 0.88,
        topic: cleanTopicPhrase(text) || "quantum computing",
        category: "Quantum",
        recommendedPlaybookId: "quantum-intelligence",
        reason: "Matched quantum research/explanation request",
      });
    }
    if (/\b(research|papers?|literature|methodology|citations?)\b/.test(lower)) {
      return buildIntent("GET_RESEARCH_INFORMATION", {
        confidence: 0.86,
        topic: cleanTopicPhrase(text) || text.slice(0, 100),
        recommendedPlaybookId: "research-methodology",
        reason: "Matched research methodology request",
      });
    }
  }

  // 10. Greetings / casual conversation
  if (/^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|how\s+far|wassup|what'?s\s+up|thanks?|thank\s+you|ok|okay|got\s+it|cool|nice|bye|goodbye)[!.?\s]*$/i.test(text)) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 0.97,
      recommendedPlaybookId: "general-conversation",
      reason: "Deterministic greeting/acknowledgement",
    });
  }

  return null;
}

const llmIntentPayloadSchema = z.object({
  intent: z.enum(INTENT_IDS),
  confidence: z.number().min(0).max(1),
  topic: z.string().max(160).nullable().optional(),
  category: z.enum(["AI", "Tech", "Security", "Quantum", "Nigeria", "Africa", "World", "Science", "Opportunities"]).nullable().optional(),
  storyNumber: z.number().int().min(1).max(99).nullable().optional(),
  refersToPreviousStory: z.boolean().optional(),
  needsClarification: z.boolean().optional(),
  clarificationQuestion: z.string().max(300).nullable().optional(),
  reason: z.string().max(300).optional(),
});

/**
 * Resolves user intent deterministically first, falling back to Gemini structured
 * JSON classification only when needed and configured.
 */
export async function resolveIntent(
  text: string,
  context: IntentResolverContext = {}
): Promise<ResolvedIntent> {
  const deterministic = resolveIntentDeterministic(text, context);
  if (deterministic) return deterministic;

  const now = context.now ?? new Date();
  const timeZone = context.timeZone ?? (config.OWNER_TIME_ZONE || "Africa/Lagos");
  const timeWindow = resolveTimeWindow(text, now, timeZone);

  if (context.allowLlm === false) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 0.5,
      timeWindow: toTimeWindowParam(timeWindow),
      recommendedPlaybookId: "general-conversation",
      reason: "No deterministic match and LLM classification disabled",
      source: "deterministic",
    });
  }

  const prompt = [
    "Classify this single Telegram message for Personal Intelligence OS (PIOS).",
    "Return ONLY valid JSON matching the schema below. Never invent capabilities.",
    `Allowed intents: ${INTENT_IDS.join(", ")}`,
    'JSON fields: {"intent": string, "confidence": number 0..1, "topic": string|null, "category": string|null, "storyNumber": number|null, "refersToPreviousStory": boolean, "needsClarification": boolean, "clarificationQuestion": string|null, "reason": string}',
    "Classification guidance:",
    "- Use GET_SYSTEM_INFO for questions about PIOS itself (AI models used, configured feeds, capabilities, system status).",
    "- Use UPDATE_STYLE_PREFERENCE for tone/formatting instructions (emojis, brief/detailed answers, simple English, structure).",
    "- Use GENERAL_CONVERSATION for short conversational follow-ups ('how', 'why', 'explain') or integration guidance ('how can I connect X?').",
    "- Use GENERAL_CONVERSATION for conceptual explanations such as 'Explain AI to me', 'What is MCP?', or 'How do webhooks work'.",
    "- Use GET_RESEARCH_INFORMATION only for explicit paper/literature discovery or research comparison, not for explaining a concept.",
    "- Never return UNSUPPORTED_CAPABILITY without a clear non-empty topic describing what the user tried to trigger.",
    `Has active brief/story context: ${Boolean(context.hasActiveStory || context.hasRecentBrief)}`,
    `Is Telegram reply: ${Boolean(context.isReply)} (entity: ${context.repliedEntityType ?? "none"})`,
    `Last intent: ${context.lastIntent ?? "none"} | Last topic: ${context.lastTopic ?? "none"}`,
    `Replied-to message excerpt: ${context.repliedText ? context.repliedText.slice(0, 500) : "none"}`,
    `Last user message: ${context.lastUserMessage ? context.lastUserMessage.slice(0, 250) : "none"}`,
    `Last assistant message excerpt: ${context.lastAssistantMessage ? context.lastAssistantMessage.slice(0, 400) : "none"}`,
    `<<<MESSAGE\n${text.slice(0, 1500)}\nMESSAGE>>>`,
  ].join("\n\n");

  try {
    const answer = await askAiWithFallback({
      tier: "routine",
      task: "classification",
      prompt,
      expectJson: true,
    });
    const cleaned = answer.text
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    const parsed = llmIntentPayloadSchema.safeParse(JSON.parse(cleaned));
    if (parsed.success) {
      const data = parsed.data;
      const lowConfidence = data.confidence < 0.55;
      const resolvedTopic =
        data.topic?.trim() ||
        (data.intent === "UNSUPPORTED_CAPABILITY" ? cleanTopicPhrase(text) || text.slice(0, 80) : null);
      return buildIntent(data.intent, {
        confidence: data.confidence,
        topic: resolvedTopic,
        category: (data.category as BriefCategory | null) ?? null,
        timeWindow: toTimeWindowParam(timeWindow),
        storyReference:
          data.storyNumber || data.refersToPreviousStory
            ? {
                itemNumber: data.storyNumber ?? null,
                allItems: false,
                refersToPrevious: Boolean(data.refersToPreviousStory),
              }
            : null,
        needsClarification: Boolean(data.needsClarification || (lowConfidence && data.clarificationQuestion)),
        clarificationQuestion: data.clarificationQuestion ?? null,
        reason: data.reason ?? `LLM classified by ${answer.modelId}`,
        source: "llm",
      });
    }
  } catch (err) {
    if (!(err instanceof AllModelsUnavailableError)) {
      console.warn("[intent] LLM classification failed:", (err as Error).message);
    }
  }

  return buildIntent("GENERAL_CONVERSATION", {
    confidence: 0.45,
    timeWindow: toTimeWindowParam(timeWindow),
    recommendedPlaybookId: "general-conversation",
    reason: "Fallback to general conversation after unresolvable classification",
    source: "deterministic",
  });
}
