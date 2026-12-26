import { formatOwnerDate } from "../current-date-and-time.js";
import type { BriefCategory } from "./brief-categories.js";
import type { BriefCandidate } from "./find-stories-for-brief.js";

export type BriefPick = { story: BriefCandidate; category: BriefCategory; line: string };

// Change an emoji here and every future brief uses it.
export const CATEGORY_EMOJI: Record<BriefCategory, string> = {
  AI: "🤖",
  Tech: "💻",
  Security: "🔐",
  Quantum: "⚛️",
  Nigeria: "🇳🇬",
  Africa: "🌍",
  World: "🌐",
  Science: "🔬",
  Opportunities: "🎯",
};

// Builds the brief as plain text, one numbered line per story and no links.
// Returns null when nothing was picked.
export function formatBriefMessage(
  picks: BriefPick[],
  now: Date = new Date(),
  hours: number = 24
): string | null {
  if (picks.length === 0) return null;

  const title =
    hours === 24
      ? `**🌍 Morning Brief · ${formatOwnerDate(now)}**`
      : `**🌍 News Brief · ${formatOwnerDate(now)} (last ${hours} hours)**`;

  const lines = [title, ""];
  picks.forEach((pick, index) => {
    lines.push(`${index + 1}. ${CATEGORY_EMOJI[pick.category]} **${pick.category}:** ${pick.line}`);
  });
  lines.push(
    "",
    "Each line summarizes the story's title and short summary from its stored feed.",
    "💡 Reply with a number (e.g. \"explain 3\") or ask for its link (e.g. \"link for 2\")."
  );

  return lines.join("\n").slice(0, 4000);
}