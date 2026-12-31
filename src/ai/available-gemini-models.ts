import type { AiTask } from "./ai-provider.js";

export type ModelTier = "routine" | "heavy";

export type GeminiModel = {
  id: string;
  tier: ModelTier;
  requestsPerMinute: number;
  requestsPerDay: number;
};

// LEGACY COMPATIBILITY MODULE:
// Authoritative multi-provider catalogue and fallback routing live in src/ai/model-registry.ts
// (MODEL_REGISTRY + getOrchestratedCandidates). This Gemini-only list is retained for legacy
// unit tests and task-routing checks; gemini-3.5-flash is catalogue-only until pricing and
// quota consistency are verified.
//
// Limits below were read from the owner's AI Studio account on 2026-10-12 and
// augmented with live /v1beta/models entries verified on 2026-12-28.
// Google can change limits, so recheck now and then.
export const GEMINI_MODELS: GeminiModel[] = [
  { id: "gemini-3.5-flash-lite", tier: "routine", requestsPerMinute: 15, requestsPerDay: 500 },
  { id: "gemini-3.1-flash-lite", tier: "routine", requestsPerMinute: 15, requestsPerDay: 500 },
  { id: "gemini-3.5-flash", tier: "routine", requestsPerMinute: 10, requestsPerDay: 250 },
  { id: "gemini-helium", tier: "routine", requestsPerMinute: 10, requestsPerDay: 250 },
  { id: "gemini-3.8-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
  { id: "gemini-3.6-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
  { id: "gemini-4-hydrogen", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 50 },
];

const MODEL_ORDER: Record<ModelTier, string[]> = {
  routine: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  // Heavy work falls back to the Lite models when all heavy models are used up.
  heavy: [
    "gemini-3.6-flash",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
  ],
};

const TASK_MODEL_PREFERENCES: Record<AiTask, Record<ModelTier, string[]>> = {
  classification: {
    routine: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    heavy: ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  },
  conversation: {
    routine: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    heavy: ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  },
  brief_selection: {
    routine: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    heavy: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  },
  article_explanation: {
    routine: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    heavy: ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  },
  document_analysis: {
    routine: [],
    heavy: ["gemini-3.8-flash", "gemini-3.6-flash"],
  },
  research_synthesis: {
    routine: [],
    heavy: ["gemini-3.8-flash", "gemini-3.6-flash"],
  },
  structured_extraction: {
    routine: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    heavy: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  },
};

// The models to try for a job, best first.
export function getModelsToTry(
  tier: ModelTier,
  task?: AiTask
): GeminiModel[] {
  const tierOrder = MODEL_ORDER[tier];
  const preferredOrder = task
    ? TASK_MODEL_PREFERENCES[task][tier].filter((id) => tierOrder.includes(id))
    : tierOrder;
  if (task && preferredOrder.length === 0) return [];
  const taskHasStrictModels = task === "document_analysis" || task === "research_synthesis";
  const orderedIds = task && !taskHasStrictModels
    ? [...preferredOrder, ...tierOrder.filter((id) => !preferredOrder.includes(id))]
    : preferredOrder;
  return orderedIds.map((id) => {
    const model = GEMINI_MODELS.find((m) => m.id === id);
    if (!model) throw new Error(`Model ${id} is not in GEMINI_MODELS`);
    return model;
  });
}

// Google resets daily request limits at midnight Pacific time.
// This returns today's date in Pacific time, like "2026-10-12".
export function currentQuotaDay(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}