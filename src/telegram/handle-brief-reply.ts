import type { Context } from "grammy";
import { AllModelsUnavailableError } from "../ai/ask-ai-with-fallback.js";
import { explainBriefItem } from "../brief/explain-brief-item.js";
import { loadBriefItems } from "../brief/load-brief-items.js";
import { parseBriefReply } from "../brief/parse-brief-reply.js";
import { replyAndStore } from "./store.js";

// Handles a reply to a brief message. Returns false when it cannot tell what the owner wants,
// so the normal chat path takes over.
export async function handleBriefReply(ctx: Context, briefId: string, text: string): Promise<boolean> {
  const items = await loadBriefItems(briefId);
  if (items.length === 0) return false;

  const request = parseBriefReply(text, items.length);
  if (!request) return false;

  if (request.action === "link") {
    if (request.itemNumber !== null) {
      const item = items[request.itemNumber - 1];
      if (!item) return false;
      console.log(`[brief reply] link for item ${item.position} (no AI call)`);
      await replyAndStore(ctx, `${item.title}\n${item.url}`);
      return true;
    }

    console.log("[brief reply] all links (no AI call)");
    const list = items.map((i) => `${i.position}. ${i.title}\n${i.url}`).join("\n\n");
    await replyAndStore(ctx, list.slice(0, 3800), { disableLinkPreview: true });
    return true;
  }

  const item = items[request.itemNumber - 1];
  if (!item) return false;

  await ctx.replyWithChatAction("typing").catch(() => {});
  try {
    const explained = await explainBriefItem(item);
        console.log(
         `[brief reply] explained item ${item.position} with ${explained.modelId} (prompt v${explained.promptVersion}, ${explained.pageNote})`
    );
    // When the page could not be read, our code adds the link, so the model never handles links.
    const reply = explained.usedPage
      ? explained.text
      : `${explained.text}\n\nRead the full story: ${item.url}`;
    await replyAndStore(ctx, reply.slice(0, 4000));
  } catch (e) {
    if (e instanceof AllModelsUnavailableError) {
      await replyAndStore(ctx, "My AI models are busy or unavailable right now. Please try again in a few minutes.");
    } else {
      console.error("[brief reply] failed:", (e as Error).message);
      await replyAndStore(ctx, "Something went wrong on my side, and I've logged it.");
    }
  }
  return true;
}