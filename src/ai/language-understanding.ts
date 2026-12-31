import { z } from "zod";
import { BRIEF_CATEGORIES, type BriefCategory } from "../brief/brief-categories.js";
import { INTENT_IDS, resolvedIntentSchema, type ResolvedIntent } from "../intelligence/interaction/intent-contract.js";
import { askAiForValidJson } from "./ask-ai-for-valid-json.js";
import { loadPrompt } from "./load-prompt.js";
import { redactSensitiveText } from "../security/redact-error.js";
import {
  analyzeOperationalSafety,
  countDistinctDestructiveActionFamilies,
  hasMultiReminderTargets,
} from "../intelligence/interaction/intent-resolver.js";
import { hasCorruptedUuid, stripInvisibleUnicode } from "../intelligence/interaction/language-normalizer.js";

export const LANGUAGE_INTERPRETATION_SCHEMA_VERSION = "language-interpretation-v2";
export const LANGUAGE_PROMPT_VERSION = "2";

export const targetReferenceSchema = z.object({
  kind: z.enum(["story", "document", "reminder", "watch", "brief", "none"]),
  position: z.number().int().min(1).max(99).nullable().default(null),
  id: z.string().max(120).nullable().default(null),
  query: z.string().max(160).nullable().default(null),
  refersToPrevious: z.boolean().default(false),
});

export const excludedTargetSchema = z.object({
  kind: z.enum(["story", "document", "reminder", "watch", "brief", "none"]),
  position: z.number().int().min(1).max(99).nullable().default(null),
  id: z.string().max(120).nullable().default(null),
  query: z.string().max(160).nullable().default(null),
  label: z.string().max(160).nullable().default(null),
});

export const languageInterpretationSchema = z.object({
  originalText: z.string().min(1).max(4000),
  interpretedText: z.string().min(1).max(4000),
  normalizedText: z.string().min(1).max(4000),
  intent: z.enum(INTENT_IDS),
  requestedAction: z.string().max(120).nullable().default(null),
  isNegated: z.boolean().default(false),
  negatedAction: z.string().max(120).nullable().default(null),
  isExplanatoryQuestion: z.boolean().default(false),
  targets: z.array(targetReferenceSchema).max(10).default([]),
  excludedTargets: z.array(excludedTargetSchema).max(10).default([]),
  preservationNotes: z.array(z.string().max(240)).max(10).default([]),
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

type LanguageInterpretationParsed = z.infer<typeof languageInterpretationSchema>;
export type LanguageInterpretation = Omit<
  LanguageInterpretationParsed,
  | "requestedAction"
  | "isNegated"
  | "negatedAction"
  | "isExplanatoryQuestion"
  | "targets"
  | "excludedTargets"
  | "preservationNotes"
> &
  Partial<
    Pick<
      LanguageInterpretationParsed,
      | "requestedAction"
      | "isNegated"
      | "negatedAction"
      | "isExplanatoryQuestion"
      | "targets"
      | "excludedTargets"
      | "preservationNotes"
    >
  >;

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
    confidence: 0,
    needsClarification: true,
    clarificationQuestion: "I couldn't safely interpret that request. Please describe the exact action and target.",
    recommendedPlaybookId: "general-conversation",
    reason,
    source: "deterministic",
  });
}

export function arbitrateDestructiveInterpretations(params: {
  deterministic: ResolvedIntent | null;
  ai: ResolvedIntent;
  originalText: string;
  interpretationMeta?: Partial<
    Pick<
      LanguageInterpretation,
      "isNegated" | "isExplanatoryQuestion" | "communicativePurpose" | "requiresClarification"
    >
  >;
}): ResolvedIntent {
  const { deterministic, ai, originalText, interpretationMeta } = params;
  const aiDestructive = isDestructiveIntent(ai.intent);

  if (hasCorruptedUuid(originalText)) {
    return controlledInterpretationFallback(
      "Corrupted or obfuscated identifier detected; refusing to authorize destructive action"
    );
  }

  if (/^\/?confirm\b/i.test(stripInvisibleUnicode(originalText).trim())) {
    return controlledInterpretationFallback(
      "Invalid or malformed confirmation input cannot be converted into a destructive action"
    );
  }

  if (countDistinctDestructiveActionFamilies(originalText) >= 2) {
    return controlledInterpretationFallback(
      "Multiple distinct destructive actions requested; refusing to select one"
    );
  }

  const safety = analyzeOperationalSafety(originalText);
  if (safety.kind === "negated" || safety.kind === "explanatory" || safety.kind === "mixed_ambiguous") {
    return controlledInterpretationFallback(
      safety.reason ?? "Negated, explanatory, or mixed destructive scope; no destructive action authorized"
    );
  }

  if (
    aiDestructive &&
    interpretationMeta &&
    (interpretationMeta.isNegated === true ||
      interpretationMeta.isExplanatoryQuestion === true ||
      interpretationMeta.requiresClarification === true ||
      interpretationMeta.communicativePurpose === "ask_question" ||
      interpretationMeta.communicativePurpose === "clarify" ||
      interpretationMeta.communicativePurpose === "uncertain")
  ) {
    return controlledInterpretationFallback(
      "AI interpretation flagged negation, explanation, or uncertainty for a destructive intent"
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
      confidence: deterministic.confidence,
      needsClarification: true,
      clarificationQuestion:
        deterministic.clarificationQuestion ??
        "Please provide the exact destructive action and target.",
      reason: "Deterministic safety decision requires clarification",
      source: "deterministic",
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
    if (safety.kind === "scoped_exclusion" && safety.scopedTarget) {
      if (
        aiReminder.position === null ||
        aiReminder.position !== safety.scopedTarget.targetPosition ||
        safety.scopedTarget.excludedPositions.includes(aiReminder.position)
      ) {
        return controlledInterpretationFallback(
          "AI reminder target conflicts with scoped exclusion or targets a protected reminder"
        );
      }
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
}): Promise<{
  interpretation: LanguageInterpretation;
  modelId: string;
  provider?: string;
  keySlot?: string | null;
  costTier?: string;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number | null;
  promptVersion: number;
} | null> {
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
    return {
      interpretation: result.value,
      modelId: result.modelId,
      provider: result.provider,
      keySlot: result.keySlot,
      costTier: result.costTier,
      latencyMs: result.latencyMs,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      estimatedCostUsd: result.estimatedCostUsd,
      promptVersion: prompt.version,
    };
  } catch (error) {
    console.warn(
      "[language-understanding] AI interpretation unavailable:",
      error instanceof Error ? redactSensitiveText(error, { maxLength: 300 }) : "unknown provider error"
    );
    return null;
  }
}

export function interpretationToResolvedIntent(
  interpretation: LanguageInterpretation,
  fallbackReason: string
): ResolvedIntent {
  if (!interpretation || typeof interpretation !== "object") {
    return controlledInterpretationFallback("Malformed AI interpretation object");
  }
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
  if (
    !interpretation.parameters ||
    typeof interpretation.parameters !== "object" ||
    Array.isArray(interpretation.parameters)
  ) {
    return controlledInterpretationFallback("Malformed AI parameters object");
  }
  let serializedParametersLength = 0;
  try {
    serializedParametersLength = JSON.stringify(interpretation.parameters).length;
  } catch {
    return controlledInterpretationFallback("Non-serializable AI parameter payload");
  }
  if (serializedParametersLength > 12_000) {
    return controlledInterpretationFallback(
      "AI parameter payload is too large"
    );
  }
  if (!Array.isArray(interpretation.contextReferences)) {
    return controlledInterpretationFallback("Malformed AI contextReferences field");
  }
  const safety = analyzeOperationalSafety(interpretation.originalText);
  if (safety.kind === "negated" || safety.kind === "explanatory" || safety.kind === "mixed_ambiguous") {
    return resolvedIntentSchema.parse({
      intent: "GENERAL_CONVERSATION",
      confidence: safety.kind === "mixed_ambiguous" ? 0 : 1,
      needsClarification: safety.kind === "mixed_ambiguous",
      clarificationQuestion:
        safety.kind === "mixed_ambiguous"
          ? safety.clarificationQuestion ??
            "Please clarify the single exact item you want to act on, or confirm that no action should be taken."
          : null,
      recommendedPlaybookId: "general-conversation",
      reason: safety.reason ?? "Negated, explanatory, or mixed destructive scope; no destructive action authorized",
      source: "deterministic",
    });
  }
  // Honor structured AI v2 semantic negation, explanatory, and conflicting target fields
  if (interpretation.isExplanatoryQuestion === true && isDestructiveIntent(interpretation.intent)) {
    return controlledInterpretationFallback(
      "AI flagged message as an explanatory question; no destructive action authorized"
    );
  }
  if (
    interpretation.isNegated === true &&
    isDestructiveIntent(interpretation.intent) &&
    (!Array.isArray(interpretation.excludedTargets) || interpretation.excludedTargets.length === 0)
  ) {
    return controlledInterpretationFallback(
      "AI flagged destructive intent as negated without a separate non-excluded target"
    );
  }
  if (
    isDestructiveIntent(interpretation.intent) &&
    Array.isArray(interpretation.targets) &&
    interpretation.targets.length > 1
  ) {
    return resolvedIntentSchema.parse({
      intent: interpretation.intent,
      confidence: interpretation.confidence,
      needsClarification: true,
      clarificationQuestion:
        "I found more than one target in that request. Please specify the single exact item you want to act on.",
      recommendedPlaybookId: interpretation.suggestedPlaybook ?? null,
      reason: "Multiple destructive targets detected in structured AI interpretation",
      source: "llm",
    });
  }
  if (
    isDestructiveIntent(interpretation.intent) &&
    Array.isArray(interpretation.targets) &&
    Array.isArray(interpretation.excludedTargets) &&
    interpretation.targets.length === 1 &&
    interpretation.excludedTargets.length > 0
  ) {
    const t = interpretation.targets[0]!;
    const conflict = interpretation.excludedTargets.some(
      (ex) =>
        ex.kind === t.kind &&
        ((t.position !== null && ex.position !== null && t.position === ex.position) ||
          (t.id !== null && ex.id !== null && t.id === ex.id))
    );
    if (conflict) {
      return controlledInterpretationFallback(
        "Structured AI interpretation shows target overlapping with an excluded/protected target"
      );
    }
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
  const docTarget = Array.isArray(interpretation.targets)
    ? interpretation.targets.find((t) => t.kind === "document")
    : undefined;
  const docContextRef = interpretation.contextReferences.find((reference) => reference.kind === "document");
  const documentReferenceMatch =
    safeUuid(
      interpretation.parameters.documentId ??
      interpretation.parameters.documentID ??
      docTarget?.id
    );
  const documentSectionQuery = safeBoundedString(
    interpretation.parameters.sectionQuery ??
    interpretation.parameters.section,
    120
  );
  const documentPosition =
    typeof interpretation.parameters.documentPosition === "number" &&
    Number.isInteger(interpretation.parameters.documentPosition) &&
    interpretation.parameters.documentPosition >= 1 &&
    interpretation.parameters.documentPosition <= 20
      ? interpretation.parameters.documentPosition
      : docTarget?.position !== null &&
        docTarget?.position !== undefined &&
        docTarget.position <= 20
          ? docTarget.position
          : docContextRef?.position !== null &&
            docContextRef?.position !== undefined &&
            docContextRef.position <= 20
              ? docContextRef.position
              : null;
  const documentQuery = safeBoundedString(
    interpretation.parameters.query ??
    interpretation.parameters.documentQuery ??
    docTarget?.query,
    120
  );
  const documentRefersToPrevious = Boolean(
    docContextRef?.refersToPrevious || docTarget?.refersToPrevious || docContextRef
  );
  const reminderTarget = Array.isArray(interpretation.targets)
    ? interpretation.targets.find((t) => t.kind === "reminder")
    : undefined;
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
          : reminderTarget?.position !== null &&
            reminderTarget?.position !== undefined &&
            reminderTarget.position <= 50
              ? reminderTarget.position
              : null;
  const reminderId =
    safeUuid(interpretation.parameters.reminderId ?? reminderTarget?.id);
  const reminderQuery =
    safeBoundedString(
      interpretation.parameters.reminderQuery ??
      interpretation.parameters.query ??
      reminderTarget?.query,
      160
    );
  const corruptedUuidInInput = hasCorruptedUuid(interpretation.originalText);
  const multiReminderInInput =
    safety.kind !== "scoped_exclusion" &&
    (backendIntent === "CANCEL_REMINDER" ||
      backendIntent === "COMPLETE_REMINDER" ||
      backendIntent === "UPDATE_REMINDER") &&
    hasMultiReminderTargets(interpretation.originalText);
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
    lowConfidenceDestructive ||
    missingDestructiveTarget ||
    multiReminderInInput ||
    (destructiveIntent && corruptedUuidInInput);
  const destructiveClarification =
    destructiveIntent && corruptedUuidInInput
      ? "That identifier appears to contain formatting artifacts or invalid characters. Please paste the exact clean UUID or choose a single item."
      : multiReminderInInput
        ? "I found multiple reminders or a plural target in that request. Please specify the single exact reminder (number, title, or ID) you want to act on."
        : backendIntent === "DELETE_DOCUMENT"
          ? "Which exact document should I delete? Please provide its document ID."
          : backendIntent === "CANCEL_REMINDER"
            ? "Which exact reminder should I cancel? Please provide the reminder number or title."
            : "Which exact topic watch should I remove?";
  const parsedIntent = resolvedIntentSchema.safeParse({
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
      ? {
          documentId: documentReferenceMatch,
          query: null,
          position: documentPosition,
          sectionQuery: documentSectionQuery,
          refersToPrevious: false,
        }
      : (docContextRef || docTarget || documentQuery || documentPosition || documentSectionQuery)
        ? {
            documentId: null,
            query: documentQuery,
            position: documentPosition,
            sectionQuery: documentSectionQuery,
            refersToPrevious: documentRefersToPrevious,
          }
        : null,
    reminderReference:
      !multiReminderInInput &&
      (reminderId || reminderPosition || reminderQuery || reminderReference)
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
      Boolean(interpretation.requiresClarification) ||
      needsDestructiveClarification,
    clarificationQuestion:
      needsDestructiveClarification
        ? destructiveClarification
        : clarificationQuestion,
    recommendedPlaybookId: backendPlaybook,
    reason: interpretation.reasoningSummary || fallbackReason,
    source: "llm",
  });
  if (!parsedIntent.success) {
    return controlledInterpretationFallback(
      "AI interpretation produced malformed intent parameters"
    );
  }
  return parsedIntent.data;
}
