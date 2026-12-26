import { z } from "zod";
import { askAiForValidJson } from "../ai/ask-ai-for-valid-json.js";
import { loadPrompt } from "../ai/load-prompt.js";
import { BRIEF_CATEGORIES, type BriefCategory } from "./brief-categories.js";
import type { BriefCandidate } from "./find-stories-for-brief.js";
import { OWNER_INTERESTS } from "./owner-interests.js";

export const MAX_STORIES_IN_BRIEF = 7;

const picksSchema = z.object({
  picks: z
    .array(
      z.object({
        id: z.number().int().min(1),
        category: z.enum(BRIEF_CATEGORIES),
        line: z.string().min(1).max(200),
      })
    )
    .max(MAX_STORIES_IN_BRIEF),
});

export type StoryPick = { id: number; category: BriefCategory; line: string };

// Checks the AI's answer. Returns null if it is invalid, or an empty list if it picked nothing.
export function parseStoryPicks(text: string, storyCount: number): StoryPick[] | null {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }

  const result = picksSchema.safeParse(data);
  if (!result.success) return null;

  const ids = result.data.picks.map((p) => p.id);
  if (ids.some((id) => id > storyCount)) return null;
  if (new Set(ids).size !== ids.length) return null;
  return result.data.picks;
}

const TRUST_LABELS = ["unknown", "official", "reputable press", "community", "unknown"];

function describeStories(stories: BriefCandidate[]): string {
  const clean = (text: string) =>
    text.replaceAll("STORIES>>>", "").replace(/\s+/g, " ").trim();

  return stories
    .map(
      (s, i) =>
        `[${i + 1}] ${clean(s.source)} (${TRUST_LABELS[s.trustTier] ?? "unknown"}) | published ${s.publishedAt
          .toISOString()
          .slice(0, 16)}Z | title: ${clean(s.title)} | summary: ${clean((s.summary ?? "none").slice(0, 200))}`
    )
    .join("\n");
}

export async function chooseStoriesForBrief(stories: BriefCandidate[]) {
  if (stories.length === 0) {
    return { picks: [], modelId: null, promptVersion: null, tier: null };
  }

  const prompt = await loadPrompt("choose-brief-stories", {
    interests: OWNER_INTERESTS,
    stories: describeStories(stories),
  });

  const { value, modelId, tier } = await askAiForValidJson({
    prompt: prompt.text,
    task: "brief_selection",
    parse: (text) => parseStoryPicks(text, stories.length),
    tiers: ["heavy", "routine"],
  });

  const picks = value.flatMap((p) => {
    const story = stories[p.id - 1];
    return story ? [{ story, category: p.category, line: p.line }] : [];
  });

  return { picks, modelId, promptVersion: prompt.version, tier };
}