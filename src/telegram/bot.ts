import { Bot } from "grammy";
import type { Context } from "grammy";
import { config } from "../config.js";
import { saveIncoming, replyAndStore } from "./store.js";
import { handleTextMessage } from "./handle-text-message.js";
import { finishWorkingOnMessage, startWorkingOnMessage } from "./track-overlapping-messages.js";
import { sequentialize } from "@grammyjs/runner";
import { getBrief } from "../brief/get-brief.js";
import {
  briefItemToContextItem,
  defaultContextStore,
} from "../intelligence/interaction/context-resolver.js";
import { formatWatchListResponse } from "../intelligence/interaction/response-formatter.js";
import { linkMessageToEntity } from "./message-entity-links.js";
import { downloadTelegramFile } from "../documents/download-telegram-file.js";
import { MAX_DOCUMENT_BYTES } from "../documents/extract-document.js";
import {
  deleteStoredDocument,
  excerptAroundMatch,
  getStoredDocumentById,
  saveDocument,
  searchStoredDocuments,
} from "../documents/store-document.js";
import {
  createTopicWatcher,
  deleteTopicWatcher,
  deleteTopicWatcherById,
  getTopicWatcherById,
  listTopicWatchers,
} from "../news/topic-watchers.js";
import { formatReminderLocalTime, parseReminderRequest } from "../reminders/reminder-parser.js";
import {
  cancelReminder,
  completeReminder,
  createReminder,
  findReminderByReference,
  listReminders,
} from "../reminders/reminder-store.js";
import {
  createDestructiveConfirmation,
} from "../safety/destructive-confirmations.js";

type StoredReply = { chat: { id: number }; message_id: number };
type ReplyAndStore = (
  ctx: Context,
  text: string,
  options?: { disableLinkPreview?: boolean }
) => Promise<StoredReply>;

export type BotDependencies = {
  token: string;
  ownerChatId: number;
  saveIncoming: typeof saveIncoming;
  replyAndStore: ReplyAndStore;
  handleTextMessage: typeof handleTextMessage;
  getBrief: typeof getBrief;
  linkMessageToEntity: typeof linkMessageToEntity;
  sendTyping: (ctx: Context) => Promise<unknown>;
  saveDocument: typeof saveDocument;
  searchStoredDocuments: typeof searchStoredDocuments;
  deleteStoredDocument: typeof deleteStoredDocument;
  getStoredDocumentById: typeof getStoredDocumentById;
  createTopicWatcher: typeof createTopicWatcher;
  listTopicWatchers: typeof listTopicWatchers;
  deleteTopicWatcher: typeof deleteTopicWatcher;
  deleteTopicWatcherById: typeof deleteTopicWatcherById;
  getTopicWatcherById: typeof getTopicWatcherById;
  downloadDocument: typeof downloadTelegramFile;
};

type TelegramCommand = { name: string; args: string };

function parseTelegramCommand(text: string): TelegramCommand | null {
  if (!text.startsWith("/")) return null;

  const match = /^\/([a-zA-Z0-9_]{1,32})(?:@[a-zA-Z0-9_]{1,64})?(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return { name: "", args: text.slice(1).trim() };
  return { name: match[1]!.toLowerCase(), args: match[2] ?? "" };
}

export function buildBot(overrides: Partial<BotDependencies> = {}) {
  const deps: BotDependencies = {
    token: config.TELEGRAM_BOT_TOKEN,
    ownerChatId: config.TELEGRAM_OWNER_CHAT_ID1,
    saveIncoming,
    replyAndStore,
    handleTextMessage,
    getBrief,
    linkMessageToEntity,
    sendTyping: async (ctx) => {
      await ctx.replyWithChatAction("typing").catch(() => {});
    },
    saveDocument,
    searchStoredDocuments,
    deleteStoredDocument,
    getStoredDocumentById,
    createTopicWatcher,
    listTopicWatchers,
    deleteTopicWatcher,
    deleteTopicWatcherById,
    getTopicWatcherById,
    downloadDocument: downloadTelegramFile,
    ...overrides,
  };
  const bot = new Bot(deps.token || "000000:NOT_CONFIGURED");

  bot.catch((err) => {
    const message = err.message || "Telegram bot update processing failed";
    const description = err.error instanceof Error ? err.error.message : message;
    if (/409|Conflict|getUpdates|terminated by other getUpdates/i.test(description)) {
      console.error(
        "[telegram] 409 polling conflict: another getUpdates poller is active. Do not start a second PIOS instance."
      );
      return;
    }
    console.error("[telegram] update processing failed:", description.slice(0, 500));
  });

  // 1. Only the owner's chat may use the bot. Everyone else is ignored.
  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id;
    console.log(`update ${ctx.update.update_id} from chat ${chatId}`);

    if (chatId !== deps.ownerChatId) {
      console.warn(`ignored update from unauthorized chat ${chatId}`);
      return;
    }

    await next();
  });

  // 1b. Note which messages are being worked on, so replies can be tagged when messages overlap.
  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id;
    const messageId = ctx.message?.message_id;
    if (!chatId || !messageId) return next();

    startWorkingOnMessage(chatId, messageId);
    try {
      await next();
    } finally {
      finishWorkingOnMessage(chatId, messageId);
    }
  });

    // 1c. Handle one message at a time per chat, in the order they arrived (a queue).
  bot.use(sequentialize((ctx) => ctx.chat?.id.toString()));

  // 2. Save the message. If we have already seen it, stop here.
  bot.use(async (ctx, next) => {
    const isNew = await deps.saveIncoming(ctx);
    if (!isNew) {
      console.log(`duplicate update ${ctx.update.update_id} skipped`);
      return;
    }
    await next();
  });

  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text;
    const command = parseTelegramCommand(text);
    if (!command) return deps.handleTextMessage(ctx);

    if (command.name === "confirm") {
      const token = command.args.trim();
      if (!/^[0-9a-f-]{36}$/i.test(token)) {
        return deps.replyAndStore(ctx, "That confirmation token is malformed.");
      }
      return deps.handleTextMessage(ctx);
    }

    if (command.name === "start") {
      return deps.replyAndStore(
        ctx,
        `Personal Intelligence OS is online.\nYour chat ID is ${ctx.chat.id}.`
      );
    }

    if (command.name === "brief") {
      await deps.sendTyping(ctx);

      // "/brief" covers the last 24 hours. "/brief 120" covers the last 120 hours (1 to 168).
      const requested = Number.parseInt(command.args, 10);
      const hours = Number.isInteger(requested) && requested >= 1 && requested <= 168 ? requested : 24;

      try {
        const brief = await deps.getBrief({ hours });
        console.log(`[brief] ${brief.note}`);

        if (!brief.text) {
          const message =
            brief.note === "no stories to choose from"
              ? `I don't have any stored news items from the last ${hours} hours. Feed checks run periodically, but this brief uses stored stories only; please try again after the next check.`
              : brief.note.startsWith("reused an empty brief")
                ? `There are no new stored stories from the last ${hours} hours. Feed checks run periodically, but this brief uses stored stories only; try again after the next check.`
                : `I checked the stored stories from the last ${hours} hours, but none were selected for the brief.`;
          return deps.replyAndStore(ctx, message);
        }

        const sent = await deps.replyAndStore(ctx, brief.text, { disableLinkPreview: true });
        if (brief.briefId) {
          await deps.linkMessageToEntity({
            chatId: sent.chat.id,
            messageId: sent.message_id,
            entityType: "brief",
            entityId: brief.briefId,
          });
          const briefItems = await defaultContextStore.loadBriefItems(brief.briefId).catch(() => []);
          if (briefItems.length > 0 && defaultContextStore.saveMessageContext) {
            await defaultContextStore
              .saveMessageContext({
                chatId: sent.chat.id,
                messageId: sent.message_id,
                replyToMessageId: ctx.message.message_id,
                contextType: "morning_brief",
                query: hours === 24 ? "morning brief" : `news brief (${hours}h)`,
                briefId: brief.briefId,
                items: briefItems.map(briefItemToContextItem),
              })
              .catch(() => {});
          }
          await defaultContextStore
            .upsert(sent.chat.id, {
              lastBriefId: brief.briefId,
              lastBriefMessageId: sent.message_id,
              lastIntent: "GET_GENERAL_NEWS_BRIEF",
              lastPlaybookId: "news-intelligence",
              lastStoryPosition: null,
              lastStoryNewsItemId: null,
              lastStoryTitle: null,
              lastStoryUrl: null,
            })
            .catch(() => {});
        }
        return sent;
      } catch (e) {
        console.error("[brief] failed:", (e as Error).message);
        return deps.replyAndStore(ctx, "I couldn't build the brief right now. Please try again in a few minutes.");
      }
    }

    if (command.name === "watch") {
      const [action, ...rest] = command.args.trim().split(/\s+/);
      if (action === "list") {
        try {
          const watchers = await deps.listTopicWatchers();
          const sent = await deps.replyAndStore(ctx, formatWatchListResponse(watchers));
          if (defaultContextStore.saveMessageContext && sent?.chat?.id && sent?.message_id) {
            await defaultContextStore
              .saveMessageContext({
                chatId: sent.chat.id,
                messageId: sent.message_id,
                replyToMessageId: ctx.message.message_id,
                contextType: "watch_list",
                query: "topic watches",
                briefId: null,
                items: [],
              })
              .catch(() => {});
          }
          return sent;
        } catch {
          return deps.replyAndStore(ctx, "I couldn't read topic watches right now. Please try again later.");
        }
      }
      if (action === "remove" && rest.length > 0) {
        try {
          const name = rest.join(" ").trim();
          const watchers = await deps.listTopicWatchers();
          const matches = watchers.filter(
            (item) => item.name.toLowerCase() === name.toLowerCase()
          );
          if (matches.length === 0) return deps.replyAndStore(ctx, "I couldn't find that topic watch. No action was taken.");
          if (matches.length > 1) return deps.replyAndStore(ctx, "Multiple topic watches match that name. Please use the exact watch ID.");
          const watcher = matches[0]!;
          const confirmation = await createDestructiveConfirmation({
            chatId: ctx.chat.id,
            action: "remove_topic_watch",
            targetId: watcher.id,
            targetLabel: watcher.name,
            targetSnapshot: { id: watcher.id, name: watcher.name },
          });
          return deps.replyAndStore(ctx, `Confirm removal of topic watch "${watcher.name}" with /confirm ${confirmation.token}`);
        } catch {
          return deps.replyAndStore(ctx, "I couldn't remove that topic watch right now.");
        }
      }
      const addMatch = /^add\s+([^|]+)\|\s*(.+)$/is.exec(command.args.trim());
      if (addMatch) {
        try {
          const watcher = await deps.createTopicWatcher(
            addMatch[1]!.trim(),
            addMatch[2]!.split(",")
          );
          return deps.replyAndStore(
            ctx,
            `Topic watch "${watcher.name}" created for: ${watcher.keywords.join(", ")}.`
          );
        } catch (error) {
          const message =
            error instanceof Error && /watcher|keyword/i.test(error.message)
              ? error.message
              : "I couldn't create that topic watch; its name may already be in use.";
          return deps.replyAndStore(ctx, message);
        }
      }
      return deps.replyAndStore(
        ctx,
        "Use /watch list, /watch add name | keyword1, keyword2, or /watch remove name."
      );
    }

    if (command.name === "docsearch") {
      const query = command.args.trim();
      try {
        const found = await deps.searchStoredDocuments(query);
        if (found.length === 0) return deps.replyAndStore(ctx, "No stored document passages matched that search.");
        const reply = found
          .map(
            (document) =>
              `${document.filename} (${document.id})\n${excerptAroundMatch(document.excerpt, query)}`
          )
          .join("\n\n");
        return deps.replyAndStore(ctx, reply.slice(0, 3900));
      } catch (error) {
        const message =
          error instanceof Error && /between 2 and 120/.test(error.message)
            ? error.message
            : "I couldn't search stored documents right now. Please try again later.";
        return deps.replyAndStore(ctx, message);
      }
    }

    if (command.name === "docdelete") {
      const id = command.args.trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        return deps.replyAndStore(ctx, "Use /docdelete followed by the document ID.");
      }
      try {
        const document = await deps.getStoredDocumentById(id);
        if (!document) return deps.replyAndStore(ctx, "I couldn't find that document. No action was taken.");
        const confirmation = await createDestructiveConfirmation({
          chatId: ctx.chat.id,
          action: "delete_document",
          targetId: id,
          targetLabel: id,
          targetSnapshot: {
            id,
            filename: document.filename,
            sha256: document.sha256,
            sizeBytes: document.sizeBytes,
          },
        });
        return deps.replyAndStore(ctx, `Confirm deletion of document ${id} with /confirm ${confirmation.token}`);
      } catch {
        return deps.replyAndStore(ctx, "I couldn't delete that document right now.");
      }
    }

    if (command.name === "remind") {
      const args = command.args.trim();
      if (!args || args.toLowerCase() === "list") {
        const items = await listReminders(ctx.chat.id);
        if (items.length === 0) {
          return deps.replyAndStore(ctx, "You have no active reminders. Create one with e.g. `/remind Submit scholarship tomorrow at 9am`.");
        }
        const lines = items.map(
          (r, i) =>
            `${i + 1}. **${r.title}** — ${formatReminderLocalTime(r.dueAt, r.timeZone)} (${r.timeZone})${r.recurrence !== "none" ? ` · ${r.recurrence}` : ""}`
        );
        return deps.replyAndStore(ctx, `**⏰ Active Reminders**\n\n${lines.join("\n")}`);
      }
      const doneMatch = /^(?:done|complete)\s+(.+)$/i.exec(args);
      if (doneMatch) {
        const referenceText = doneMatch[1]!.trim();
        const positionMatch =
          /^(?:reminder\s*)?(?:number\s*)?(?:#\s*)?(\d{1,2})$/i.exec(referenceText);
        const num = positionMatch ? Number(positionMatch[1]) : null;
        const found = await findReminderByReference(ctx.chat.id, {
          position: num,
          query: num === null ? referenceText : null,
        });
        if (found.status !== "resolved") {
          return deps.replyAndStore(ctx, "I couldn't uniquely identify that reminder. Run `/remind list` to check numbers.");
        }
        const completed = await completeReminder(ctx.chat.id, found.reminder.id);
        return deps.replyAndStore(ctx, completed ? `Reminder "${completed.title}" marked complete.` : "Could not complete reminder.");
      }
      const cancelMatch = /^(?:cancel|remove|delete)\s+(.+)$/i.exec(args);
      if (cancelMatch) {
        const referenceText = cancelMatch[1]!.trim();
        const positionMatch =
          /^(?:reminder\s*)?(?:number\s*)?(?:#\s*)?(\d{1,2})$/i.exec(referenceText);
        const num = positionMatch ? Number(positionMatch[1]) : null;
        const found = await findReminderByReference(ctx.chat.id, {
          position: num,
          query: num === null ? referenceText : null,
        });
        if (found.status !== "resolved") {
          return deps.replyAndStore(ctx, "I couldn't uniquely identify that reminder. Run `/remind list` to check numbers.");
        }
        const confirmation = await createDestructiveConfirmation({
          chatId: ctx.chat.id,
          action: "cancel_reminder",
          targetId: found.reminder.id,
          targetLabel: found.reminder.title,
          targetSnapshot: {
            id: found.reminder.id,
            title: found.reminder.title,
            status: found.reminder.status,
            dueAt: found.reminder.dueAt.toISOString(),
          },
        });
        return deps.replyAndStore(ctx, `Confirm cancellation of reminder "${found.reminder.title}" with /confirm ${confirmation.token}`);
      }
      const parsed = parseReminderRequest(args, { defaultTimeZone: config.OWNER_TIME_ZONE });
      if (parsed.ambiguous || !parsed.dueAt || !parsed.title) {
        return deps.replyAndStore(ctx, parsed.clarificationQuestion ?? "When should I remind you?");
      }
      const saved = await createReminder({
        chatId: ctx.chat.id,
        title: parsed.title,
        dueAt: parsed.dueAt,
        timeZone: parsed.timeZone,
        recurrence: parsed.recurrence,
        urgency: parsed.urgency,
        notifyVia: parsed.notifyVia,
      });
      return deps.replyAndStore(
        ctx,
        `⏰ Reminder saved: **${saved.title}**\nDue: ${formatReminderLocalTime(saved.dueAt, saved.timeZone)} (${saved.timeZone})${saved.recurrence !== "none" ? `\nRepeats: ${saved.recurrence}` : ""}`
      );
    }

    const unsupported = command.name ? `/${command.name}` : `/${command.args}`;
    return deps.replyAndStore(
      ctx,
      `I don't recognize ${unsupported}. Supported commands are /start, /brief [hours] (1-168), /watch, /remind, /docsearch and /docdelete.`
    );
  });

  bot.on("message:document", async (ctx) => {
    if (!config.DOCUMENTS_ENABLED) {
      return deps.replyAndStore(ctx, "Document processing is disabled. Enable DOCUMENTS_ENABLED after reviewing the storage/privacy settings.");
    }
    const document = ctx.message.document;
    if (document.file_size && document.file_size > MAX_DOCUMENT_BYTES) {
      return deps.replyAndStore(ctx, "That document exceeds the 10 MB size limit.");
    }
    try {
      const buffer = await deps.downloadDocument(
        deps.token,
        document.file_id,
        async (fileId) => {
          const file = await ctx.api.getFile(fileId);
          return { file_path: file.file_path, file_size: file.file_size };
        }
      );
      const result = await deps.saveDocument(
        document.file_name ?? "telegram-upload",
        document.mime_type ?? "application/octet-stream",
        buffer
      );
      return deps.replyAndStore(
        ctx,
        result.duplicate
          ? `That document's contents are already stored as ${result.id}.`
          : `Document extracted and stored as ${result.id}. Search with /docsearch words; delete it with /docdelete ${result.id}.`
      );
    } catch (error) {
      console.error(
        `[documents] upload failed: ${error instanceof Error ? error.name : "unknown error"}`
      );
      return deps.replyAndStore(
        ctx,
        "I couldn't process that document. Check that it is a supported TXT, text-based PDF or DOCX file under 10 MB."
      );
    }
  });

  bot.catch((err) => {
    console.error("Telegram bot error:", err.message);
  });

  return bot;
}