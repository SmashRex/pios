import { askAiWithFallback } from "../ai/ask-ai-with-fallback.js";
import { loadPrompt } from "../ai/load-prompt.js";
import { describeNow, formatOwnerDateTime } from "../current-date-and-time.js";
import { readStoryPage } from "../news/read-story-page.js";
import type { BriefItemDetails } from "./load-brief-items.js";

const TRUST_LABELS: Record<number, string> = {
  1: "official source",
  2: "reputable press",
  3: "community source",
};

const clean = (text: string) => text.replaceAll("STORY>>>", "").replace(/\s+/g, " ").trim();

// Explains one stored brief item. It reads the story's page when it can,
// and otherwise explains from the saved headline and summary only.
export async function explainBriefItem(item: BriefItemDetails) {
  const page = await readStoryPage(item.url);
  const pageText = page.ok ? page.text.replaceAll("STORY>>>", "") : "none";

  const system = await loadPrompt("core-agent", {}, "system");
  const task = await loadPrompt("explain-brief-item", {
    current_time: describeNow(),
    title: clean(item.title),
    source: clean(item.source),
    trust: item.trustTier ? (TRUST_LABELS[item.trustTier] ?? "unrated source") : "unrated source",
    published: item.publishedAt ? formatOwnerDateTime(item.publishedAt) : "unknown",
    summary: item.summary ? clean(item.summary) : "none",
    why: item.why ? clean(item.why) : "none",
    page_text: pageText,
  });

  const answer = await askAiWithFallback({
    tier: page.ok ? "heavy" : "routine",
    task: "article_explanation",
    prompt: task.text,
    systemInstruction: system.text,
  });

  return {
    text: answer.text.slice(0, 3800),
    modelId: answer.modelId,
    promptVersion: task.version,
    usedPage: page.ok,
    pageNote: page.ok
      ? `page read (${page.text.length} chars${page.truncated ? ", cut" : ""})`
      : `page not used: ${page.reason}`,
  };
}