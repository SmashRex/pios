import type { Context } from "grammy";
import { defaultContextStore } from "../intelligence/interaction/context-resolver.js";
import { handleConversationMessage } from "../intelligence/interaction/conversation-service.js";
import { updatePlaybookDeliveryStatus } from "../intelligence/playbooks/executor.js";
import { findWhatAReplyRefersTo } from "./find-what-a-reply-refers-to.js";
import { linkMessageToEntity } from "./message-entity-links.js";
import { replyAndStore, TelegramDeliveryError } from "./store.js";
import { redactSensitiveText } from "../security/redact-error.js";

export type HandleTextMessageDeps = {
  findWhatAReplyRefersTo: typeof findWhatAReplyRefersTo;
  handleConversationMessage: typeof handleConversationMessage;
  replyAndStore: typeof replyAndStore;
  linkMessageToEntity: typeof linkMessageToEntity;
  updatePlaybookDeliveryStatus: typeof updatePlaybookDeliveryStatus;
  contextStore: Pick<typeof defaultContextStore, "saveMessageContext" | "upsert">;
};

const defaultDeps: HandleTextMessageDeps = {
  findWhatAReplyRefersTo,
  handleConversationMessage,
  replyAndStore,
  linkMessageToEntity,
  updatePlaybookDeliveryStatus,
  contextStore: defaultContextStore,
};

export async function handleTextMessage(
  ctx: Context,
  overrides: Partial<HandleTextMessageDeps> = {}
) {
  const deps: HandleTextMessageDeps = { ...defaultDeps, ...overrides };
  const message = ctx.message;
  if (!message?.text || !ctx.chat) return;

  const repliedToId = message.reply_to_message?.message_id ?? null;
  const found = repliedToId ? await deps.findWhatAReplyRefersTo(ctx.chat.id, repliedToId) : null;
  const repliedText = found?.repliedMessageText ?? message.reply_to_message?.text ?? null;

  await ctx.replyWithChatAction?.("typing")?.catch(() => {});

  const slashConfirmMatch =
    /^\/confirm(?:@[a-zA-Z0-9_]{1,64})?\s+([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.exec(
      message.text.trim()
    );
  const conversationText = slashConfirmMatch
    ? `CONFIRM ${slashConfirmMatch[1]}`
    : message.text;

  const result = await deps.handleConversationMessage({
    chatId: ctx.chat.id,
    messageId: message.message_id,
    updateId: ctx.update?.update_id ?? null,
    text: conversationText,
    repliedToMessageId: repliedToId,
    repliedEntity: found?.entity ?? null,
    repliedMessageContext: found?.messageContext ?? null,
    repliedText,
  });

  console.log(
    `[orchestrator] update=${ctx.update?.update_id ?? "unknown"} chat=${ctx.chat.id} message=${message.message_id} intent=${result.intent.intent} (${result.intent.source}) playbook=${result.playbookId ?? "none"}:${result.playbookStatus} execution=${result.execution?.status ?? "none"}`
  );

  let sent: Awaited<ReturnType<typeof replyAndStore>> | undefined;
  try {
    sent = await deps.replyAndStore(ctx, result.text, {
      disableLinkPreview: result.disableLinkPreview,
    });
  } catch (err) {
    const isDeliveryFailure = err instanceof TelegramDeliveryError;
    const errorMsg = isDeliveryFailure
      ? `Telegram delivery failed: ${redactSensitiveText(err)}`
      : `Outgoing persistence or Telegram delivery failed: ${err instanceof Error ? redactSensitiveText(err) : "unknown error"}`;
    if (result.execution?.id) {
      await deps.updatePlaybookDeliveryStatus(result.execution.id, {
        deliveryStatus: "failed",
        error: errorMsg.slice(0, 300),
      });
    }
    throw err;
  }

  if (result.execution?.id) {
    await deps.updatePlaybookDeliveryStatus(result.execution.id, {
      deliveryStatus: sent?.message_id ? "delivered" : "unknown",
      error: sent?.message_id ? null : "Telegram send returned without confirmed message_id",
    });
  }

  if (sent?.chat?.id && sent?.message_id) {
    if (result.linkBriefId) {
      await deps
        .linkMessageToEntity({
          chatId: sent.chat.id,
          messageId: sent.message_id,
          entityType: "brief",
          entityId: result.linkBriefId,
        })
        .catch((err) => console.warn("[orchestrator] could not link brief message:", redactSensitiveText(err)));
    }

    if (result.outboundContext && deps.contextStore.saveMessageContext) {
      await deps.contextStore
        .saveMessageContext({
          chatId: sent.chat.id,
          messageId: sent.message_id,
          replyToMessageId: message.message_id,
          contextType: result.outboundContext.contextType,
          query: result.outboundContext.query,
          briefId: result.outboundContext.briefId,
          items: result.outboundContext.items,
        })
        .catch((err) => console.warn("[orchestrator] could not persist message context:", redactSensitiveText(err)));
    }

    if (
      result.outboundContext &&
      (result.outboundContext.contextType === "morning_brief" ||
        result.outboundContext.contextType === "stored_news_search" ||
        result.outboundContext.contextType === "topic_watch_results")
    ) {
      await deps.contextStore
        .upsert(sent.chat.id, { lastBriefMessageId: sent.message_id })
        .catch(() => {});
    }
  }

  return sent;
}