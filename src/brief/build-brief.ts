import { chooseStoriesForBrief } from "./choose-stories-for-brief.js";
import { findStoriesForBrief } from "./find-stories-for-brief.js";
import { formatBriefMessage } from "./format-brief-message.js";

// Finds the stories, lets the AI choose, and builds the message text.
export async function buildBrief(now: Date = new Date()) {
  const stories = await findStoriesForBrief({ now });
  const chosen = await chooseStoriesForBrief(stories);

  return {
    text: formatBriefMessage(chosen.picks, now),
    storyCount: stories.length,
    picked: chosen.picks.length,
    modelId: chosen.modelId,
  };
}