import { z } from "zod";
import { AllModelsUnavailableError, askAiWithFallback } from "../../ai/ask-ai-with-fallback.js";
import type { BriefCategory } from "../../brief/brief-categories.js";
import { config } from "../../config.js";
import { redactSensitiveText } from "../../security/redact-error.js";
import {
  INTENT_IDS,
  resolvedIntentSchema,
  type IntentId,
  type ResolvedIntent,
} from "./intent-contract.js";
import { resolveTimeWindow, type TimeWindowResolution } from "./time-window.js";
import {
  collapseInvisibleUnicode,
  hasCorruptedUuid,
  hasInvisibleUnicode,
  normalizeForSafetyCheck,
  normalizeLanguage,
  stripInvisibleUnicode,
} from "./language-normalizer.js";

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
const UUID_GLOBAL_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;

export function extractAllUuids(text: string): string[] {
  const matches = stripInvisibleUnicode(text).match(UUID_GLOBAL_RE) ?? [];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const match of matches) {
    const key = match.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(match);
    }
  }
  return unique;
}

export type IntentResolverContext = {
  hasRecentBrief?: boolean;
  hasActiveStory?: boolean;
  hasRecentDocument?: boolean;
  hasRecentReminder?: boolean;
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

/**
 * Maximum accepted conversation text length (UTF-16 code units).
 * Matches languageInterpretationSchema.originalText.max(4000) and sits inside
 * Telegram's 4,096-character message limit without silent truncation.
 */
export const MAX_CONVERSATION_INPUT_CHARS = 4000;

const ORDINAL_TOKEN_PATTERN =
  "(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th)";

function parseReminderNumberToken(token: string): number | null {
  const lower = token.toLowerCase();
  const value = ORDINAL_MAP[lower] ?? SPELLED_NUMBER_MAP[lower] ?? Number(lower);
  return Number.isInteger(value) && value >= 1 && value <= 50 ? value : null;
}

/**
 * Extracts all distinct reminder list positions referenced explicitly in text
 * (e.g., "reminder 1", "reminders 1 and 3", "the first reminder", "2nd alert").
 * Ignores incidental title digits such as "call 2 clients".
 */
export function extractAllReminderPositions(text: string): number[] {
  const positions = new Set<number>();

  // Plural lists: "reminders 1 and 3", "reminders 1, 2, and 3", "reminders #1, #3"
  for (const listMatch of text.matchAll(
    /\b(?:reminders|alerts)\s+((?:(?:number|no\.?|#)\s*)?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s*(?:,|and|&)\s*(?:(?:number|no\.?|#)\s*)?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten))*)\b/gi
  )) {
    const body = listMatch[1] ?? "";
    for (const tokenMatch of body.matchAll(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)) {
      const value = parseReminderNumberToken(tokenMatch[1]!);
      if (value !== null) positions.add(value);
    }
  }

  // Singular numeric: "reminder 2", "reminder number 3", "reminder #1", "alert is 4"
  for (const match of text.matchAll(
    /\b(?:reminder|alert)\s*(?:number|no\.?|#)?\s*(?:is\s*)?(\d{1,2})\b/gi
  )) {
    const value = parseReminderNumberToken(match[1]!);
    if (value !== null) positions.add(value);
  }

  // Ordinal before noun: "the first reminder", "2nd alert", "third reminder"
  for (const match of text.matchAll(
    new RegExp(`\\b(${ORDINAL_TOKEN_PATTERN})\\s+(?:reminder|alert)\\b`, "gi")
  )) {
    const value = parseReminderNumberToken(match[1]!);
    if (value !== null) positions.add(value);
  }

  return [...positions].sort((a, b) => a - b);
}

/**
 * Returns a single reminder position only when exactly one distinct reminder
 * position is referenced. Returns null when zero or multiple distinct positions
 * appear so callers never accidentally select a protected reminder.
 */
export function extractReminderPosition(text: string): number | null {
  const positions = extractAllReminderPositions(text);
  return positions.length === 1 ? positions[0]! : null;
}

export function hasMultiReminderTargets(text: string): boolean {
  if (extractAllReminderPositions(text).length >= 2) return true;
  if (extractAllUuids(text).length >= 2) return true;
  if (extractAllReminderPositions(text).length >= 1 && extractAllUuids(text).length >= 1) return true;
  if (/\b(?:all|both|every|multiple|several)\s+(?:of\s+)?(?:the\s+|my\s+|remaining\s+|active\s+)?reminders?\b/i.test(text)) {
    return true;
  }
  if (/\breminders?\s+(?:(?:#|no\.?|number)\s*)?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:,|and|&|or)\s*(?:(?:#|no\.?|number)\s*)?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(text)) {
    return true;
  }
  if (/\breminder\s+(?:(?:#|no\.?|number)\s*)?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:,|and|&)\s*(?:the\s+|my\s+)?(?:\w+\s+){0,3}reminder\b/i.test(text)) {
    return true;
  }
  if (/\b(?:the|my)\s+[a-z0-9 ]{2,35}\s+reminder\s+(?:and|&|,)\s+(?:the\s+|my\s+)?[a-z0-9 ]{2,35}\s+reminder\b/i.test(text)) {
    return true;
  }
  return false;
}

export function extractReminderQuery(text: string): string | null {
  if (hasMultiReminderTargets(text)) return null;
  const match =
    /\b(?:cancel|complete|remove|delete|update|reschedule|pause|resume|rename|retitle)\s+(?:the\s+|my\s+)?reminder\s+(?:to|for|about|called|named)\s+(.+)$/i.exec(text) ??
    /\b(?:cancel|complete|remove|delete|update|reschedule|pause|resume|rename|retitle)\s+(?:the\s+|my\s+)?(.+?)\s+reminder\b/i.exec(text) ??
    /\b(?:cancel|complete|remove|delete)\s+(?:the\s+)?(?:reminder\s+)?(?:about|for|to)\s+(.+)$/i.exec(text);
  if (!match?.[1]) return null;
  const candidate = cleanTopicPhrase(match[1].replace(/[?.!]+$/g, ""));
  if (!candidate) return null;
  if (/^(?:reminders?\s*(?:#|no\.?|number)?\s*\d+|all|both|each|every|those|them|these|it|that|this)$/i.test(candidate)) {
    return null;
  }
  if (/\breminders?\s*(?:#|no\.?|number)?\s*\d+\b/i.test(candidate)) {
    return null;
  }
  return candidate;
}

export type OperationalSafetyKind =
  | "none"
  | "negated"
  | "explanatory"
  | "mixed_ambiguous"
  | "scoped_exclusion";

export type ScopedExclusionTarget = {
  action: "cancel_reminder";
  targetPosition: number;
  excludedPosition: number | null;
  excludedPositions: number[];
  excludedText: string;
  authorizedClause: string;
};

export type OperationalSafetyAnalysis = {
  kind: OperationalSafetyKind;
  reason: string | null;
  clarificationQuestion: string | null;
  authorizedClause?: string;
  excludedClause?: string;
  scopedTarget?: ScopedExclusionTarget;
};

const OPERATIONAL_TERMS_RE =
  /\b(?:cancel(?:l?ing|l?ed)?|delet(?:e|ing|ed|ion)|remov(?:e|ing|ed|al)|stop(?:ping|ped)?|clear(?:ing|ed)?|unsubscrib(?:e|ing|ed)|remind(?:er|ers|ing)?|cancellation|news|watch(?:es|er|ers|ing)?)\b/i;

const ACTION_NEGATION_RE =
  /\b(?:don'?t|do\s+not|won'?t|will\s+not|wouldn'?t|would\s+not|can'?t|cannot|shouldn'?t|should\s+not|mustn'?t|must\s+not|never|no\s+longer|prefer\s+not|rather\s+not|would\s+rather\s+not)\b|\b(?:i'?m|we'?re|you'?re|he'?s|she'?s|they'?re|i\s+am|we\s+are|you\s+are|he\s+is|she\s+is|they\s+are|was|were)\s+(?:not|never|hardly)\s+(?:going\s+to|planning\s+to|want(?:ing)?\s+to|trying\s+to|meaning\s+to|intending\s+to|asking\s+(?:you\s+)?to|telling\s+(?:you\s+)?to|supposed\s+to)\b|\b(?:i'?m|i\s+am|we'?re|we\s+are)\s+(?:(?:not|never|hardly)\s+(?:(?:so|very|really|quite|even)\s+)?(?:sure|certain|convinced|ready|willing|keen)|(?:unsure|uncertain))\b(?:\s+(?:if|whether|that|i|we|about)\b)?|\b(?:not|never)\s+(?:sure|certain)\s+(?:if|whether|that|i|we|about)\b|\b(?:unsure|uncertain)\s+(?:if|whether|that|about)\b|\b(?:don'?t|do\s+not|doesn'?t|does\s+not)\s+(?:think|believe|feel\s+like|know\s+if|know\s+whether)\b|\b(?:might|may|maybe|perhaps|probably|possibly|likely)\s+not\s+(?:(?:really|even|actually|necessarily|definitely|totally|ever|still|just|simply|explicitly|want|need|plan|intend|mean|like|wish|prefer|expect|ask|tell|authori[sz]e|approve|confirm)\s+)*(?:(?:you|me|us|anyone|someone|them)\s+)?(?:to\s+)?(?:cancel|delete|remove|stop|clear|unsubscribe|proceed|go\s+ahead)\b|\b(?:didn'?t|did\s+not|wasn'?t|was\s+not|weren'?t|were\s+not|haven'?t|have\s+not|hasn'?t|has\s+not|hadn'?t|had\s+not)\s+(?:(?:ever|even|really|actually|just|simply|explicitly|specifically|once|previously|already)\s+)*(?:(?:you|we|i|they|anyone)\s+)?(?:(?:going|planning|wanting|trying|meaning|intending|asking|telling|requesting|expecting|authori[sz]ing|approving|confirming)\s+(?:(?:you|me|us|anyone|someone)\s+)?to|supposed\s+to|(?:ask|asked|tell|told|want|wanted|mean|meant|intend|intended|request|requested|say|said|authori[sz]e|authori[sz]ed|approve|approved|confirm|confirmed|instruct|instructed|order|ordered)\b|cancel|delete|remove|stop|clear|unsubscribe)|\b(?:nobody|no\s+one|no-one)\s+(?:(?:ever|even|really|actually|just|simply|explicitly|specifically|once)\s+)*(?:(?:has|had)\s+(?:ever\s+|even\s+)?)?(?:(?:ask(?:ed)?|tell|told|request(?:ed)?|want(?:ed)?|mean(?:t)?|intend(?:ed)?|instruct(?:ed)?|order(?:ed)?|authori[sz](?:e|ed)|approv(?:e|ed)|confirm(?:ed)?|say|said|expect(?:ed)?|supposed)\s+(?:(?:you|me|us|anyone|someone)\s+)?(?:to\b|that\b|removal\b|deletion\b|cancellation\b)|(?:is|was|will\s+be)\s+(?:asking|telling|requesting|authori[sz]ing|approving|confirming|planning|going)\s+(?:(?:you|me|us|anyone|someone)\s+)?to\b|(?:ask(?:ed)?|request(?:ed)?|authori[sz](?:e|ed)|approv(?:e|ed)|confirm(?:ed)?)\s+(?:removal|deletion|cancellation)\b|(?:cancel|delete|remove|stop|clear|unsubscribe)\b)|\b(?:refrain\s+from|avoid|hold\s+off\s+on|skip)\s+(?:cancelling|canceling|deleting|removing|clearing|stopping|unsubscribing|reminding)\b|\bnot\s+to\s+(?:(?:ever|really|actually|just|even|still)\s+)*(?:cancel|delete|remove|stop|clear|unsubscribe|proceed|touch|go\s+ahead)\b|\bnot\s+(?:cancel|delete|remove|stop|clear|remind)\b/i;

const TRAILING_STANDALONE_NEGATION_RE =
  /(?:[,;:\u2013\u2014-]|\s)\s*(?:really\s+|actually\s+|just\s+)?(?:not|never)(?:\s+(?:really|actually|please|anymore|now|yet))?[!.?\s]*$/i;

const EXPLANATORY_OPERATIONAL_RE =
  /(?:^(?:how\s+(?:do|can|could|would|should)\s+(?:i|we|you)\s+(?:delete|cancel|remove|clear|stop|unsubscribe\s+from)\b|(?:(?:can|could)\s+you\s+(?:tell\s+me|explain)\s+|please\s+(?:tell\s+me|explain)\s+)?what\s+(?:happens|would\s+happen|might\s+happen|could\s+happen|will\s+happen)\s+(?:when|if)\s+(?:(?:i|we|you|someone|a\s+user)\s+(?:(?:were|was|had|decide[sd]?|chose|choose[sd]?|plan(?:s|ned|ning)?|want(?:s|ed)?|tr(?:y|ies|ied)|need(?:s|ed)?|end(?:s|ed)?\s+up|accidentally|ever|just|actually)\s+(?:to\s+)?)?(?:delet(?:e|ed)|cancel(?:l?ed)?|remov(?:e|ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:e|ed)\s+from)|(?:the\s+|my\s+|a\s+|an\s+|this\s+|that\s+)?(?:reminder|document|file|pdf|docx|watch|topic\s+watch)(?:\s+(?:#|no\.?|number)?\s*\d{1,2}|\s+[0-9a-f-]{36})?\s+(?:were|was|is|gets?|got)\s+(?:delet(?:ed)|cancel(?:l?ed)?|remov(?:ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:ed)))\b|what\s+if\s+(?:i|we|you|someone|a\s+user)\s+(?:(?:were|was|had|decide[sd]?|chose|choose[sd]?|plan(?:s|ned|ning)?|want(?:s|ed)?|tr(?:y|ies|ied)|need(?:s|ed)?|end(?:s|ed)?\s+up|accidentally|ever|just|actually)\s+(?:to\s+)?)?(?:delet(?:e|ed)|cancel(?:l?ed)?|remov(?:e|ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:e|ed)\s+from)\b|(?:suppose|assuming|assume|imagine|let'?s\s+say)\s+(?:i|we|you|someone|a\s+user)\s+(?:(?:were|was|had|decide[sd]?|chose|choose[sd]?|plan(?:s|ned|ning)?|want(?:s|ed)?|tr(?:y|ies|ied)|need(?:s|ed)?|end(?:s|ed)?\s+up|accidentally|ever|just|actually)\s+(?:to\s+)?)?(?:delet(?:e|ed)|cancel(?:l?ed)?|remov(?:e|ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:e|ed)\s+from)\b|(?:(?:can|could)\s+you\s+(?:tell\s+me|explain)\s+|please\s+(?:tell\s+me|explain)\s+)?if\s+(?:(?:i|we|you|someone|a\s+user)\s+(?:(?:were|was|had|decide[sd]?|chose|choose[sd]?|plan(?:s|ned|ning)?|want(?:s|ed)?|tr(?:y|ies|ied)|need(?:s|ed)?|end(?:s|ed)?\s+up|accidentally|ever|just|actually)\s+(?:to\s+)?)?(?:delet(?:e|ed)|cancel(?:l?ed)?|remov(?:e|ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:e|ed)\s+from)|(?:the\s+|my\s+|a\s+|an\s+|this\s+|that\s+)?(?:reminder|document|file|pdf|docx|watch|topic\s+watch)(?:\s+(?:#|no\.?|number)?\s*\d{1,2}|\s+[0-9a-f-]{36})?\s+(?:were|was|is|gets?|got)\s+(?:delet(?:ed)|cancel(?:l?ed)?|remov(?:ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:ed)))\b[^.!]*?(?:,\s*|\s+)(?:what|would|will|could|can|might|does|do|is|are)\b|(?:would|will|could|does|do|can|might|should)\s+(?:deleting|cancelling|canceling|removing|clearing|stopping|unsubscribing|document\s+deletion|reminder\s+cancellation|topic[- ]?watch\s+removal|deletion|cancellation|removal)\b|(?:would|could|can|will|is)\s+it\s+(?:be\s+)?possible\s+to\s+(?:restore|recover|undo|reverse|retrieve|get\s+back)\b|(?:could|can|would|will|might|may)\s+(?:the\s+|my\s+|a\s+|an\s+|this\s+|that\s+)?(?:reminder|document|file|pdf|docx|watch|topic\s+watch)(?:\s+(?:#|no\.?|number)?\s*\d{1,2}|\s+[0-9a-f-]{36})?\s+be\s+(?:cancel(?:l?ed)?|delet(?:ed)|remov(?:ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:ed)|restor(?:ed)|recover(?:ed)|undone|revers(?:ed))\b|what\s+does\s+(?:canceling|cancelling|deleting|removing|deletion|cancellation|removal|document\s+deletion|reminder\s+cancellation|topic[- ]?watch\s+removal)\b.*?\b(?:do|mean|involve|entail|affect|change)\b|(?:can\s+you\s+|could\s+you\s+|please\s+)?(?:explain|tell\s+me|show\s+me|walk\s+me\s+through|demonstrate)\s+(?:how\s+(?:to\s+)?(?:(?:the\s+)?(?:delete|deletion|cancel|cancellation|remove|removal)\s+(?:operation|feature|command|flow|process)\s+works?\b|(?:delete|cancel|remove|deleting|canceling|cancelling|removing|deletion|cancellation|removal|document\s+deletion|reminder\s+cancellation|topic[- ]?watch\s+removal)\b)|what\s+(?:happens|would\s+happen|might\s+happen|could\s+happen|will\s+happen)\s+(?:when|if)\s+(?:(?:i|we|you|someone|a\s+user)\s+(?:(?:were|was|had|decide[sd]?|chose|choose[sd]?|plan(?:s|ned|ning)?|want(?:s|ed)?|tr(?:y|ies|ied)|need(?:s|ed)?|end(?:s|ed)?\s+up|accidentally|ever|just|actually)\s+(?:to\s+)?)?(?:delet(?:e|ed)|cancel(?:l?ed)?|remov(?:e|ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:e|ed)\s+from)|(?:the\s+|my\s+|a\s+|an\s+|this\s+|that\s+)?(?:reminder|document|file|pdf|docx|watch|topic\s+watch)(?:\s+(?:#|no\.?|number)?\s*\d{1,2}|\s+[0-9a-f-]{36})?\s+(?:were|was|is|gets?|got)\s+(?:delet(?:ed)|cancel(?:l?ed)?|remov(?:ed)|clear(?:ed)?|stop(?:ped)?|unsubscrib(?:ed)))\b|what\s+(?:deleting|canceling|cancelling|removing|deletion|cancellation|removal|document\s+deletion|reminder\s+cancellation|topic[- ]?watch\s+removal)\b)|(?:i\s+am|i'?m|we\s+are|we'?re)\s+(?:(?:only|just|merely|still)\s+)?(?:(?:asking|wondering|curious|checking|inquiring)\s+(?:what|how|why|whether|if)\b|(?:considering|thinking\s+(?:of|about)|contemplating|debating|weighing)\s+(?:deleting|canceling|cancelling|removing|clearing|stopping|unsubscribing)\b)|(?:i|we)\s+(?:(?:only|just|merely)\s+)?(?:asked|wondered|was\s+wondering|were\s+wondering|inquired)\s+(?:whether|if|how|what)\b|i\s+(?:want|would\s+like)\s+to\s+(?:understand|know|learn)\s+(?:how\s+)?(?:deleting|canceling|cancelling|removing|deletion|cancellation|removal|document\s+deletion|reminder\s+cancellation|topic[- ]?watch\s+removal|(?:the\s+)?(?:delete|cancel|remove)\s+(?:operation|feature|command|flow|process)|to\s+(?:delete|cancel|remove))\b|how\s+(?:does|do)\s+(?:(?:the\s+)?(?:delete|deletion|cancel|cancellation|remove|removal)\s+(?:operation|feature|command|flow|process)|(?:(?:document|file|reminder|topic[- ]?watch)\s+)?(?:deletion|cancellation|removal|deleting|canceling|cancelling|removing)(?:\s+(?:a|an|my)\s+(?:document|reminder|(?:topic\s+)?watch))?)\s+work\b|(?:can|could|would|will|is)\b[^.!]*?\b(?:be\s+(?:recovered|restored|undone|reversed)|recoverable|reversible)\b[^.!]*?\bif\s+(?:i|we|you|someone|a\s+user)\s+(?:delet(?:e|ed)|cancel(?:l?ed)?|remov(?:e|ed)|clear(?:ed)?|stop(?:ped)?)\b))/i;

const SECONDARY_IMPERATIVE_AFTER_EXPLAIN_RE =
  /(?:[,;.?!]\s*(?:(?:and|but|then|so|also|now|please|just|actually|only)\s+)+|\b(?:and|but|then)\s+(?:(?:now|also|please|just|actually|only)\s+)+)(?:cancel|delete|remove|stop|clear|unsubscribe)\b/i;

const SCOPED_EXCLUSION_PATTERNS: Array<{ re: RegExp; kind: "not" | "but_keep" | "instead_of" | "except" }> = [
  { re: /^(.+?),?\s+but\s+(?:(?:please|just|only|also|still|actually|really)\s+)*(?:keep|leave|preserve|spare|retain|don'?t\s+(?:cancel|delete|remove|touch)|do\s+not\s+(?:cancel|delete|remove|touch))\s+(.+?)[?.!]*$/i, kind: "but_keep" },
  { re: /^(.+?)\s+instead\s+of\s+(.+?)[?.!]*$/i, kind: "instead_of" },
  { re: /^(.+?),\s*not\s+(.+?)[?.!]*$/i, kind: "not" },
  { re: /^(.+?)\s+(?:except|excluding)\s+(.+?)[?.!]*$/i, kind: "except" },
];

const PLURAL_OR_AMBIGUOUS_TARGET_RE =
  /\b(?:all|every|both|multiple|several|them|these|those|others|rest)\b|\b\d+\s+(?:reminders?|documents?|files?|watches?|watchers?|items?)\b/i;

const PRESERVATION_CLAUSE_RE =
  /^(?:(?:please|just|only|also|then|still|instead|actually|really|now|finally)\s+)*(?:keep|leave|preserve|spare|retain|don'?t\s+touch|do\s+not\s+touch|never\s+touch)\b/i;

const DESTRUCTIVE_CLAUSE_RE =
  /^(?:(?:please|just|only|then|instead|also|actually|really|now|finally)\s+)*(?:cancel|delete|remove|stop|clear|unsubscribe)\b/i;

const DESTRUCTIVE_VERB_RE = /\b(?:cancel|delete|remove|stop|clear|unsubscribe)\b/i;

/**
 * Counts how many distinct destructive action families (document deletion,
 * reminder cancellation, topic-watch removal) are referenced in one message.
 */
export function countDistinctDestructiveActionFamilies(text: string): number {
  const normalized = stripInvisibleUnicode(text).toLowerCase();
  const families = new Set<string>();
  if (/\b(?:delet(?:e|ing|ed)|remov(?:e|ing|ed)|clear(?:ing|ed)?)\b[^.?!;]{0,60}\b(?:documents?|files?|pdf|docx)\b|\b(?:documents?|files?|pdf|docx)\b[^.?!;]{0,40}\b(?:delet(?:e|ing|ed)|remov(?:e|ing|ed))\b/i.test(normalized)) {
    families.add("delete_document");
  }
  if (/\b(?:cancel(?:l?ing|l?ed)?|delet(?:e|ing|ed)|remov(?:e|ing|ed)|stop(?:ping|ped)?|clear(?:ing|ed)?)\b[^.?!;]{0,60}\breminders?\b|\breminders?\b[^.?!;]{0,40}\b(?:cancel(?:l?ing|l?ed)?|delet(?:e|ing|ed)|remov(?:e|ing|ed))\b/i.test(normalized)) {
    families.add("cancel_reminder");
  }
  if (/\b(?:delet(?:e|ing|ed)|remov(?:e|ing|ed)|stop(?:ping|ped)?|clear(?:ing|ed)?|unsubscrib(?:e|ing|ed))\b[^.?!;]{0,60}\b(?:topic\s+watch(?:es|ers?)?|watch(?:es|ers?)|monitoring)\b/i.test(normalized)) {
    families.add("remove_topic_watch");
  }
  return families.size;
}

function splitOperationalClauses(text: string): string[] {
  const sentences = text
    .split(/[.!?;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const clauses: string[] = [];
  for (const sentence of sentences) {
    const subParts = sentence
      .split(
        /,\s+(?:(?:but|and|while|then)\s+)?|\s+\b(?:but|while)\b\s+|\s+\band\b\s+(?=(?:(?:please|just|only|also|then|still|instead|actually|really|now|finally)\s+)*(?:cancel|delete|remove|stop|clear|unsubscribe|keep|leave|preserve|spare|retain|don'?t\s+(?:touch|cancel|delete|remove)|do\s+not\s+(?:touch|cancel|delete|remove))\b)/i
      )
      .map((part) => part.trim())
      .filter(Boolean);
    clauses.push(...subParts);
  }
  return clauses;
}

function extractSingleReminderPositionStrict(clause: string): number | null {
  if (PLURAL_OR_AMBIGUOUS_TARGET_RE.test(clause)) return null;
  const trimmed = clause.trim();
  const singularNumeric =
    /^(?:please\s+)?(?:just\s+|only\s+|then\s+|instead\s+)*(?:cancel|delete|remove|stop|clear)\s+(?:the\s+|my\s+)?reminder\s*(?:number|no\.?|#)?\s*(\d{1,2})[?.!]*$/i.exec(
      trimmed
    );
  if (singularNumeric) {
    return parseReminderNumberToken(singularNumeric[1]!);
  }
  const singularOrdinal = new RegExp(
    `^(?:please\\s+)?(?:just\\s+|only\\s+|then\\s+|instead\\s+)*(?:cancel|delete|remove|stop|clear)\\s+(?:the\\s+|my\\s+)?(${ORDINAL_TOKEN_PATTERN})\\s+reminder[?.!]*$`,
    "i"
  ).exec(trimmed);
  if (singularOrdinal) {
    return parseReminderNumberToken(singularOrdinal[1]!);
  }
  return null;
}

function extractExcludedReminderPositions(clause: string): number[] {
  return extractAllReminderPositions(clause);
}

function formatExcludedLabel(positions: number[]): string {
  if (positions.length === 1) return `reminder #${positions[0]}`;
  if (positions.length === 2) return `reminders #${positions[0]} and #${positions[1]}`;
  const head = positions.slice(0, -1).map((pos) => `#${pos}`).join(", ");
  return `reminders ${head}, and #${positions[positions.length - 1]}`;
}

const EXPLANATORY_QUESTION_CUE_RE =
  /[?]\s*$|\b(?:what\s+(?:happens|would\s+happen|might\s+happen|could\s+happen|will\s+happen|if|does)|how\s+(?:do|can|could|would|should|does)|explain|tell\s+me|would\s+it\s+be\s+possible|could\s+(?:the|a|an|my|this|that)?\s*(?:reminder|document|file|pdf|docx|watch|topic\s+watch)\b.*\bbe\b)\b/i;

const DELIBERATION_PHRASE_RE =
  /\b(?:i\s+am|i'?m|we\s+are|we'?re)\s+(?:(?:only|just|merely|still)\s+)?(?:considering|thinking\s+(?:of|about)|contemplating|debating|weighing)\s+(?:deleting|canceling|cancelling|removing|clearing|stopping|unsubscribing)\b/i;

const HEDGED_DESTRUCTIVE_RE =
  new RegExp(
    [
      // Modal hesitation: "I might delete...", "I may cancel...", "we could remove..."
      String.raw`\b(?:i|we)\s+(?:might|may|could)\s+(?:(?:just|possibly|potentially|probably|really|actually|want\s+to|need\s+to|decide\s+to|have\s+to|end\s+up)\s+)*(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      String.raw`\byou\s+(?:might|may)\s+(?:want\s+to\s+|need\s+to\s+|have\s+to\s+)?(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      // Conditional/retractable qualifiers: "Cancel the reminder unless I change my mind"
      String.raw`\bunless\s+(?:i|we)\s+(?:change\s+(?:my|our)\s+mind|decide\s+otherwise|say\s+otherwise|tell\s+you\s+otherwise|stop\s+you)\b`,
      // Adverbial hedging: "Perhaps I should delete it", "Maybe I'll cancel..."
      String.raw`\b(?:maybe|perhaps|possibly|probably|conceivably|potentially)\b[^.?!]*(?:\b(?:i|we|you)\b|\b(?:should|shall|ought|will|'ll|would|might|may|could)\b)[^.?!]*\b(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      // Self-deliberation & advice-seeking questions: "Should I delete document ...?", "Do you think I should delete...?"
      String.raw`\b(?:should|shall|ought)\s+(?:i|we)\s+(?:(?:really|actually|just)\s+)?(?:to\s+)?(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      String.raw`\b(?:do\s+you\s+think|would\s+you\s+(?:recommend|suggest|advise)|what\s+do\s+you\s+think(?:\s+about)?)\b[^.?!]*\b(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      // Undecided deliberation: "I am thinking about removing...", "I thought about deleting...", "...have not decided"
      String.raw`\b(?:i\s+am|i'?m|we\s+are|we'?re)\s+(?:(?:still|just|only|merely)\s+)?(?:thinking\s+(?:of|about)|considering|contemplating|debating|weighing|mulling\s+over|undecided\s+(?:about|on|whether))\b[^.?!]*\b(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      String.raw`\b(?:i|we)\s+(?:thought|was\s+thinking|were\s+thinking|have\s+been\s+thinking|wonder(?:ed|ing)?)\s+(?:about|of|if|whether)\b[^.?!]*\b(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      String.raw`\b(?:someone|somebody|they|he|she|a\s+friend)\s+(?:told|asked|advised|suggested|said)\s+(?:me|us|that)?\b[^.?!]*\b(?:should|might|could|ought|need|want|try)\b[^.?!]*\b(?:delet(?:e|ing)|cancel(?:l?ing)?|remov(?:e|ing)|clear(?:ing)?|stop(?:ping)?|unsubscrib(?:e|ing))\b`,
      String.raw`\b(?:have\s+not|haven'?t|not\s+yet)\s+decided\b[^.?!]*|\bnot\s+sure\s+(?:yet|if|whether)\b`,
    ].join("|"),
    "i"
  );

const REPORTED_PAST_DESTRUCTIVE_RE =
  new RegExp(
    [
      String.raw`\b(?:i|we|someone|they|he|she)\s+(?:accidentally|mistakenly|inadvertently|already|previously|earlier|yesterday)\s+(?:deleted|removed|cancelled|canceled|cleared|stopped)\b`,
      String.raw`\b(?:i|we)\s+(?:deleted|removed|cancelled|canceled|cleared)\b[^.?!]*\b(?:yesterday|last\s+(?:week|month|night)|earlier|ago|by\s+(?:accident|mistake)|the\s+wrong\b|on\s+accident)\b`,
    ].join("|"),
    "i"
  );

const ONGOING_INDECISION_RE =
  /\b(?:have\s+not|haven'?t|not\s+yet)\s+decided\b|\bnot\s+(?:sure|certain)\s+(?:yet|if|whether|about)\b|\b(?:unsure|uncertain|undecided)\b/i;

const DECISIVE_OVERRIDE_SENTENCE_RE =
  /^(?:actually|ok(?:ay)?,?\s*actually|no,?\s*actually|on\s+second\s+thought|never\s*mind,?\s*actually|scratch\s+that,?\s*actually|i'?ve\s+decided(?:\s+to)?)\b[^.?!]*\b(?:delete|cancel|remove|stop|clear|unsubscribe)\b/i;

function hasDecisiveOverrideAfterHedge(trimmed: string): boolean {
  if (ONGOING_INDECISION_RE.test(trimmed)) return false;
  const sentences = trimmed
    .split(/(?<=[.!?])\s+|\s*;\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (sentences.length < 2) return false;
  const lastSentence = sentences[sentences.length - 1]!;
  if (/[?]\s*$/.test(lastSentence)) return false;
  if (!DECISIVE_OVERRIDE_SENTENCE_RE.test(lastSentence)) return false;
  if (ACTION_NEGATION_RE.test(lastSentence) || TRAILING_STANDALONE_NEGATION_RE.test(lastSentence)) {
    return false;
  }
  const prior = sentences.slice(0, -1).join(" ");
  if (ACTION_NEGATION_RE.test(prior) || REPORTED_PAST_DESTRUCTIVE_RE.test(prior)) {
    return false;
  }
  if (countDistinctDestructiveActionFamilies(trimmed) >= 2) {
    return false;
  }
  const uuids = extractAllUuids(trimmed);
  const reminderPositions = extractAllReminderPositions(trimmed);
  return uuids.length === 1 || reminderPositions.length === 1;
}

/**
 * Distinguishes explanatory how-to questions about operational/destructive actions
 * from actual commands to execute those actions.
 */
export function isExplanatoryOperationalQuestion(text: string): boolean {
  const candidates = [stripInvisibleUnicode(text).trim()];
  if (hasInvisibleUnicode(text)) {
    const collapsed = collapseInvisibleUnicode(text).trim();
    if (collapsed && collapsed !== candidates[0]) candidates.push(collapsed);
  }
  for (const trimmed of candidates) {
    if (!trimmed || !OPERATIONAL_TERMS_RE.test(trimmed)) continue;
    if (UUID_RE.test(trimmed) || SECONDARY_IMPERATIVE_AFTER_EXPLAIN_RE.test(trimmed)) {
      return false;
    }
    if (EXPLANATORY_OPERATIONAL_RE.test(trimmed)) {
      // Bare deliberation statements without a question/what-happens cue (e.g.
      // "I am considering cancelling reminder 1.") are hedged intentions that
      // should clarify rather than trigger a how-to tutorial.
      if (DELIBERATION_PHRASE_RE.test(trimmed) && !EXPLANATORY_QUESTION_CUE_RE.test(trimmed)) {
        continue;
      }
      return true;
    }
  }
  return false;
}

/**
 * Returns a deterministic, accurate explanation of how PIOS handles deletion,
 * cancellation, or topic-watch removal without executing any action.
 */
export function describeOperationalHowTo(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(?:document|file|pdf|docx)\b/.test(lower)) {
    return [
      "To delete a stored document in PIOS:",
      "1. Find its exact UUID using `/docsearch <words>` (or by asking PIOS to search your documents).",
      "2. Send `/docdelete <document-uuid>` or ask to delete that exact document ID.",
      "3. PIOS never deletes immediately — it checks the document snapshot (filename, SHA-256, and size) and sends a single-use confirmation token.",
      "4. Reply with `/confirm <token>` (or `CONFIRM <token>`) to complete deletion. If the document changes or the token expires, nothing is deleted.",
    ].join("\n");
  }
  if (/\breminder\b/.test(lower)) {
    return [
      "To cancel a reminder in PIOS:",
      "1. Check active reminders with `/remind list` (or ask \"list my reminders\").",
      "2. Send `/remind cancel <number-or-title>` or say e.g. \"Cancel reminder 2\".",
      "3. PIOS never cancels immediately — it captures a snapshot of the reminder (title, status, and due time) and sends a single-use confirmation token.",
      "4. Reply with `/confirm <token>` (or `CONFIRM <token>`) to cancel it. If the reminder changes or the token expires, it stays untouched.",
    ].join("\n");
  }
  if (/\b(?:watch|watcher|monitoring)\b/.test(lower)) {
    return [
      "To remove a topic watch in PIOS:",
      "1. Check active watches with `/watch list` (or ask \"what topics am I monitoring?\").",
      "2. Send `/watch remove <exact-name>` or ask to remove that exact watch.",
      "3. PIOS captures the watch's snapshot (name, keywords, and enabled state) and sends a single-use confirmation token.",
      "4. Reply with `/confirm <token>` (or `CONFIRM <token>`) to remove it. If any watched property changes before confirmation, nothing is removed.",
    ].join("\n");
  }
  return "PIOS requires an exact target and an explicit single-use confirmation (`CONFIRM <token>` or `/confirm <token>`) before deleting documents, cancelling reminders, or removing topic watches. Asking a question never changes your data.";
}

/**
 * Scope-aware safety classifier separating:
 * - pure negated/rejected instructions (`negated`),
 * - explanatory how-to questions (`explanatory`),
 * - single unambiguous target with an explicit exclusion (`scoped_exclusion`),
 * - contradictory/plural/hedged/reported-past/ambiguous scope (`mixed_ambiguous`).
 */
function analyzeOperationalSafetySingle(trimmed: string): OperationalSafetyAnalysis {
  const lower = trimmed.toLowerCase();
  if (!trimmed) return { kind: "none", reason: null, clarificationQuestion: null };
  if (/^(?:no|don'?t\s+want)\s+(?:more\s+)?news\b/i.test(lower)) {
    return { kind: "negated", reason: "Negated news request", clarificationQuestion: null };
  }
  if (!OPERATIONAL_TERMS_RE.test(lower)) {
    return { kind: "none", reason: null, clarificationQuestion: null };
  }
  if (isExplanatoryOperationalQuestion(trimmed)) {
    return {
      kind: "explanatory",
      reason: "Explanatory how-to question about an operational action",
      clarificationQuestion: null,
    };
  }
  if (EXPLANATORY_OPERATIONAL_RE.test(trimmed) && (UUID_RE.test(trimmed) || SECONDARY_IMPERATIVE_AFTER_EXPLAIN_RE.test(trimmed))) {
    return {
      kind: "mixed_ambiguous",
      reason: "Message mixes an explanatory question with an operational command; refusing to execute without clarification",
      clarificationQuestion:
        "That message mixes a how-to question with an action request. Please ask the question on its own, or state the single exact action and target you want.",
    };
  }

  if (REPORTED_PAST_DESTRUCTIVE_RE.test(trimmed)) {
    return {
      kind: "mixed_ambiguous",
      reason: "Message reports a past destructive action rather than commanding one; no action authorized",
      clarificationQuestion:
        "It sounds like you're referring to something that already happened rather than asking me to delete or cancel anything now. No action was taken — tell me if you need help finding an item.",
    };
  }

  if (HEDGED_DESTRUCTIVE_RE.test(trimmed) && !hasDecisiveOverrideAfterHedge(trimmed)) {
    return {
      kind: "mixed_ambiguous",
      reason: "Hedged or undecided destructive reference; refusing to proceed without an explicit instruction",
      clarificationQuestion:
        "It sounds like you haven't decided on a destructive action yet. No action or confirmation was started — send an explicit command naming the exact item only if you decide you want to proceed.",
    };
  }

  for (const pattern of SCOPED_EXCLUSION_PATTERNS) {
    const match = pattern.re.exec(trimmed);
    if (!match) continue;
    const authorizedClause = match[1]!.trim();
    const excludedClause = match[2]!.trim();
    if (ACTION_NEGATION_RE.test(authorizedClause)) {
      return {
        kind: "mixed_ambiguous",
        reason: "Primary clause is negated alongside an exclusion; refusing to guess",
        clarificationQuestion:
          "That instruction mixes negation and exclusion. Please tell me the single exact item you want to act on, or confirm that no action should be taken.",
        authorizedClause,
        excludedClause,
      };
    }
    const targetPosition = extractSingleReminderPositionStrict(authorizedClause);
    const excludedPositions = extractExcludedReminderPositions(excludedClause);
    const excludedIsPluralOrConflicting =
      PLURAL_OR_AMBIGUOUS_TARGET_RE.test(excludedClause) ||
      (targetPosition !== null && excludedPositions.includes(targetPosition));

    if (
      pattern.kind !== "except" &&
      targetPosition !== null &&
      excludedPositions.length > 0 &&
      !excludedIsPluralOrConflicting
    ) {
      return {
        kind: "scoped_exclusion",
        reason: `Authorized target reminder #${targetPosition}; explicitly excluded ${formatExcludedLabel(excludedPositions)}`,
        clarificationQuestion: null,
        authorizedClause,
        excludedClause,
        scopedTarget: {
          action: "cancel_reminder",
          targetPosition,
          excludedPosition: excludedPositions[0]!,
          excludedPositions,
          excludedText: excludedClause,
          authorizedClause,
        },
      };
    }

    return {
      kind: "mixed_ambiguous",
      reason: "Mixed or ambiguous exclusion scope; refusing to execute without clarification",
      clarificationQuestion:
        "I noticed an exclusion or mixed scope in that request. Which single exact item should I act on, and confirm that no other item should be touched?",
      authorizedClause,
      excludedClause,
    };
  }

  // General multi-clause classification handles leading or trailing preservation
  // instructions (e.g. "Keep reminder 1. Cancel reminder 2.", "Don't touch reminder 1.
  // Cancel reminder 2.", "Keep reminders 1 and 3, cancel reminder 2.").
  const clauses = splitOperationalClauses(trimmed);
  if (clauses.length >= 2) {
    const preservationClauses: string[] = [];
    const destructiveClauses: string[] = [];
    const negatedDestructiveClauses: string[] = [];
    const otherClauses: string[] = [];

    for (const clause of clauses) {
      if (PRESERVATION_CLAUSE_RE.test(clause) && !DESTRUCTIVE_VERB_RE.test(clause)) {
        preservationClauses.push(clause);
      } else if (ACTION_NEGATION_RE.test(clause) && DESTRUCTIVE_VERB_RE.test(clause)) {
        negatedDestructiveClauses.push(clause);
      } else if (DESTRUCTIVE_CLAUSE_RE.test(clause) && !ACTION_NEGATION_RE.test(clause)) {
        destructiveClauses.push(clause);
      } else {
        otherClauses.push(clause);
      }
    }

    if (preservationClauses.length > 0 && (destructiveClauses.length > 0 || negatedDestructiveClauses.length > 0)) {
      const targetPosition =
        destructiveClauses.length === 1
          ? extractSingleReminderPositionStrict(destructiveClauses[0]!)
          : null;
      const excludedPositions = [
        ...new Set(preservationClauses.flatMap((clause) => extractExcludedReminderPositions(clause))),
      ].sort((a, b) => a - b);
      const preservationAmbiguous = preservationClauses.some(
        (clause) =>
          PLURAL_OR_AMBIGUOUS_TARGET_RE.test(clause) ||
          extractExcludedReminderPositions(clause).length === 0
      );
      const hasConflict = targetPosition !== null && excludedPositions.includes(targetPosition);
      if (
        negatedDestructiveClauses.length === 0 &&
        otherClauses.length === 0 &&
        destructiveClauses.length === 1 &&
        targetPosition !== null &&
        excludedPositions.length > 0 &&
        !preservationAmbiguous &&
        !hasConflict
      ) {
        return {
          kind: "scoped_exclusion",
          reason: `Authorized target reminder #${targetPosition}; explicitly excluded ${formatExcludedLabel(excludedPositions)}`,
          clarificationQuestion: null,
          authorizedClause: destructiveClauses[0]!,
          excludedClause: preservationClauses.join("; "),
          scopedTarget: {
            action: "cancel_reminder",
            targetPosition,
            excludedPosition: excludedPositions[0]!,
            excludedPositions,
            excludedText: preservationClauses.join("; "),
            authorizedClause: destructiveClauses[0]!,
          },
        };
      }
      return {
        kind: "mixed_ambiguous",
        reason: "Mixed preservation and destructive clauses are ambiguous or conflicting; refusing to guess",
        clarificationQuestion: /\breminders?\b/i.test(lower)
          ? "That instruction combines keeping and cancelling items in a way I cannot safely narrow to one target. Which single exact reminder should I cancel, and which should stay untouched?"
          : "That instruction combines keeping and removing items in a way I cannot safely narrow to one target. Which single exact item should I act on, and which should stay untouched?",
        authorizedClause: destructiveClauses[0],
        excludedClause: preservationClauses.join("; "),
      };
    }

    if (negatedDestructiveClauses.length > 0 && destructiveClauses.length > 0) {
      return {
        kind: "mixed_ambiguous",
        reason: "Instruction mixes a negated operational clause with a positive command; refusing to guess",
        clarificationQuestion:
          "That instruction mixes negation with an action request. Please tell me the single exact item you want to act on, or confirm that no action should be taken.",
        authorizedClause: destructiveClauses[0]!,
        excludedClause: negatedDestructiveClauses.join("; "),
      };
    }

    if (destructiveClauses.length >= 2) {
      const distinctUuidsInClauses = extractAllUuids(destructiveClauses.join(" "));
      const distinctFamilies = countDistinctDestructiveActionFamilies(trimmed);
      const distinctTargets = new Set(
        destructiveClauses.map((clause) => clause.toLowerCase().replace(/^(?:please|just|only|then|instead|also|actually|really|now|finally)\s+/g, "").trim())
      );
      if (distinctFamilies >= 2 || distinctUuidsInClauses.length >= 2 || distinctTargets.size >= 2) {
        return {
          kind: "mixed_ambiguous",
          reason: "Instruction contains multiple distinct destructive actions; refusing to pick one",
          clarificationQuestion:
            "That message asks for multiple destructive actions at once. Please send one single action and exact target at a time.",
        };
      }
    }
  }

  // Catch compound instructions combining a negated operational clause with a
  // positive operational command (e.g., "Don't cancel reminder 2, cancel reminder 1.").
  const compoundNegatedPositive =
    /^(.+?)[,;]\s*(?:(?:instead|please|just|only|also|actually)\s+)*((?:cancel|delete|remove|stop|clear)\b.+)$/i.exec(trimmed) ??
    /^(.+?)\s+(?:but|and)\s+(?:(?:instead|please|just|only|also|actually)\s+)*((?:cancel|delete|remove|stop|clear)\b.+)$/i.exec(trimmed);
  if (
    compoundNegatedPositive &&
    ACTION_NEGATION_RE.test(compoundNegatedPositive[1]!) &&
    !ACTION_NEGATION_RE.test(compoundNegatedPositive[2]!)
  ) {
    return {
      kind: "mixed_ambiguous",
      reason: "Instruction mixes a negated operational clause with a positive command; refusing to guess",
      clarificationQuestion:
        "That instruction mixes negation with an action request. Please tell me the single exact item you want to act on, or confirm that no action should be taken.",
      authorizedClause: compoundNegatedPositive[2]!.trim(),
      excludedClause: compoundNegatedPositive[1]!.trim(),
    };
  }

  // Fail closed when a pure preservation verb targets reminders with no explicit destructive clause.
  if (PRESERVATION_CLAUSE_RE.test(trimmed) && /\breminders?\b/i.test(lower) && !DESTRUCTIVE_VERB_RE.test(trimmed)) {
    return {
      kind: "negated",
      reason: "Preservation instruction only; no destructive action authorized",
      clarificationQuestion: null,
    };
  }

  if (
    ACTION_NEGATION_RE.test(lower) ||
    (DESTRUCTIVE_VERB_RE.test(lower) && TRAILING_STANDALONE_NEGATION_RE.test(lower)) ||
    /\b(?:not|except|excluding)\s+(?:reminder|document|watch|the\s+(?:reminder|document|watch)|that|this|it)\b/i.test(lower)
  ) {
    return {
      kind: "negated",
      reason: "Negated operational instruction; no action authorized",
      clarificationQuestion: null,
    };
  }

  const distinctUuids = extractAllUuids(trimmed);
  if (distinctUuids.length >= 2 && DESTRUCTIVE_VERB_RE.test(trimmed)) {
    return {
      kind: "mixed_ambiguous",
      reason: "Multiple distinct target IDs referenced in one destructive instruction; refusing to pick one",
      clarificationQuestion:
        "I found multiple IDs in that request. Please provide only the single exact ID you want to act on.",
    };
  }

  if (countDistinctDestructiveActionFamilies(trimmed) >= 2) {
    return {
      kind: "mixed_ambiguous",
      reason: "Instruction mixes multiple distinct destructive action types; refusing to pick one",
      clarificationQuestion:
        "That message asks for multiple destructive actions at once. Please send one single action and exact target at a time.",
    };
  }

  return { kind: "none", reason: null, clarificationQuestion: null };
}

export function analyzeOperationalSafety(text: string): OperationalSafetyAnalysis {
  const spaced = stripInvisibleUnicode(text).trim();
  const safetyNorm = normalizeForSafetyCheck(text).trim();
  if (hasCorruptedUuid(text) && (OPERATIONAL_TERMS_RE.test(spaced) || OPERATIONAL_TERMS_RE.test(safetyNorm))) {
    return {
      kind: "mixed_ambiguous",
      reason: "Corrupted or obfuscated identifier detected; refusing to repair or execute",
      clarificationQuestion:
        "That identifier contains unexpected invisible or formatting characters. Please resend the exact plain target ID.",
    };
  }
  const primary = analyzeOperationalSafetySingle(spaced);
  if (primary.kind === "negated" || primary.kind === "explanatory" || primary.kind === "mixed_ambiguous") {
    return primary;
  }
  if (hasInvisibleUnicode(text)) {
    const collapsed = collapseInvisibleUnicode(text).trim();
    if (collapsed && collapsed !== spaced) {
      const secondary = analyzeOperationalSafetySingle(collapsed);
      // Secondary collapsed pass may only escalate to a fail-closed outcome —
      // never authorize or widen a destructive action.
      if (
        secondary.kind === "negated" ||
        secondary.kind === "explanatory" ||
        secondary.kind === "mixed_ambiguous"
      ) {
        return secondary;
      }
    }
  }
  if (safetyNorm && safetyNorm !== spaced) {
    const tertiary = analyzeOperationalSafetySingle(safetyNorm);
    if (
      tertiary.kind === "negated" ||
      tertiary.kind === "explanatory" ||
      tertiary.kind === "mixed_ambiguous"
    ) {
      return tertiary;
    }
  }
  return primary;
}

/**
 * Returns true when an instruction must be blocked outright as negated, explanatory,
 * or ambiguous mixed-scope. Unambiguous single-target scoped exclusions return false
 * so downstream arbitration can confirm only the permitted target.
 */
export function isNegatedOperationalInstruction(text: string): boolean {
  const kind = analyzeOperationalSafety(text).kind;
  return kind === "negated" || kind === "explanatory" || kind === "mixed_ambiguous";
}

export function hasAmbiguousDestructivePronoun(text: string): boolean {
  return /^(?:delete|cancel|remove|stop)\s+(?:it|that|this)(?:\s+(?:one|reminder|document|watch))?[?.!]*$/i.test(
    stripInvisibleUnicode(text).trim()
  );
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
    /(?:find|search|locate|show|summari[sz]e|explain|open|read)\s+(?:my\s+|the\s+)?(.+?)\s+(?:document|file|pdf|docx)\b/i,
    /(?:find|search|locate|open)\s+my\s+(.+)/i,
    /(?:search\s+(?:my\s+)?documents?\s+for)\s+(.+)/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text.trim());
    if (match?.[1]) {
      const cleaned = match[1]
        .replace(/[?.!]+$/g, "")
        .replace(/^(?:my|the|a|an)\s+/i, "")
        .trim();
      if (
        cleaned.length >= 2 &&
        !/^(?:that|this|last|previous|same|uploaded|first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th)$/i.test(
          cleaned
        )
      ) {
        return cleaned.slice(0, 120);
      }
    }
  }
  return null;
}

function extractDocumentSectionQuery(text: string): string | null {
  const trimmed = text.trim();
  const patterns = [
    /\b(?:only|just)\s+(?:summari[sz]e|summarize|read|show|explain)\s+(?:the\s+)?(.+?)\s+(?:section|part|chapter)\b/i,
    /\b(?:summari[sz]e|summarize|read|show|explain|focus\s+on)\s+(?:only\s+|just\s+)?(?:the\s+)?(.+?)\s+(?:section|part|chapter)\b/i,
    /\b(?:what\s+(?:does|did)\s+(?:it|that|this|the\s+(?:document|file|pdf|docx))\s+say\s+about|say\s+about|mention(?:s|ed|ing)?\s+(?:about\s+)?)\s+(.+?)[?.!]*$/i,
    /\b(?:the\s+)?([a-z0-9][a-z0-9\s-]{1,40}?)\s+(?:section|part)\b/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(trimmed);
    if (match?.[1]) {
      const cleaned = match[1]
        .replace(/[?.!]+$/g, "")
        .replace(/^(?:the|only|just|my)\s+/i, "")
        .trim();
      if (cleaned.length >= 2 && !/^(?:that|this|it|first|second|third)$/i.test(cleaned)) {
        return cleaned.slice(0, 120);
      }
    }
  }
  return null;
}

function extractDocumentPosition(text: string): number | null {
  const lower = text.toLowerCase();
  for (const match of lower.matchAll(
    /\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th)\b/g
  )) {
    const value = ORDINAL_MAP[match[1]!];
    if (value) return value;
  }
  const numMatch = /\b(?:document|doc|file|pdf|option|choice|number|no\.?|#)\s*(one|two|three|four|five|\d{1,2})\b/i.exec(
    lower
  );
  if (numMatch?.[1]) {
    const tok = numMatch[1].toLowerCase();
    const val = SPELLED_NUMBER_MAP[tok] ?? Number(tok);
    if (Number.isInteger(val) && val >= 1 && val <= 20) return val;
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
  if (rawText.length > MAX_CONVERSATION_INPUT_CHARS) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 1,
      needsClarification: true,
      clarificationQuestion: `That message is too long to process safely (maximum ${MAX_CONVERSATION_INPUT_CHARS} characters). Please shorten it and try again.`,
      recommendedPlaybookId: "general-conversation",
      reason: `Input exceeded maximum length (${MAX_CONVERSATION_INPUT_CHARS} chars)`,
    });
  }
  const text = normalizeLanguage(rawText).normalized.trim();
  if (!text) {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 1,
      recommendedPlaybookId: "general-conversation",
      reason: "empty message",
    });
  }

  const lower = text.toLowerCase();
  const safety = analyzeOperationalSafety(rawText);
  if (safety.kind === "negated" || safety.kind === "explanatory") {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 1,
      recommendedPlaybookId: "general-conversation",
      reason: safety.reason ?? "Negated or explanatory operational message; no action executed",
    });
  }
  if (safety.kind === "mixed_ambiguous") {
    return buildIntent("GENERAL_CONVERSATION", {
      confidence: 1,
      needsClarification: true,
      clarificationQuestion:
        safety.clarificationQuestion ??
        "Please clarify the single exact item you want to act on, or confirm that no action should be taken.",
      recommendedPlaybookId: "general-conversation",
      reason: safety.reason ?? "Mixed or ambiguous scope; refusing to execute without clarification",
    });
  }
  if (safety.kind === "scoped_exclusion" && safety.scopedTarget) {
    return buildIntent("CANCEL_REMINDER", {
      confidence: 0.93,
      reminderReference: {
        reminderId: null,
        query: null,
        position: safety.scopedTarget.targetPosition,
        refersToPrevious: false,
      },
      needsClarification: false,
      recommendedPlaybookId: "reminder-management",
      reason: safety.reason ?? "Scoped reminder cancellation excluding another target",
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
    !/\b(?:cancel|delete|remove|stop|clear|complete|finish|mark\s+.+\s+done|move|reschedule|postpone|change|edit|update|shift|push|rename|retitle|pause|snooze|resume|unpause)\b/i.test(lower) &&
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
    if (hasMultiReminderTargets(text)) {
      return buildIntent("COMPLETE_REMINDER", {
        confidence: 0.65,
        reminderReference: null,
        needsClarification: true,
        clarificationQuestion:
          "Please clarify which single reminder you want to complete (give one number, title, or ID).",
        recommendedPlaybookId: "reminder-management",
        reason: "Multi-target or plural reminder complete request requires single-target clarification",
      });
    }
    const reminderPosition = extractReminderPosition(text);
    const extractedQuery =
      uuidMatch || reminderPosition !== null
        ? null
        : cleanTopicPhrase(
            text.replace(/\b(?:mark|complete|finish|done|with|my|the|reminder|as)\b/gi, " ")
          );
    return buildIntent("COMPLETE_REMINDER", {
      confidence: 0.93,
      reminderReference: {
        reminderId: uuidMatch?.[0] ?? null,
        query: extractedQuery && extractedQuery.length >= 2 ? extractedQuery : null,
        position: reminderPosition,
        refersToPrevious:
          !uuidMatch &&
          (!extractedQuery || /^(?:it|that|this|last)$/i.test(extractedQuery)) &&
          reminderPosition === null,
      },
      recommendedPlaybookId: "reminder-management",
      reason: "Deterministic complete reminder request",
    });
  }

  if (
    /\b(?:cancel|delete|remove|stop|clear)\b.*\breminders?\b|^(?:cancel|delete|remove)\s+(?:it|that|this\s+reminder)$/i.test(lower)
  ) {
    if (hasMultiReminderTargets(text)) {
      return buildIntent("CANCEL_REMINDER", {
        confidence: 0.6,
        reminderReference: null,
        needsClarification: true,
        clarificationQuestion:
          "I detected multiple reminders or a plural target. Which single reminder should I cancel? Say one reminder number, title, or ID.",
        recommendedPlaybookId: "reminder-management",
        reason: "Multi-target or plural reminder cancel request requires single-target clarification",
      });
    }
    const position = extractReminderPosition(text);
    const query = uuidMatch || position !== null ? null : extractReminderQuery(text);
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
    /\b(?:move|reschedule|postpone|change|edit|update|shift|push|rename|retitle|pause|snooze|resume|unpause)\b.*\breminders?\b|\b(?:move|reschedule|postpone|push|pause|resume)\s+(?:it|that|this)\b/.test(lower)
  ) {
    if (hasMultiReminderTargets(text)) {
      return buildIntent("UPDATE_REMINDER", {
        confidence: 0.65,
        reminderReference: null,
        needsClarification: true,
        clarificationQuestion:
          "Please clarify which single reminder you want to update (give one number, title, or ID).",
        recommendedPlaybookId: "reminder-management",
        reason: "Multi-target or plural reminder update request requires single-target clarification",
      });
    }
    const reminderPosition = extractReminderPosition(text);
    const queryMatch =
      uuidMatch || reminderPosition !== null
        ? null
        : (
            /\b(?:the|my)\s+(.+?)\s+reminder(?:'s)?\b/i.exec(text) ??
            /\breminder\s+(?:for|about|on|called|named)\s+(.+?)\s+(?:to|at|until|for)\b/i.exec(text)
          );
    const extractedQuery = queryMatch?.[1] ? cleanTopicPhrase(queryMatch[1]) : null;
    const needsClarification =
      /\b(?:by\s+two\s+days|sometime|asap|later)\b/i.test(lower) &&
      !/\b(?:tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tonight|next\s+week|\d{4}-\d{2}-\d{2}|\d{1,2}(?:am|pm|:\d{2}))\b/i.test(lower);
    return buildIntent("UPDATE_REMINDER", {
      confidence: 0.92,
      topic: text.slice(0, 160),
      reminderReference: {
        reminderId: uuidMatch?.[0] ?? null,
        query: extractedQuery && extractedQuery.length >= 2 ? extractedQuery : null,
        position: reminderPosition,
        refersToPrevious: !uuidMatch && !extractedQuery && reminderPosition === null,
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
    const hasBareSchedule = /\b(?:tomorrow|today|tonight|noon|midnight|next\s+\w+|every\s+\w+|monday|mon|tuesday|tue|wednesday|wed|thursday|thu|friday|fri|saturday|sat|sunday|sun|\d{4}-\d{2}-\d{2}|(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+\d{1,2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|in\s+\d+\s+(?:minute|min|hour|hr|day|week)s?)\b/i.test(text);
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
  const mentionsDocumentOrSection =
    /\b(?:documents?|docs?|files?|pdfs?|docx|uploads?|section|chapter)\b/i.test(lower);
  const repliedIsNonStoryEntity =
    context.repliedEntityType === "document_results" ||
    context.repliedEntityType === "reminder_list";
  const lastTurnWasDocumentWithoutStoryWords =
    context.lastIntent === "SEARCH_DOCUMENTS" &&
    !/\b(?:story|article|news|brief)\b/i.test(lower);

  if (
    !mentionsDocumentOrSection &&
    !repliedIsNonStoryEntity &&
    !lastTurnWasDocumentWithoutStoryWords &&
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
    !mentionsDocumentOrSection &&
    !repliedIsNonStoryEntity &&
    !lastTurnWasDocumentWithoutStoryWords &&
    hasStoryContextForFollowUp &&
    /\b(?:what\s+did\s+(?:the\s+)?(?:ai\s+)?story\s+say|which\s+one\s+is\s+most\s+important|why\s+is\s+that\s+approach\s+important|why\s+does\s+(?:this|that)\s+matter|compare\s+these\s+two\s+approaches|tell\s+me\s+more)\b/i.test(lower)
  ) {
    const needsClarification = /\b(?:which\s+one|compare\s+these\s+two)\b/i.test(lower);
    return buildIntent("CONTINUE_STORY_DISCUSSION", {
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
    !mentionsDocumentOrSection &&
    !repliedIsNonStoryEntity &&
    !lastTurnWasDocumentWithoutStoryWords &&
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

  const removeWatchMatch = /^(?:stop\s+(?:monitoring|watching|tracking)|remove|delete)\s+(?:(?:the|my)\s+)?(?:topic\s+)?(?:watch(?:er)?\s+)?(?:(?:for|on|about|named|called|(?:with\s+)?id)\s+)?(.+)$/i.exec(text);
  if (removeWatchMatch && /\b(monitor|watch|watching|tracking|tracker)\b/.test(lower)) {
    const watchName = removeWatchMatch[1]!
      .replace(/[?.!]+$/g, "")
      .replace(/\s+(?:topic\s+)?watch(?:er)?$/i, "")
      .trim()
      .slice(0, 80);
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
    const documentIds = extractAllUuids(text);
    const documentId = documentIds.length === 1 ? documentIds[0]! : null;
    const isAmbiguous = documentIds.length !== 1;
    return buildIntent("DELETE_DOCUMENT", {
      confidence: documentId ? 0.95 : 0.85,
      documentReference: {
        documentId,
        query: documentId ? null : cleanTopicPhrase(text.replace(/\b(delete|remove|old|the|my|document|file|pdf|docx)\b/gi, " ")),
        refersToPrevious: /\b(that|this|last|uploaded)\s+(?:document|file)\b/.test(lower),
      },
      needsClarification: isAmbiguous,
      clarificationQuestion: documentIds.length > 1
        ? "I found multiple document IDs in that request. Please provide only the single exact document ID you want to delete."
        : isAmbiguous
          ? "Which exact document should I delete? Please provide the document ID (or search first with /docsearch)."
          : null,
      recommendedPlaybookId: "document-intelligence",
      reason: documentIds.length > 1
        ? "Multiple distinct document IDs in delete request; requires single exact target"
        : "Deterministic document delete request",
    });
  }

  const hasDocFollowUpContext = Boolean(
    context.hasRecentDocument ||
    context.repliedEntityType === "document_results" ||
    context.lastIntent === "SEARCH_DOCUMENTS"
  );
  const explicitDocRequest =
    /\b(documents?|files?|pdf|docx|proposal|uploaded)\b/.test(lower) &&
    /\b(find|search|locate|look|check|show|where|containing|about|mention|summari[sz]e|explain|read|open|tell|say|details?|section|part|only|first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th)\b/.test(
      lower
    );
  const contextualDocFollowUp =
    hasDocFollowUpContext &&
    !/\b(?:story|article|news|brief|reminder|watch)\b/i.test(lower) &&
    (/\b(?:section|chapter|part)\b/i.test(lower) ||
      /\b(?:what\s+(?:does|did)\s+(?:it|that|this)\s+say|tell\s+me\s+more\s+about\s+(?:it|that|this)|summari[sz]e\s+(?:it|that|this|only)|actually[,\s]+(?:only|just|summari[sz]e))\b/i.test(
        lower
      ) ||
      (context.repliedEntityType === "document_results" &&
        (/\b(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|that\s+one|this\s+one)\b/i.test(lower) ||
          /^(?:no\.?\s*)?#?\d{1,2}[?.!]*$/i.test(text))));

  if (explicitDocRequest || contextualDocFollowUp) {
    const query = extractDocumentSearchQuery(text);
    const sectionQuery = extractDocumentSectionQuery(text);
    const docPosition =
      /\b(?:documents?|docs?|files?|pdfs?|one|option|item|number|#)\b/i.test(lower) ||
      context.repliedEntityType === "document_results" ||
      /\b(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th)\b/i.test(lower)
        ? extractDocumentPosition(text)
        : null;
    const refersToPrevious = Boolean(
      /\b(?:document\s+i\s+uploaded|last\s+document|that\s+document|this\s+document|same\s+document|the\s+pdf\s+i\s+uploaded|that\s+pdf|that\s+file|this\s+file|that\s+one|this\s+one)\b/.test(
        lower
      ) ||
        (hasDocFollowUpContext && (Boolean(sectionQuery) || Boolean(docPosition) || /\b(?:it|that|this|only)\b/.test(lower)))
    );
    const fallbackPhrase =
      !refersToPrevious && !sectionQuery && !docPosition ? cleanTopicPhrase(text) : null;
    const effectiveQuery =
      query ??
      (fallbackPhrase &&
      fallbackPhrase.length >= 2 &&
      !/^(?:documents?|files?|pdfs?|docx|my\s+documents?)$/i.test(fallbackPhrase)
        ? fallbackPhrase
        : null);
    const usable = Boolean(
      uuidMatch?.[0] ||
        (effectiveQuery && effectiveQuery.length >= 2) ||
        sectionQuery ||
        docPosition !== null ||
        refersToPrevious
    );
    return buildIntent("SEARCH_DOCUMENTS", {
      confidence: usable ? 0.92 : 0.72,
      documentReference: {
        documentId: uuidMatch?.[0] ?? null,
        query: effectiveQuery,
        position: docPosition,
        sectionQuery,
        refersToPrevious,
      },
      needsClarification: !usable,
      clarificationQuestion: usable
        ? null
        : "What word or phrase should I search for in your stored documents?",
      recommendedPlaybookId: "document-intelligence",
      reason: "Deterministic document search / follow-up request",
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
      console.warn("[intent] LLM classification failed:", redactSensitiveText(err));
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
