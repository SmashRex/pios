import type { Context } from "grammy";
import { AllModelsUnavailableError } from "../ai/ask-ai-with-fallback.js";
import { explainBriefItem } from "../brief/explain-brief-item.js";
import { loadBriefItems } from "../brief/load-brief-items.js";
import { parseBriefReply } from "../brief/parse-brief-reply.js";
import {
  briefItemToContextItem,
  defaultContextStore,
} from "../intelligence/interaction/context-resolver.js";
import {
  formatAllStoryLinksResponse,
  formatStoryExplanationResponse,
  formatStoryLinkResponse,
} from "../intelligence/interaction/response-formatter.js";
import { replyAndStore } from "./store.js";
import { redactSensitiveText } from "../security/redact-error.js";

const FOLLOW_UP_RE =
  /\b(talk\s+more|tell\s+me\s+more|explain\s+(?:this|that|it|further)|continue|go\s+deeper|elaborate|more\s+about\s+(?:this|that|it))\b/i;

// Legacy helper retained for compatibility. Updates active story context ONLY after
// resolution/explanation succeeds, and uses the shared formatted response helpers.
export async function handleBriefReply(ctx: Context, briefId: string, text: string): Promise<boolean> {
  const items = await loadBriefItems(briefId);
  if (items.length === 0) return false;

  const chatId = ctx.chat?.id ?? null;
  let request = parseBriefReply(text, items.length);

  if (!request && chatId && FOLLOW_UP_RE.test(text)) {
    const saved = await defaultContextStore.get(chatId);
    if (saved?.lastBriefId === briefId && saved.lastStoryPosition) {
      request = { action: "explain", itemNumber: saved.lastStoryPosition };
    }
  }

  if (!request) return false;

  if (request.action === "link") {
    if (request.itemNumber !== null) {
      const item = items[request.itemNumber - 1];
      if (!item) return false;
      console.log(`[brief reply] link for item ${item.position} (no AI call)`);
      const sent = await replyAndStore(ctx, formatStoryLinkResponse(item));
      if (chatId && /^https?:\/\//i.test(item.url)) {
        await defaultContextStore.upsert(chatId, {
          lastBriefId: briefId,
          lastStoryPosition: item.position,
          lastStoryNewsItemId: item.newsItemId ?? null,
          lastStoryTitle: item.title,
          lastStoryUrl: item.url,
        }).catch(() => {});
        if (defaultContextStore.saveMessageContext && sent?.chat?.id && sent?.message_id) {
          await defaultContextStore.saveMessageContext({
            chatId: sent.chat.id,
            messageId: sent.message_id,
            replyToMessageId: ctx.message?.message_id ?? null,
            contextType: "link_response",
            query: item.title,
            briefId,
            items: [briefItemToContextItem(item)],
          }).catch(() => {});
        }
      }
      return true;
    }

    console.log("[brief reply] all links (no AI call)");
    await replyAndStore(ctx, formatAllStoryLinksResponse(items), { disableLinkPreview: true });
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
    const reply = formatStoryExplanationResponse({
      item,
      explanationText: explained.text,
      usedPage: explained.usedPage,
    });
    const sent = await replyAndStore(ctx, reply);
    if (chatId) {
      await defaultContextStore.upsert(chatId, {
        lastBriefId: briefId,
        lastStoryPosition: item.position,
        lastStoryNewsItemId: item.newsItemId ?? null,
        lastStoryTitle: item.title,
        lastStoryUrl: item.url,
      }).catch(() => {});
      if (defaultContextStore.saveMessageContext && sent?.chat?.id && sent?.message_id) {
        await defaultContextStore.saveMessageContext({
          chatId: sent.chat.id,
          messageId: sent.message_id,
          replyToMessageId: ctx.message?.message_id ?? null,
          contextType: "story_explanation",
          query: item.title,
          briefId,
          items: [briefItemToContextItem(item)],
        }).catch(() => {});
      }
    }
  } catch (e) {
    if (e instanceof AllModelsUnavailableError) {
      await replyAndStore(ctx, "My AI models are busy or unavailable right now. Please try again in a few minutes.");
    } else {
      console.error("[brief reply] failed:", redactSensitiveText(e));
      await replyAndStore(ctx, "Something went wrong on my side, and I've logged it.");
    }
  }
  return true;
}