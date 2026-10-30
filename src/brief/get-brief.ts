import { buildBrief } from "./build-brief.js";
import { findStoriesForBrief } from "./find-stories-for-brief.js";
import { BRIEF_REUSE_HOURS, findRecentBrief, saveBrief } from "./save-and-reuse-briefs.js";

export type BriefResult = {
  text: string | null; // null means nothing worth sending
  briefId: string | null;
  note: string; // for the log
};

// Reuses a recent brief (no AI call), or builds and saves a new one.
// A custom time window (not 24 hours) always builds a fresh brief.
export async function getBrief(
  options: { hours?: number; now?: Date } = {}
): Promise<BriefResult> {
  const now = options.now ?? new Date();
  const hours = options.hours ?? 24;
  const isDaily = hours === 24;

  const stories = await findStoriesForBrief({ hours, now });

  if (isDaily) {
    const recent = await findRecentBrief(now);
    if (recent?.messageText) {
      return {
        text: recent.messageText,
        briefId: recent.id,
        note: `reused a brief built less than ${BRIEF_REUSE_HOURS} hours ago`,
      };
    }
    if (recent && stories.length <= recent.storiesOffered) {
      return { text: null, briefId: null, note: "reused an empty brief: no new stories since then" };
    }
  }

  // No stories means no AI call is made, so there is nothing worth saving.
  if (stories.length === 0) {
    return { text: null, briefId: null, note: "no stories to choose from" };
  }

  const built = await buildBrief(stories, now, hours);
  const briefId = await saveBrief({
    messageText: built.text ?? "",
    storiesOffered: built.storyCount,
    modelId: built.modelId,
    promptVersion: built.promptVersion,
    picks: built.picks,
    kind: isDaily ? "daily" : "custom",
  });

  return {
    text: built.text,
    briefId,
    note: `built a new ${isDaily ? "daily" : `${hours}-hour`} brief: ${built.picks.length} of ${built.storyCount} stories picked by ${built.modelId}`,
  };
}