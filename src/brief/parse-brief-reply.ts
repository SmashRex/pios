export type BriefReplyRequest =
  | { action: "link"; itemNumber: number | null } // null means "all the links"
  | { action: "explain"; itemNumber: number };

const ORDINALS: Record<string, number> = {
  first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3,
  fourth: 4, "4th": 4, fifth: 5, "5th": 5,
};
const SPELLED: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

const LINK_PATTERN = /\b(links?|urls?)\b|where can i read/i;

// Item numbers mentioned in the text, ignoring numbers outside the brief ("14 Oct").
function findItemNumbers(text: string, itemCount: number): number[] {
  const found = new Set<number>();
  const lower = text.toLowerCase();

  for (const match of lower.matchAll(/\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\b/g)) {
    found.add(ORDINALS[match[1]!]!);
  }
  for (const match of lower.matchAll(/\b(?:number|item|story|no\.?)\s*(one|two|three|four|five)\b/g)) {
    found.add(SPELLED[match[1]!]!);
  }
  for (const match of lower.matchAll(/(?:^|[\s#(])(\d{1,2})(?=$|[\s.,!?)])/g)) {
    found.add(Number(match[1]));
  }
  if (/\blast (one|story|item)\b/.test(lower)) found.add(itemCount);

  return [...found].filter((n) => n >= 1 && n <= itemCount);
}

// Returns null when the message does not clearly point at one item or ask for links.
export function parseBriefReply(text: string, itemCount: number): BriefReplyRequest | null {
  const numbers = findItemNumbers(text, itemCount);
  const itemNumber = numbers.length === 1 ? numbers[0]! : null;

  if (LINK_PATTERN.test(text)) return { action: "link", itemNumber };
  if (itemNumber !== null) return { action: "explain", itemNumber };
  return null;
}