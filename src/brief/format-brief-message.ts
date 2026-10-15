import { formatOwnerDate, formatOwnerDateTime } from "../current-date-and-time.js";
import type { BriefCandidate } from "./find-stories-for-brief.js";

export type BriefPick = { story: BriefCandidate; why: string };

const TRUST_LABELS: Record<number, string> = {
  1: "official source",
  2: "reputable press",
  3: "community source",
};

// Builds the brief as plain text. Returns null when nothing was picked.
export function formatBriefMessage(picks: BriefPick[], now: Date = new Date()): string | null {
  if (picks.length === 0) return null;

  const lines = [`Morning brief for ${formatOwnerDate(now)}`, ""];

  picks.forEach((pick, index) => {
    const { story } = pick;
    lines.push(`${index + 1}. ${story.title}`);
    lines.push(
      `Source: ${story.source} (${TRUST_LABELS[story.trustTier] ?? "unrated source"}), published ${formatOwnerDateTime(story.publishedAt)}`
    );
    lines.push(story.url);
    lines.push(`Why it may matter to you: ${pick.why}`);
    lines.push("");
  });

  lines.push(
    "Titles, sources, dates and links come from the feeds. \"Why it may matter\" is the AI's analysis, not a fact from the story."
  );

  return lines.join("\n").slice(0, 4000);
}