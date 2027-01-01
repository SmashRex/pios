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
  type ContextStore,
} from "../intelligence/interaction/context-resolver.js";
import { hasMultiReminderTargets } from "../intelligence/interaction/intent-resolver.js";
import { hasCorruptedUuid } from "../intelligence/interaction/language-normalizer.js";
import { formatWatchListResponse } from "../intelligence/interaction/response-formatter.js";
import { linkMessageToEntity } from "./message-entity-links.js";
import { formatAiStatusReport } from "./ai-status.js";
import { downloadTelegramFile } from "../documents/download-telegram-file.js";
import { formatBytesAsMb } from "../knowledge/domain/constants.js";
import { MAX_TELEGRAM_DOCUMENT_BYTES } from "../documents/extract-document.js";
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
  isValidTopicWatchId,
  listTopicWatchers,
} from "../news/topic-watchers.js";
import {
  formatReminderLocalTime,
  parseReminderRequest,
  parseReminderUpdate,
} from "../reminders/reminder-parser.js";
import {
  cancelReminder,
  completeReminder,
  createReminder,
  findReminderByReference,
  listReminders,
  updateReminderSchedule,
} from "../reminders/reminder-store.js";
import {
  buildDocumentSnapshot,
  buildReminderSnapshot,
  buildTopicWatchSnapshot,
  createDestructiveConfirmation,
} from "../safety/destructive-confirmations.js";
import { redactSensitiveText } from "../security/redact-error.js";
import type { IntentId } from "../intelligence/interaction/intent-contract.js";
import { evaluatePlaybookExecutionGate } from "../intelligence/playbooks/capabilities.js";
import { loadPlaybook } from "../intelligence/playbooks/loader.js";
import { getRegisteredPlaybook, PLAYBOOK_REGISTRY } from "../intelligence/playbooks/registry.js";
import type { PlaybookRegistryEntry } from "../intelligence/playbooks/types.js";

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
  listReminders: typeof listReminders;
  findReminderByReference: typeof findReminderByReference;
  completeReminder: typeof completeReminder;
  createReminder: typeof createReminder;
  updateReminderSchedule?: typeof updateReminderSchedule;
  contextStore?: ContextStore;
  downloadDocument: typeof downloadTelegramFile;
  playbookRegistry?: readonly PlaybookRegistryEntry[];
  loadPlaybook?: typeof loadPlaybook;
};

type TelegramCommand = { name: string; args: string };

const REMIND_UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i;

function parseReminderCommandRef(referenceText: string): {
  id: string | null;
  position: number | null;
  query: string | null;
} {
  const trimmed = referenceText.trim();
  const uuidMatch = REMIND_UUID_RE.exec(trimmed);
  if (uuidMatch) {
    return { id: uuidMatch[0], position: null, query: null };
  }
  const positionMatch = /^(?:reminder\s*)?(?:number\s*)?(?:#\s*)?(\d{1,2})$/i.exec(trimmed);
  if (positionMatch) {
    return { id: null, position: Number(positionMatch[1]), query: null };
  }
  return { id: null, position: null, query: trimmed || null };
}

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
    listReminders,
    findReminderByReference,
    completeReminder,
    createReminder,
    updateReminderSchedule,
    contextStore: defaultContextStore,
    downloadDocument: downloadTelegramFile,
    playbookRegistry: PLAYBOOK_REGISTRY,
    loadPlaybook,
    ...overrides,
  };
  const bot = new Bot(deps.token || "000000:NOT_CONFIGURED");

  const gateSlashDestructivePreparation = async (params: {
    intent: IntentId;
    playbookId: string;
    targetId: string;
  }): Promise<boolean> => {
    const registry = deps.playbookRegistry ?? PLAYBOOK_REGISTRY;
    const loadFn = deps.loadPlaybook ?? loadPlaybook;
    const playbookEntry = getRegisteredPlaybook(params.playbookId, registry);
    if (!playbookEntry) {
      console.error(
        `[telegram] destructive gate denied (${params.intent}): playbook "${params.playbookId}" is not registered`
      );
      return false;
    }
    try {
      const loadedPlaybook = await loadFn(params.playbookId, { registry });
      const gate = evaluatePlaybookExecutionGate({
        intent: params.intent,
        playbookEntry,
        loadedPlaybook,
        approvalMode: "prepare_confirmation",
        confirmationContext: { targetId: params.targetId },
      });
      if (!gate.allowed) {
        console.error(
          `[telegram] destructive gate denied (${params.intent}): ${gate.code} — ${gate.reason}`
        );
        return false;
      }
      return true;
    } catch (error) {
      console.error(
        `[telegram] destructive gate error (${params.intent}):`,
        redactSensitiveText(error, { knownSecrets: [deps.token] })
      );
      return false;
    }
  };

  bot.catch((err) => {
    const message = err.message || "Telegram bot update processing failed";
    const description = err.error instanceof Error ? err.error.message : message;
    if (/409|Conflict|getUpdates|terminated by other getUpdates/i.test(description)) {
      console.error(
        "[telegram] 409 polling conflict: another getUpdates poller is active. Do not start a second PIOS instance."
      );
      return;
    }
    const safeDesc = redactSensitiveText(description, {
      knownSecrets: [deps.token],
      maxLength: 500,
    });
    console.error("[telegram] update processing failed:", safeDesc);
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
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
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

    if (command.name === "ai") {
      return deps.replyAndStore(ctx, formatAiStatusReport(), { disableLinkPreview: true });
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
        console.error("[brief] failed:", redactSensitiveText(e, { knownSecrets: [deps.token] }));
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
        } catch (error) {
          console.error(
            "[telegram] /watch list failed:",
            redactSensitiveText(error, { knownSecrets: [deps.token] })
          );
          return deps.replyAndStore(ctx, "I couldn't read topic watches right now. Please try again later.");
        }
      }
      if (action === "remove" && rest.length > 0) {
        try {
          const targetRef = rest.join(" ").trim();
          let watcher: Awaited<ReturnType<typeof deps.getTopicWatcherById>> = null;
          if (isValidTopicWatchId(targetRef)) {
            watcher = await deps.getTopicWatcherById(targetRef);
            if (!watcher) {
              return deps.replyAndStore(ctx, "I couldn't find a topic watch with that ID. No action was taken.");
            }
          } else {
            const watchers = await deps.listTopicWatchers();
            const matches = watchers.filter(
              (item) => item.name.toLowerCase() === targetRef.toLowerCase()
            );
            if (matches.length === 0) return deps.replyAndStore(ctx, "I couldn't find that topic watch. No action was taken.");
            if (matches.length > 1) {
              const options = matches.map((item) => `"${item.name}" (${item.id})`).join(", ");
              return deps.replyAndStore(
                ctx,
                `Multiple topic watches match "${targetRef}": ${options}. Please reply with /watch remove <watch-id>.`
              );
            }
            watcher = matches[0]!;
          }
          const watchSnapshot = buildTopicWatchSnapshot(watcher);
          if (!watchSnapshot) {
            return deps.replyAndStore(ctx, "That topic watch has incomplete metadata and cannot be safely removed right now.");
          }
          const gateAllowed = await gateSlashDestructivePreparation({
            intent: "REMOVE_TOPIC_WATCH",
            playbookId: "topic-monitoring",
            targetId: watcher.id,
          });
          if (!gateAllowed) {
            return deps.replyAndStore(
              ctx,
              "I could not prepare that destructive action safely right now. No action was taken."
            );
          }
          const confirmation = await createDestructiveConfirmation({
            chatId: ctx.chat.id,
            action: "remove_topic_watch",
            targetId: watcher.id,
            targetLabel: watcher.name,
            targetSnapshot: watchSnapshot,
          });
          return deps.replyAndStore(ctx, `Confirm removal of topic watch "${watcher.name}" with /confirm ${confirmation.token}`);
        } catch (error) {
          console.error(
            "[telegram] /watch remove failed:",
            redactSensitiveText(error, { knownSecrets: [deps.token] })
          );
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
        return deps.replyAndStore(ctx, reply);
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
        const targetSnapshot = buildDocumentSnapshot(document);
        if (!targetSnapshot) {
          return deps.replyAndStore(ctx, "I couldn't safely verify that document's metadata. No action was taken.");
        }
        const gateAllowed = await gateSlashDestructivePreparation({
          intent: "DELETE_DOCUMENT",
          playbookId: "document-intelligence",
          targetId: id,
        });
        if (!gateAllowed) {
          return deps.replyAndStore(
            ctx,
            "I could not prepare that destructive action safely right now. No action was taken."
          );
        }
        const confirmation = await createDestructiveConfirmation({
          chatId: ctx.chat.id,
          action: "delete_document",
          targetId: id,
          targetLabel: id,
          targetSnapshot,
        });
        return deps.replyAndStore(ctx, `Confirm deletion of document ${id} with /confirm ${confirmation.token}`);
      } catch (error) {
        console.error(
          "[telegram] /docdelete failed:",
          redactSensitiveText(error, { knownSecrets: [deps.token] })
        );
        return deps.replyAndStore(ctx, "I couldn't delete that document right now.");
      }
    }

    if (command.name === "remind") {
      const args = command.args.trim();
      const ctxStore = deps.contextStore ?? defaultContextStore;
      const updateReminderFn = deps.updateReminderSchedule ?? updateReminderSchedule;
      if (!args || args.toLowerCase() === "list") {
        try {
          const items = await deps.listReminders(ctx.chat.id);
          if (items.length === 0) {
            await ctxStore.upsert(ctx.chat.id, { lastReminderId: null, lastReminderTitle: null }).catch(() => {});
            return deps.replyAndStore(ctx, "You have no active reminders. Create one with e.g. `/remind Submit scholarship tomorrow at 9am`.");
          }
          const lines = items.map(
            (r, i) =>
              `${i + 1}. **${r.title}** — ${formatReminderLocalTime(r.dueAt, r.timeZone)} (${r.timeZone})${r.status === "paused" ? " · paused" : ""}${r.recurrence !== "none" ? ` · ${r.recurrence}` : ""}`
          );
          const sent = await deps.replyAndStore(ctx, `**⏰ Active Reminders (${items.length})**\n\n${lines.join("\n")}`);
          await ctxStore
            .upsert(ctx.chat.id, {
              lastReminderId: items.length === 1 ? items[0]!.id : null,
              lastReminderTitle: items.length === 1 ? items[0]!.title : null,
            })
            .catch(() => {});
          if (sent?.message_id && ctxStore.saveMessageContext) {
            await ctxStore
              .saveMessageContext({
                chatId: sent.chat.id,
                messageId: sent.message_id,
                replyToMessageId: ctx.message.message_id,
                contextType: "reminder_list",
                query: "active reminders",
                briefId: null,
                items: items.map((r, idx) => ({
                  position: idx + 1,
                  newsItemId: r.id,
                  title: r.title,
                  url: "",
                  source: `${formatReminderLocalTime(r.dueAt, r.timeZone)} (${r.timeZone})`,
                  publishedAt: r.dueAt.toISOString(),
                  summary: null,
                  why: null,
                  category: null,
                  line: null,
                  trustTier: null,
                })),
              })
              .catch(() => {});
          }
          return sent;
        } catch (error) {
          console.error(
            "[telegram] /remind list failed:",
            redactSensitiveText(error, { knownSecrets: [deps.token] })
          );
          return deps.replyAndStore(ctx, "I couldn't read reminders right now. Please try again later.");
        }
      }

      const formatLookupFailure = (
        found: Awaited<ReturnType<typeof deps.findReminderByReference>>,
        actionLabel: string
      ) => {
        if (found.status === "stale") {
          return `That reminder ("${found.reminder.title}") is already ${found.reminder.status} and is no longer active. Run \`/remind list\` to view active reminders.`;
        }
        if (found.status === "ambiguous") {
          return `Multiple active reminders matched (${found.matches
            .slice(0, 4)
            .map((m) => `"${m.title}"`)
            .join(", ")}). Please specify one exact number or title to ${actionLabel}.`;
        }
        return "I couldn't uniquely identify that reminder. Run `/remind list` to check numbers.";
      };

      const isMultiOrPluralCommandRef = (referenceText: string) =>
        /^(?:all|both|every|multiple|several|them|these|those)(?:\s+(?:of\s+)?(?:the\s+|my\s+|active\s+|remaining\s+)?reminders?)?$/i.test(
          referenceText.trim()
        );

      const doneMatch = /^(?:done|complete)\s+(.+)$/i.exec(args);
      if (doneMatch) {
        const referenceText = doneMatch[1]!.trim();
        if (
          hasCorruptedUuid(referenceText) ||
          isMultiOrPluralCommandRef(referenceText) ||
          hasMultiReminderTargets(`complete reminder ${referenceText}`)
        ) {
          return deps.replyAndStore(
            ctx,
            "Please specify a single clean reminder number, title, or ID to mark complete. No action was taken."
          );
        }
        const ref = parseReminderCommandRef(referenceText);
        try {
          const found = await deps.findReminderByReference(ctx.chat.id, ref);
          if (found.status !== "resolved") {
            return deps.replyAndStore(ctx, formatLookupFailure(found, "complete"));
          }
          const completed = await deps.completeReminder(ctx.chat.id, found.reminder.id);
          if (completed) {
            await ctxStore.upsert(ctx.chat.id, { lastReminderId: null, lastReminderTitle: null }).catch(() => {});
          }
          return deps.replyAndStore(ctx, completed ? `Reminder "${completed.title}" marked complete.` : "Could not complete reminder.");
        } catch (error) {
          console.error(
            "[telegram] /remind done failed:",
            redactSensitiveText(error, { knownSecrets: [deps.token] })
          );
          return deps.replyAndStore(ctx, "I couldn't complete that reminder right now. No action was taken.");
        }
      }

      const cancelMatch = /^(?:cancel|remove|delete)\s+(.+)$/i.exec(args);
      if (cancelMatch) {
        const referenceText = cancelMatch[1]!.trim();
        if (
          hasCorruptedUuid(referenceText) ||
          isMultiOrPluralCommandRef(referenceText) ||
          hasMultiReminderTargets(`cancel reminder ${referenceText}`)
        ) {
          return deps.replyAndStore(
            ctx,
            "Please specify a single clean reminder number, title, or ID to cancel. No action was taken."
          );
        }
        const ref = parseReminderCommandRef(referenceText);
        try {
          const found = await deps.findReminderByReference(ctx.chat.id, ref);
          if (found.status !== "resolved") {
            return deps.replyAndStore(ctx, formatLookupFailure(found, "cancel"));
          }
          const targetSnapshot = buildReminderSnapshot(found.reminder);
          if (!targetSnapshot) {
            return deps.replyAndStore(ctx, "I couldn't safely verify that reminder's metadata. No action was taken.");
          }
          const gateAllowed = await gateSlashDestructivePreparation({
            intent: "CANCEL_REMINDER",
            playbookId: "reminder-management",
            targetId: found.reminder.id,
          });
          if (!gateAllowed) {
            return deps.replyAndStore(
              ctx,
              "I could not prepare that destructive action safely right now. No action was taken."
            );
          }
          const confirmation = await createDestructiveConfirmation({
            chatId: ctx.chat.id,
            action: "cancel_reminder",
            targetId: found.reminder.id,
            targetLabel: found.reminder.title,
            targetSnapshot,
          });
          return deps.replyAndStore(ctx, `Confirm cancellation of reminder "${found.reminder.title}" with /confirm ${confirmation.token}`);
        } catch (error) {
          console.error(
            "[telegram] /remind cancel failed:",
            redactSensitiveText(error, { knownSecrets: [deps.token] })
          );
          return deps.replyAndStore(ctx, "I couldn't cancel that reminder right now. No action was taken.");
        }
      }

      const pauseResumeMatch = /^(pause|resume|unpause)\s+(.+)$/i.exec(args);
      if (pauseResumeMatch) {
        const actionVerb = pauseResumeMatch[1]!.toLowerCase();
        const referenceText = pauseResumeMatch[2]!.trim();
        if (
          hasCorruptedUuid(referenceText) ||
          isMultiOrPluralCommandRef(referenceText) ||
          hasMultiReminderTargets(`${actionVerb} reminder ${referenceText}`)
        ) {
          return deps.replyAndStore(
            ctx,
            `Please specify a single clean reminder number, title, or ID to ${actionVerb}. No action was taken.`
          );
        }
        const ref = parseReminderCommandRef(referenceText);
        try {
          const found = await deps.findReminderByReference(ctx.chat.id, ref);
          if (found.status !== "resolved") {
            return deps.replyAndStore(ctx, formatLookupFailure(found, actionVerb));
          }
          const nextStatus = actionVerb === "pause" ? "paused" : "pending";
          const updated = await updateReminderFn(ctx.chat.id, found.reminder.id, { status: nextStatus });
          if (!updated) {
            return deps.replyAndStore(ctx, `Could not ${actionVerb} that reminder.`);
          }
          return deps.replyAndStore(
            ctx,
            `⏰ Reminder "${updated.title}" is now ${updated.status} (${formatReminderLocalTime(updated.dueAt, updated.timeZone)} ${updated.timeZone}).`
          );
        } catch (error) {
          console.error(
            `[telegram] /remind ${actionVerb} failed:`,
            redactSensitiveText(error, { knownSecrets: [deps.token] })
          );
          return deps.replyAndStore(ctx, `I couldn't ${actionVerb} that reminder right now. No action was taken.`);
        }
      }

      const updateMatch = /^(update|reschedule|move|rename)\s+(\S+)\s+(.+)$/i.exec(args);
      if (updateMatch) {
        const verb = updateMatch[1]!.toLowerCase();
        const targetToken = updateMatch[2]!.trim();
        const changesText = updateMatch[3]!.trim();
        if (
          hasCorruptedUuid(targetToken) ||
          isMultiOrPluralCommandRef(targetToken) ||
          hasMultiReminderTargets(args)
        ) {
          return deps.replyAndStore(
            ctx,
            "Please specify a single reminder number or ID and your updated schedule or title."
          );
        }
        const ref = parseReminderCommandRef(targetToken);
        try {
          const found = await deps.findReminderByReference(ctx.chat.id, ref);
          if (found.status !== "resolved") {
            return deps.replyAndStore(ctx, formatLookupFailure(found, "update"));
          }
          const normalizedUpdateText = `${verb} reminder ${targetToken} ${
            /^to\b/i.test(changesText) ? changesText : `to ${changesText}`
          }`;
          const parsedUpdate = parseReminderUpdate(normalizedUpdateText, found.reminder);
          if (parsedUpdate.ambiguous || !parsedUpdate.hasAnyChange) {
            return deps.replyAndStore(
              ctx,
              parsedUpdate.clarificationQuestion ??
                `How should I update "${found.reminder.title}"? (e.g. tomorrow at 9am, or a new title)`
            );
          }
          const updated = await updateReminderFn(ctx.chat.id, found.reminder.id, {
            ...(parsedUpdate.title !== undefined ? { title: parsedUpdate.title } : {}),
            ...(parsedUpdate.dueAt !== undefined ? { dueAt: parsedUpdate.dueAt } : {}),
            ...(parsedUpdate.timeZone !== undefined ? { timeZone: parsedUpdate.timeZone } : {}),
            ...(parsedUpdate.recurrence !== undefined ? { recurrence: parsedUpdate.recurrence } : {}),
            ...(parsedUpdate.urgency !== undefined ? { urgency: parsedUpdate.urgency } : {}),
            ...(parsedUpdate.notifyVia !== undefined ? { notifyVia: parsedUpdate.notifyVia } : {}),
            ...(parsedUpdate.status !== undefined ? { status: parsedUpdate.status } : {}),
          });
          if (!updated) {
            return deps.replyAndStore(ctx, "I couldn't update that reminder because it is no longer active.");
          }
          await ctxStore
            .upsert(ctx.chat.id, { lastReminderId: updated.id, lastReminderTitle: updated.title })
            .catch(() => {});
          return deps.replyAndStore(
            ctx,
            `**⏰ Reminder Updated**\n\n**${updated.title}**\nDue: ${formatReminderLocalTime(updated.dueAt, updated.timeZone)} (${updated.timeZone})\nStatus: ${updated.status}`
          );
        } catch (error) {
          console.error(
            "[telegram] /remind update failed:",
            redactSensitiveText(error, { knownSecrets: [deps.token] })
          );
          return deps.replyAndStore(ctx, "I couldn't update that reminder right now. No action was taken.");
        }
      }

      const parsed = parseReminderRequest(args, { defaultTimeZone: config.OWNER_TIME_ZONE });
      if (parsed.ambiguous || !parsed.dueAt || !parsed.title) {
        return deps.replyAndStore(ctx, parsed.clarificationQuestion ?? "When should I remind you?");
      }
      try {
        const saved = await deps.createReminder({
          chatId: ctx.chat.id,
          title: parsed.title,
          dueAt: parsed.dueAt,
          timeZone: parsed.timeZone,
          recurrence: parsed.recurrence,
          urgency: parsed.urgency,
          notifyVia: parsed.notifyVia,
        });
        await ctxStore
          .upsert(ctx.chat.id, { lastReminderId: saved.id, lastReminderTitle: saved.title })
          .catch(() => {});
        return deps.replyAndStore(
          ctx,
          `⏰ Reminder saved: **${saved.title}**\nDue: ${formatReminderLocalTime(saved.dueAt, saved.timeZone)} (${saved.timeZone})${saved.recurrence !== "none" ? `\nRepeats: ${saved.recurrence}` : ""}`
        );
      } catch (error) {
        console.error(
          "[telegram] /remind create failed:",
          redactSensitiveText(error, { knownSecrets: [deps.token] })
        );
        return deps.replyAndStore(ctx, "I couldn't save that reminder right now. Please try again later.");
      }
    }

    const unsupported = command.name ? `/${command.name}` : `/${command.args}`;
    return deps.replyAndStore(
      ctx,
      `I don't recognize ${unsupported}. Supported commands are /start, /ai, /brief [hours] (1-168), /watch, /remind, /docsearch and /docdelete.`
    );
  });

  bot.on("message:document", async (ctx) => {
    if (!config.DOCUMENTS_ENABLED) {
      return deps.replyAndStore(ctx, "Document processing is disabled. Enable DOCUMENTS_ENABLED after reviewing the storage/privacy settings.");
    }
    const document = ctx.message.document;
    if (document.file_size && document.file_size > MAX_TELEGRAM_DOCUMENT_BYTES) {
      return deps.replyAndStore(
        ctx,
        `That document exceeds the ${formatBytesAsMb(MAX_TELEGRAM_DOCUMENT_BYTES)} limit for Telegram incoming files.`
      );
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
      await defaultContextStore
        .upsert(ctx.chat.id, {
          lastDocumentId: result.id,
          lastDocumentFilename: result.filename,
        })
        .catch(() => {});
      const sent = await deps.replyAndStore(
        ctx,
        result.duplicate
          ? `That document's contents are already stored as ${result.id}.`
          : `Document extracted and stored as ${result.id}. Search with /docsearch words; delete it with /docdelete ${result.id}.`
      );
      if (defaultContextStore.saveMessageContext && sent?.chat?.id && sent?.message_id) {
        await defaultContextStore
          .saveMessageContext({
            chatId: sent.chat.id,
            messageId: sent.message_id,
            replyToMessageId: ctx.message.message_id,
            contextType: "document_results",
            query: result.filename,
            briefId: null,
            items: [
              {
                position: 1,
                newsItemId: result.id,
                title: result.filename,
                url: "",
                source: "stored_document",
                publishedAt: null,
                summary: null,
                why: null,
                category: null,
                line: result.id,
                trustTier: null,
              },
            ],
          })
          .catch(() => {});
      }
      return sent;
    } catch (error) {
      console.error(
        "[documents] upload failed:",
        redactSensitiveText(error, { knownSecrets: [deps.token] })
      );
      return deps.replyAndStore(
        ctx,
        `I couldn't process that document. Check that it is a supported TXT, text-based PDF or DOCX file under ${formatBytesAsMb(MAX_TELEGRAM_DOCUMENT_BYTES)} (Telegram incoming limit).`
      );
    }
  });

  return bot;
}