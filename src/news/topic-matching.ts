export function normalizeKeywords(values: string[]): string[] {
  const keywords = [...new Set(values.map((value) => value.trim().toLocaleLowerCase()).filter(Boolean))];
  if (keywords.length === 0 || keywords.length > 10) {
    throw new Error("A watcher needs between 1 and 10 keywords");
  }
  if (keywords.some((keyword) => keyword.length < 2 || keyword.length > 80)) {
    throw new Error("Each watcher keyword must be between 2 and 80 characters");
  }
  return keywords;
}

export function findMatchingKeywords(
  title: string,
  summary: string | null,
  keywords: string[]
): string[] {
  const text = `${title}\n${summary ?? ""}`.toLocaleLowerCase();
  return keywords.filter((keyword) => text.includes(keyword.toLocaleLowerCase()));
}
