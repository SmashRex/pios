import { chooseStoriesForBrief } from "./choose-stories-for-brief.js";
import type { BriefCandidate } from "./find-stories-for-brief.js";
import { formatBriefMessage } from "./format-brief-message.js";

// Lets the AI choose from the given stories, and builds the message text.
export async function buildBrief(
  stories: BriefCandidate[],
  now: Date = new Date(),
  hours: number = 24
) {
  const chosen = await chooseStoriesForBrief(stories);

  return {
    text: formatBriefMessage(chosen.picks, now, hours),
    storyCount: stories.length,
    picks: chosen.picks,
    modelId: chosen.modelId,
    promptVersion: chosen.promptVersion,
  };
}