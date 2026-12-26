import type { Context } from "grammy";
import { AllModelsUnavailableError, askAiWithFallback } from "../ai/ask-ai-with-fallback.js";
import { classifyUserMessage, type MessageLabel } from "../ai/classify-user-message.js";
import { loadPrompt } from "../ai/load-prompt.js";
import { findWhatAReplyRefersTo } from "./find-what-a-reply-refers-to.js";
import { replyAndStore } from "./store.js";
import { describeNow } from "../current-date-and-time.js";
import { handleBriefReply } from "./handle-brief-reply.js";

// Features that do not exist yet. The bot says so instead of guessing.
const NOT_BUILT_YET: Partial<Record<MessageLabel["intent"], string>> = {
  schedule_question: "your schedule or reminders",
  save_item: "saving items",
  job_search: "job searches",
};

export async function handleTextMessage(ctx: Context) {
  const message = ctx.message;
  if (!message?.text || !ctx.chat) return;

  const repliedToId = message.reply_to_message?.message_id;
  const found = repliedToId ? await findWhatAReplyRefersTo(ctx.chat.id, repliedToId) : null;
  const repliedText = found?.repliedMessageText ?? message.reply_to_message?.text ?? null;
    // A reply to a brief: "link for 2" and "what is the second one about" use the stored items.
  if (repliedToId && found?.entity?.entityType === "brief") {
    const handled = await handleBriefReply(ctx, found.entity.entityId, message.text);
    if (handled) return;
  }
  await ctx.replyWithChatAction("typing").catch(() => {});

  try {
    const { label, modelId, promptVersion } = await classifyUserMessage({
      message: message.text,
      isReply: Boolean(repliedToId),
      repliedText,
    });
    console.log(
      `[chat] intent=${label.intent} complexity=${label.complexity} labeled by ${modelId} (classifier prompt v${promptVersion})`
    );

    const notBuilt = NOT_BUILT_YET[label.intent];
    if (notBuilt) {
      return replyAndStore(
        ctx,
        `I understood that as a request about ${notBuilt}, but I can't do that yet. That part isn't built.`
      );
    }

    const tier = label.complexity === "complex" && label.intent !== "greeting" ? "heavy" : "routine";

    const system = await loadPrompt("core-agent", {}, "system");
    const task = await loadPrompt("answer-chat-message", {
      current_time: describeNow(),
      message: message.text.slice(0, 2000),
      replied_text: repliedText ? repliedText.slice(0, 1500) : "none",
    });

    const answer = await askAiWithFallback({
      tier,
      task: "conversation",
      prompt: task.text,
      systemInstruction: system.text,
    });
    console.log(
      `[chat] answered by ${answer.modelId} in ${answer.latencyMs} ms (core-agent v${system.version}, answer prompt v${task.version})`
    );

    return replyAndStore(ctx, answer.text.slice(0, 3800));
  } catch (e) {
    if (e instanceof AllModelsUnavailableError) {
      return replyAndStore(ctx, "My AI models are busy or unavailable right now. Please try again in a few minutes.");
    }
    console.error("[chat] unexpected error:", (e as Error).message);
    return replyAndStore(ctx, "Something went wrong on my side, and I've logged it.");
  }
}