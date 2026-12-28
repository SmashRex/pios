import { z } from "zod";
import { BRIEF_CATEGORIES, type BriefCategory } from "../brief/brief-categories.js";
import { INTENT_IDS, resolvedIntentSchema, type ResolvedIntent } from "../intelligence/interaction/intent-contract.js";
import { askAiForValidJson } from "./ask-ai-for-valid-json.js";
import { loadPrompt } from "./load-prompt.js";
import { isNegatedOperationalInstruction } from "../intelligence/interaction/intent-resolver.js";

export const LANGUAGE_INTERPRETATION_SCHEMA_VERSION = "language-interpretation-v1";
export const LANGUAGE_PROMPT_VERSION = "1";

export const languageInterpretationSchema = z.object({
  originalText: z.string().min(1).max(4000),
  interpretedText: z.string().min(1).max(4000),
  normalizedText: z.string().min(1).max(4000),
  intent: z.enum(INTENT_IDS),
  entities: z.record(z.string(), z.unknown()).default({}),
  parameters: z.record(z.string(), z.unknown()).default({}),
  contextReferences: z.array(z.object({
    kind: z.enum(["story", "document", "reminder", "brief", "conversation", "none"]),
    position: z.number().int().min(1).max(99).nullable().default(null),
    refersToPrevious: z.boolean().default(false),
  })).default([]),
  communicativePurpose: z.enum(["request_action", "ask_question", "continue_context", "clarify", "casual_conversation", "unsupported", "uncertain"]),
  tone: z.enum(["serious", "casual", "urgent", "confused", "playful", "frustrated", "sarcastic", "unknown"]).default("unknown"),
  languageStyle: z.enum(["standard", "informal", "nigerian_english", "pidgin", "mixed", "unknown"]).default("unknown"),
  ambiguities: z.array(z.string().max(300)).max(10).default([]),
  confidence: z.number().min(0).max(1),
  requiresClarification: z.boolean(),
  suggestedCapability: z.string().max(120).nullable().default(null),
  suggestedPlaybook: z.string().max(80).nullable().default(null),
  reasoningSummary: z.string().max(500).default(""),
});

export type LanguageInterpretation = z.infer<typeof languageInterpretationSchema>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const DESTRUCTIVE_INTENT_IDS = [
  "DELETE_DOCUMENT",
  "CANCEL_REMINDER",
  "REMOVE_TOPIC_WATCH",
] as const;

export type DestructiveIntentId = (typeof DESTRUCTIVE_INTENT_IDS)[number];

export function isDestructiveIntent(intent: ResolvedIntent["intent"]): intent is DestructiveIntentId {
  return (DESTRUCTIVE_INTENT_IDS as readonly string[]).includes(intent);
}

function safeUuid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function safeBoundedString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  return trimmed;
}

export function controlledInterpretationFallback(reason: string): ResolvedIntent {
  return resolvedIntentSchema.parse({
    intent: "GENERAL_CONVERSATION",
    confidence: 1,
    needsClarification: true,
    clarificationQuestion: "I couldn't safely interpret that request. Please describe the exact action and target.",
    recommendedPlaybookId: "general-conversation",
    reason,
    source: "llm",
  });
}

export function arbitrateDestructiveInterpretations(params: {
  deterministic: ResolvedIntent | null;
  ai: ResolvedIntent;
  originalText: string;
}): ResolvedIntent {
  const { deterministic, ai, originalText } = params;
  const aiDestructive = isDestructiveIntent(ai.intent);

  if (isNegatedOperationalInstruction(originalText)) {
    return controlledInterpretationFallback(
      "Negated or mixed destructive scope; no destructive action authorized"
    );
  }

  const deterministicDestructive =
    deterministic !== null && isDestructiveIntent(deterministic.intent);

  if (!aiDestructive) {
    if (deterministicDestructive) {
      return controlledInterpretationFallback(
        "Deterministic and AI interpretations disagree about whether a destructive action was requested"
      );
    }
    return ai;
  }

  if (!deterministic) {
    return controlledInterpretationFallback(
      "Destructive AI interpretation has no matching deterministic safety decision"
    );
  }

  if (deterministic.needsClarification) {
    return {
      ...deterministic,
      confidence: 1,
      needsClarification: true,
      clarificationQuestion:
        deterministic.clarificationQuestion ??
        "Please provide the exact destructive action and target.",
      reason: "Deterministic safety decision requires clarification",
      source: "llm",
    };
  }

  if (!isDestructiveIntent(deterministic.intent)) {
    return controlledInterpretationFallback(
      "Deterministic and AI interpretations disagree about whether a destructive action was requested"
    );
  }

  if (deterministic.intent !== ai.intent) {
    return controlledInterpretationFallback(
      "Deterministic and AI interpretations disagree about the destructive action"
    );
  }

  if (ai.confidence < 0.75) {
    return {
      ...ai,
      needsClarification: true,
      clarificationQuestion: "The destructive request is uncertain. Please confirm the exact action and target.",
      reason: "Low-confidence destructive AI interpretation",
      source: "llm",
    };
  }

  if (ai.intent === "DELETE_DOCUMENT") {
    const aiDocumentId = ai.documentReference?.documentId ?? null;
    const deterministicDocumentId = deterministic.documentReference?.documentId ?? null;
    if (!aiDocumentId || !deterministicDocumentId) {
      return controlledInterpretationFallback(
        "Destructive document interpretation is missing an exact target"
      );
    }
    if (aiDocumentId !== deterministicDocumentId) {
      return controlledInterpretationFallback(
        "Deterministic and AI document deletion targets disagree"
      );
    }
  }

  if (ai.intent === "CANCEL_REMINDER") {
    const aiReminder = ai.reminderReference;
    const deterministicReminder = deterministic.reminderReference;
    if (!aiReminder || !deterministicReminder) {
      return controlledInterpretationFallback(
        "Destructive reminder interpretation is missing an exact target"
      );
    }
    const aiTarget =
      aiReminder.reminderId ??
      (aiReminder.position !== null ? `position:${aiReminder.position}` : null) ??
      (aiReminder.query ? `query:${aiReminder.query.trim().toLowerCase()}` : null);
    const deterministicTarget =
      deterministicReminder.reminderId ??
      (deterministicReminder.position !== null ? `position:${deterministicReminder.position}` : null) ??
      (deterministicReminder.query ? `query:${deterministicReminder.query.trim().toLowerCase()}` : null);
    if (!aiTarget || !deterministicTarget || aiTarget !== deterministicTarget) {
      return controlledInterpretationFallback(
        "Deterministic and AI reminder cancellation targets disagree"
      );
    }
  }

  if (ai.intent === "REMOVE_TOPIC_WATCH") {
    const aiWatchName = ai.watchName?.trim().toLowerCase() ?? null;
    const deterministicWatchName = deterministic.watchName?.trim().toLowerCase() ?? null;
    if (!aiWatchName || !deterministicWatchName || aiWatchName !== deterministicWatchName) {
      return controlledInterpretationFallback(
        "Deterministic and AI topic-watch removal targets disagree or are missing"
      );
    }
  }

  return ai;
}

function parseJson(text: string): LanguageInterpretation | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (cleaned.length > 20_000) return null;
  try {
    const parsed = JSON.parse(cleaned);
    const result = languageInterpretationSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export async function interpretLanguageUnderstanding(params: {
  text: string;
  boundedContext: string;
}): Promise<{ interpretation: LanguageInterpretation; modelId: string; promptVersion: number } | null> {
  try {
    const prompt = await loadPrompt("language-understanding", {
      original_text: params.text.slice(0, 4000),
      bounded_context: params.boundedContext.slice(0, 3000) || "none",
    });
    const result = await askAiForValidJson({
      prompt: prompt.text,
      task: "classification",
      tiers: ["routine", "heavy"],
      parse: parseJson,
    });
    if (result.value.originalText !== params.text) {
      result.value.originalText = params.text;
    }
    return { interpretation: result.value, modelId: result.modelId, promptVersion: prompt.version };
  } catch (error) {
    console.warn(
      "[language-understanding] AI interpretation unavailable:",
      error instanceof Error ? error.message.slice(0, 300) : "unknown provider error"
    );
    return null;
  }
}

export function interpretationToResolvedIntent(
  interpretation: LanguageInterpretation,
  fallbackReason: string
): ResolvedIntent {
  if (
    typeof interpretation.originalText !== "string" ||
    typeof interpretation.normalizedText !== "string"
  ) {
    return controlledInterpretationFallback(
      "Malformed AI text fields"
    );
  }
  if (!(INTENT_IDS as readonly string[]).includes(interpretation.intent)) {
    return controlledInterpretationFallback(
      "Unknown AI intent"
    );
  }
  if (
    !Number.isFinite(interpretation.confidence) ||
    interpretation.confidence < 0 ||
    interpretation.confidence > 1
  ) {
    return controlledInterpretationFallback(
      "Invalid AI confidence value"
    );
  }
  if (JSON.stringify(interpretation.parameters).length > 12_000) {
    return controlledInterpretationFallback(
      "AI parameter payload is too large"
    );
  }
  if (isNegatedOperationalInstruction(interpretation.originalText)) {
    return resolvedIntentSchema.parse({
      intent: "GENERAL_CONVERSATION",
      confidence: 1,
      needsClarification: false,
      clarificationQuestion: null,
      recommendedPlaybookId: "general-conversation",
      reason: "Negated or mixed destructive scope; no destructive action authorized",
      source: "llm",
    });
  }
  let backendIntent = interpretation.intent;
  let backendTopic = typeof interpretation.parameters.topic === "string"
    ? interpretation.parameters.topic
    : null;
  let backendPlaybook = interpretation.suggestedPlaybook;
  let backendCategory: BriefCategory | null =
    typeof interpretation.parameters.category === "string" &&
    (BRIEF_CATEGORIES as readonly string[]).includes(interpretation.parameters.category)
      ? interpretation.parameters.category as BriefCategory
      : null;

  // AI/quantum/Nigeria news requests are active news-search capabilities.
  // Planned domain playbooks must not be activated by a normal current-news query.
  if (interpretation.intent === "GET_AI_INFORMATION") {
    backendIntent = "GET_TOPIC_NEWS";
    backendTopic = backendTopic || "AI";
    backendPlaybook = "news-intelligence";
  }
  if (interpretation.intent === "GET_QUANTUM_INFORMATION") {
    backendIntent = "GET_TOPIC_NEWS";
    backendTopic = backendTopic || "quantum computing";
    backendPlaybook = "news-intelligence";
  }
  if (interpretation.intent === "GET_NIGERIA_TECH_INFORMATION") {
    const purpose = interpretation.communicativePurpose;
    if (purpose === "request_action" || purpose === "ask_question") {
      backendIntent = "GET_CATEGORY_NEWS";
      backendTopic = backendTopic || "Nigeria technology";
      backendCategory = backendCategory || "Nigeria";
      backendPlaybook = "news-intelligence";
    }
  }

  const storyReference = interpretation.contextReferences.find((reference) => reference.kind === "story");
  const itemNumber = typeof interpretation.parameters.storyNumber === "number"
    ? interpretation.parameters.storyNumber
    : storyReference?.position ?? null;
  const clarificationQuestion = interpretation.requiresClarification
    ? interpretation.ambiguities[0] ?? "Which one or what should I do?"
    : null;
  const documentReferenceMatch =
    safeUuid(
      interpretation.parameters.documentId ??
      interpretation.parameters.documentID
    );
  const reminderReference = interpretation.contextReferences.find((reference) => reference.kind === "reminder");
  const reminderPosition =
    typeof interpretation.parameters.reminderPosition === "number" &&
    Number.isInteger(interpretation.parameters.reminderPosition) &&
    interpretation.parameters.reminderPosition >= 1 &&
    interpretation.parameters.reminderPosition <= 50
      ? interpretation.parameters.reminderPosition
      : reminderReference?.position !== null &&
        reminderReference?.position !== undefined &&
        reminderReference.position <= 50
          ? reminderReference.position
          : null;
  const reminderId =
    safeUuid(interpretation.parameters.reminderId);
  const reminderQuery =
    safeBoundedString(
      interpretation.parameters.reminderQuery ??
      interpretation.parameters.query,
      160
    );
  const destructiveIntent =
    backendIntent === "DELETE_DOCUMENT" ||
    backendIntent === "CANCEL_REMINDER" ||
    backendIntent === "REMOVE_TOPIC_WATCH";
  const lowConfidenceDestructive = destructiveIntent && interpretation.confidence < 0.75;
  const missingDestructiveTarget =
    (backendIntent === "DELETE_DOCUMENT" && !documentReferenceMatch) ||
    (backendIntent === "CANCEL_REMINDER" &&
      !reminderId &&
      !reminderPosition &&
      !reminderQuery &&
      !reminderReference) ||
    (backendIntent === "REMOVE_TOPIC_WATCH" &&
      !safeBoundedString(interpretation.parameters.watchName, 80));
  const needsDestructiveClarification =
    lowConfidenceDestructive || missingDestructiveTarget;
  const destructiveClarification =
    backendIntent === "DELETE_DOCUMENT"
      ? "Which exact document should I delete? Please provide its document ID."
      : backendIntent === "CANCEL_REMINDER"
        ? "Which exact reminder should I cancel? Please provide the reminder number or title."
        : "Which exact topic watch should I remove?";
  return resolvedIntentSchema.parse({
    intent: backendIntent,
    confidence: interpretation.confidence,
    topic: backendTopic,
    category: backendCategory,
    timeWindow: null,
    storyReference: storyReference || itemNumber
      ? {
          itemNumber: Number.isInteger(itemNumber) ? Number(itemNumber) : null,
          allItems: interpretation.parameters.allItems === true,
          refersToPrevious: storyReference?.refersToPrevious ?? true,
        }
      : null,
    documentReference: documentReferenceMatch
      ? { documentId: documentReferenceMatch, query: null, refersToPrevious: false }
      : interpretation.contextReferences.some((reference) => reference.kind === "document")
        ? {
            documentId: null,
            query: safeBoundedString(interpretation.parameters.query, 120),
            refersToPrevious: true,
          }
        : null,
    reminderReference: reminderId || reminderPosition || reminderQuery || reminderReference
      ? {
          reminderId: reminderId,
          query: reminderQuery,
          position: Number.isInteger(reminderPosition) ? Number(reminderPosition) : null,
          refersToPrevious: reminderReference?.refersToPrevious ?? false,
        }
      : null,
    watchName: safeBoundedString(interpretation.parameters.watchName, 80),
    watchKeywords: Array.isArray(interpretation.parameters.watchKeywords)
      ? interpretation.parameters.watchKeywords
          .filter((value): value is string => typeof value === "string")
          .map((value) => safeBoundedString(value, 60))
          .filter((value): value is string => value !== null)
          .slice(0, 12)
      : null,
    stylePreferences: null,
    needsClarification:
      interpretation.requiresClarification ||
      needsDestructiveClarification,
    clarificationQuestion:
      needsDestructiveClarification
        ? destructiveClarification
        : clarificationQuestion,
    recommendedPlaybookId: backendPlaybook,
    reason: interpretation.reasoningSummary || fallbackReason,
    source: "llm",
  });
}
