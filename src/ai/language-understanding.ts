import { z } from "zod";
import { BRIEF_CATEGORIES, type BriefCategory } from "../brief/brief-categories.js";
import { INTENT_IDS, resolvedIntentSchema, type ResolvedIntent } from "../intelligence/interaction/intent-contract.js";
import { askAiForValidJson } from "./ask-ai-for-valid-json.js";
import { loadPrompt } from "./load-prompt.js";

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

function parseJson(text: string): LanguageInterpretation | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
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
    documentReference: null,
    reminderReference: null,
    watchName: typeof interpretation.parameters.watchName === "string" ? interpretation.parameters.watchName : null,
    watchKeywords: Array.isArray(interpretation.parameters.watchKeywords)
      ? interpretation.parameters.watchKeywords.filter((value): value is string => typeof value === "string").slice(0, 12)
      : null,
    stylePreferences: null,
    needsClarification: interpretation.requiresClarification,
    clarificationQuestion,
    recommendedPlaybookId: backendPlaybook,
    reason: interpretation.reasoningSummary || fallbackReason,
    source: "llm",
  });
}
