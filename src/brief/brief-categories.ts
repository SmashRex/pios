export const BRIEF_CATEGORIES = [
  "AI",
  "Tech",
  "Security",
  "Quantum",
  "Nigeria",
  "Africa",
  "World",
  "Science",
  "Opportunities",
] as const;

export type BriefCategory = (typeof BRIEF_CATEGORIES)[number];