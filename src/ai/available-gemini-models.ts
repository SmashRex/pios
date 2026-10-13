export type ModelTier = "routine" | "heavy";

export type GeminiModel = {
  id: string;
  tier: ModelTier;
  requestsPerMinute: number;
  requestsPerDay: number;
};

// Limits below were read from the owner's AI Studio account on 2026-10-12.
// Google can change them, so recheck now and then.
export const GEMINI_MODELS: GeminiModel[] = [
  { id: "gemini-3.5-flash-lite", tier: "routine", requestsPerMinute: 15, requestsPerDay: 500 },
  { id: "gemini-3.1-flash-lite", tier: "routine", requestsPerMinute: 15, requestsPerDay: 500 },
  { id: "gemini-2.5-flash-lite", tier: "routine", requestsPerMinute: 10, requestsPerDay: 20 },
  { id: "gemini-3.8-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
  { id: "gemini-3.7-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
  { id: "gemini-3.6-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
  { id: "gemini-2.5-flash", tier: "heavy", requestsPerMinute: 5, requestsPerDay: 20 },
];

const MODEL_ORDER: Record<ModelTier, string[]> = {
  routine: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"],
  // Heavy work falls back to the Lite models when all heavy models are used up.
  heavy: [
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-2.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
  ],
};

// The models to try for a job, best first.
export function getModelsToTry(tier: ModelTier): GeminiModel[] {
  return MODEL_ORDER[tier].map((id) => {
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