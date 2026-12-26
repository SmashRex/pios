import type { Bot } from "grammy";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { scheduledDeliveries, telegramMessageEntityLinks, telegramMessages } from "../db/schema.js";
import { buildAndSendWeeklyDigest, sendTrackedEmail } from "../email/email-service.js";
import {
  renderDailyBriefEmail,
  renderUrgentAlertEmail,
  renderWatcherSummaryEmail,
} from "../email/email-templates.js";
import { formatReminderLocalTime } from "../reminders/reminder-parser.js";
import { claimDueReminders, finalizeReminderDelivery } from "../reminders/reminder-store.js";
import { runRetentionSweep } from "../retention/retention-service.js";
import { checkDueSources } from "../news/check-due-sources.js";
import {
  claimTopicWatcherMatches,
  finishTopicWatcherMatch,
  queueTopicWatcherMatches,
} from "../news/topic-watchers.js";
import { getBrief } from "../brief/get-brief.js";
import { loadBriefItems } from "../brief/load-brief-items.js";
import {
  briefItemToContextItem,
  defaultContextStore,
} from "../intelligence/interaction/context-resolver.js";
import {
  inferTopicEmoji,
  toTelegramHtml,
} from "../intelligence/interaction/response-formatter.js";
import { safeOperationalError } from "./safe-error.js";
import { type JobHandler } from "./types.js";

function localDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function reserveDelivery(jobId: string, channel: string, idempotencyKey: string) {
  const inserted = await db
    .insert(scheduledDeliveries)
    .values({ jobId, channel, idempotencyKey, status: "sending", startedAt: new Date() })
    .onConflictDoNothing({ target: scheduledDeliveries.idempotencyKey })
    .returning({ id: scheduledDeliveries.id });
  return inserted[0]?.id ?? null;
}

async function completeDelivery(id: string, status: "delivered" | "unknown", error?: string) {
  await db
    .update(scheduledDeliveries)
    .set({
      status,
      deliveredAt: status === "delivered" ? new Date() : null,
      lastError: error ?? null,
    })
    .where(eq(scheduledDeliveries.id, id));
}

async function sendTelegramOnce(options: {
  bot: Bot;
  jobId: string;
  idempotencyKey: string;
  text: string;
  briefId?: string | null;
  disableLinkPreview?: boolean;
}): Promise<void> {
  const deliveryId = await reserveDelivery(options.jobId, "telegram", options.idempotencyKey);
  if (!deliveryId) return;
  try {
    const baseOptions = {
      ...(options.disableLinkPreview ? { link_preview_options: { is_disabled: true } } : {}),
    };
    let sent;
    if (!options.text.includes("**")) {
      sent = await options.bot.api.sendMessage(config.TELEGRAM_OWNER_CHAT_ID1, options.text, baseOptions);
    } else {
      try {
        sent = await options.bot.api.sendMessage(
          config.TELEGRAM_OWNER_CHAT_ID1,
          toTelegramHtml(options.text),
          { ...baseOptions, parse_mode: "HTML" }
        );
      } catch {
        sent = await options.bot.api.sendMessage(
          config.TELEGRAM_OWNER_CHAT_ID1,
          options.text.replace(/\*\*([^*\n]+)\*\*/g, "$1"),
          baseOptions
        );
      }
    }
    await db.transaction(async (tx) => {
      await tx
        .insert(telegramMessages)
        .values({
          direction: "out",
          chatId: sent.chat.id,
          messageId: sent.message_id,
          text: options.text,
        })
        .onConflictDoNothing();
      if (options.briefId) {
        await tx
          .insert(telegramMessageEntityLinks)
          .values({
            chatId: sent.chat.id,
            messageId: sent.message_id,
            entityType: "brief",
            entityId: options.briefId,
          })
          .onConflictDoNothing();
      }
    });
    if (options.briefId && defaultContextStore.saveMessageContext) {
      const briefItems = await loadBriefItems(options.briefId).catch(() => []);
      if (briefItems.length > 0) {
        await defaultContextStore
          .saveMessageContext({
            chatId: sent.chat.id,
            messageId: sent.message_id,
            replyToMessageId: null,
            contextType: "morning_brief",
            query: "daily brief",
            briefId: options.briefId,
            items: briefItems.map(briefItemToContextItem),
          })
          .catch(() => {});
      }
    }
    await completeDelivery(deliveryId, "delivered");
  } catch (error) {
    const message = safeOperationalError(error);
    console.error(`[scheduler] Telegram delivery ${options.idempotencyKey} failed: ${message}`);
    await completeDelivery(deliveryId, "unknown", message);
  }
}

async function sendEmailOnce(options: {
  jobId: string;
  idempotencyKey: string;
  subject: string;
  text: string;
  html?: string;
  category: "daily_brief" | "weekly_digest" | "watcher_summary";
}): Promise<void> {
  if (!config.RESEND_API_KEY || !config.RESEND_FROM || !config.RESEND_TO) return;
  const deliveryId = await reserveDelivery(options.jobId, "email", options.idempotencyKey);
  if (!deliveryId) return;
  const outcome = await sendTrackedEmail({
    category: options.category,
    subject: options.subject,
    text: options.text,
    html: options.html,
    idempotencyKey: options.idempotencyKey,
    metadata: { jobId: options.jobId },
  });
  if (outcome.status === "accepted" || outcome.status === "delivered" || outcome.status === "skipped") {
    await completeDelivery(
      deliveryId,
      "delivered",
      outcome.status === "skipped" ? outcome.error ?? undefined : undefined
    );
  } else {
    console.error(`[scheduler] email delivery ${options.idempotencyKey} failed: ${outcome.error ?? "unknown"}`);
    await completeDelivery(deliveryId, "unknown", outcome.error ?? "email delivery failed");
  }
}

export function createJobHandlers(bot: Bot): Record<string, JobHandler> {
  return {
    async collect_news(job) {
      const results = await checkDueSources();
      const failures = results.filter((result) => result.outcome === "failed").length;
      const failureSummary = failures > 0 ? ` (${failures} failed)` : "";
      console.info(`[scheduler] checked ${results.length} due feeds${failureSummary}`);
      await queueTopicWatcherMatches();
      const matches = await claimTopicWatcherMatches(20);
      for (const match of matches) {
        const key = `topic:${match.id}`;
        const watchEmoji = inferTopicEmoji(match.watcherName, match.matched_keywords, null, "📡");
        const text = [
          `**${watchEmoji} Topic Watch · ${match.watcherName}**`,
          "",
          `**${match.title}**`,
          `Source: ${match.source}`,
          `Matched: ${match.matched_keywords.join(" · ")}`,
          "",
          "💡 Reply to this message to ask for details or the original link.",
        ].join("\n");
        const deliveryId = await reserveDelivery(job.id, "telegram", key);
        if (!deliveryId) {
          await finishTopicWatcherMatch(match.id, "unknown", "A prior delivery attempt was recorded");
          continue;
        }
        try {
          let sent;
          try {
            sent = await bot.api.sendMessage(config.TELEGRAM_OWNER_CHAT_ID1, toTelegramHtml(text), {
              link_preview_options: { is_disabled: true },
              parse_mode: "HTML",
            });
          } catch {
            sent = await bot.api.sendMessage(
              config.TELEGRAM_OWNER_CHAT_ID1,
              text.replace(/\*\*([^*\n]+)\*\*/g, "$1"),
              { link_preview_options: { is_disabled: true } }
            );
          }
          await db
            .insert(telegramMessages)
            .values({
              direction: "out",
              chatId: sent.chat.id,
              messageId: sent.message_id,
              text,
            })
            .onConflictDoNothing();
          if (defaultContextStore.saveMessageContext) {
            await defaultContextStore
              .saveMessageContext({
                chatId: sent.chat.id,
                messageId: sent.message_id,
                replyToMessageId: null,
                contextType: "topic_watch_results",
                query: match.watcherName,
                briefId: null,
                items: [
                  {
                    position: 1,
                    newsItemId: null,
                    title: match.title,
                    url: match.url,
                    source: match.source,
                    publishedAt: null,
                    summary: null,
                    why: null,
                    category: null,
                    line: match.title,
                    trustTier: null,
                  },
                ],
              })
              .catch(() => {});
          }
          await completeDelivery(deliveryId, "delivered");
          await finishTopicWatcherMatch(match.id, "sent");
        } catch (error) {
          const message = safeOperationalError(error);
          console.error(`[scheduler] topic watcher delivery failed: ${message}`);
          await completeDelivery(deliveryId, "unknown", message);
          await finishTopicWatcherMatch(match.id, "unknown", message);
        }
      }

      if (matches.length > 0 && config.RESEND_API_KEY && config.RESEND_FROM && config.RESEND_TO) {
        const rendered = renderWatcherSummaryEmail({
          periodLabel: localDateKey(new Date(), config.OWNER_TIME_ZONE),
          matches: matches.map((m) => ({
            watcherName: m.watcherName,
            title: m.title,
            source: m.source,
            url: m.url,
            matchedKeywords: m.matched_keywords,
          })),
        });
        await sendEmailOnce({
          jobId: job.id,
          idempotencyKey: `watcher-summary:${job.id}:${matches.map((m) => m.id).slice(0, 3).join("-")}`.slice(0, 120),
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          category: "watcher_summary",
        });
      }
    },
    async daily_brief(job) {
      const dateKey = localDateKey(new Date(), job.timeZone ?? config.OWNER_TIME_ZONE);
      const result = await getBrief({ hours: 24 });
      const text =
        result.text ??
        "I don't have new stored stories for this 24-hour brief. It uses PIOS's stored feeds only; it is not a live web search, and some sources may be stale or unavailable.";
      const key = `daily-brief:${dateKey}`;
      await sendTelegramOnce({
        bot,
        jobId: job.id,
        idempotencyKey: `${key}:telegram`,
        text,
        briefId: result.briefId,
        disableLinkPreview: true,
      });
      const briefItems = result.briefId ? await loadBriefItems(result.briefId).catch(() => []) : [];
      const renderedEmail = renderDailyBriefEmail({
        dateKey,
        plainText: text,
        items: briefItems,
      });
      await sendEmailOnce({
        jobId: job.id,
        idempotencyKey: `${key}:email`,
        subject: renderedEmail.subject,
        text: renderedEmail.text,
        html: renderedEmail.html,
        category: "daily_brief",
      });
    },
    async weekly_digest(job) {
      const dateKey = localDateKey(new Date(), job.timeZone ?? config.OWNER_TIME_ZONE);
      const deliveryId = await reserveDelivery(job.id, "email", `weekly-digest:${dateKey}:email`);
      if (!deliveryId) return;
      const outcome = await buildAndSendWeeklyDigest({
        timeZone: job.timeZone ?? config.OWNER_TIME_ZONE,
      });
      if (outcome.status === "accepted" || outcome.status === "delivered" || outcome.status === "skipped") {
        await completeDelivery(
          deliveryId,
          "delivered",
          outcome.status === "skipped" ? outcome.error ?? undefined : undefined
        );
      } else {
        await completeDelivery(deliveryId, "unknown", outcome.error ?? "weekly digest failed");
      }
    },
    async deliver_reminders(job) {
      const due = await claimDueReminders(20);
      for (const reminder of due) {
        const dueKey = reminder.dueAt.toISOString();
        const prefix = reminder.urgency === "urgent" ? "Urgent Reminder" : "Reminder";
        const text = [
          `**⏰ ${prefix}**`,
          "",
          `**${reminder.title}**`,
          `Due: ${formatReminderLocalTime(reminder.dueAt, reminder.timeZone)} (${reminder.timeZone})`,
          reminder.recurrence !== "none" ? `Repeats: ${reminder.recurrence}` : null,
          reminder.notes ? `Notes: ${reminder.notes}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        let deliveredAny = false;
        let lastError: string | null = null;

        if (reminder.notifyVia === "telegram" || reminder.notifyVia === "both") {
          const tgKey = `reminder:${reminder.id}:${dueKey}:telegram`;
          const deliveryId = await reserveDelivery(job.id, "telegram", tgKey);
          if (deliveryId) {
            try {
              const sent = await bot.api.sendMessage(
                reminder.chatId || config.TELEGRAM_OWNER_CHAT_ID1,
                toTelegramHtml(text),
                { parse_mode: "HTML" }
              );
              await db
                .insert(telegramMessages)
                .values({
                  direction: "out",
                  chatId: sent.chat.id,
                  messageId: sent.message_id,
                  text,
                })
                .onConflictDoNothing();
              await completeDelivery(deliveryId, "delivered");
              deliveredAny = true;
            } catch (error) {
              lastError = safeOperationalError(error);
              await completeDelivery(deliveryId, "unknown", lastError);
            }
          }
        }

        if (
          (reminder.notifyVia === "email" || reminder.notifyVia === "both") &&
          config.RESEND_API_KEY &&
          config.RESEND_FROM &&
          config.RESEND_TO
        ) {
          const emailKey = `reminder:${reminder.id}:${dueKey}:email`;
          const deliveryId = await reserveDelivery(job.id, "email", emailKey);
          if (deliveryId) {
            const mail = renderUrgentAlertEmail({
              title: reminder.title,
              message: reminder.notes ?? `Reminder scheduled for ${formatReminderLocalTime(reminder.dueAt, reminder.timeZone)} (${reminder.timeZone}).`,
              dueAtIso: reminder.dueAt.toISOString(),
            });
            const outcome = await sendTrackedEmail({
              category: "urgent_alert",
              subject: mail.subject,
              text: mail.text,
              html: mail.html,
              idempotencyKey: emailKey,
              metadata: { reminderId: reminder.id },
            });
            if (outcome.status === "accepted" || outcome.status === "delivered") {
              await completeDelivery(deliveryId, "delivered");
              deliveredAny = true;
            } else if (outcome.status === "skipped") {
              await completeDelivery(deliveryId, "delivered", outcome.error ?? undefined);
            } else {
              lastError = outcome.error ?? "email reminder failed";
              await completeDelivery(deliveryId, "unknown", lastError);
            }
          }
        }

        await finalizeReminderDelivery(reminder, {
          ok: deliveredAny,
          error: deliveredAny ? null : lastError ?? "Delivery skipped or deduplicated",
        });
      }
    },
    async run_retention_cleanup() {
      const summary = await runRetentionSweep();
      const total = summary.reduce((acc, row) => acc + row.affectedCount, 0);
      console.info(
        `[retention] evaluated ${summary.length} policy/policies; total rows affected/audited=${total}`
      );
    },
  };
}
