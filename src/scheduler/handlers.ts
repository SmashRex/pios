import type { Bot } from "grammy";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { scheduledDeliveries, telegramMessageEntityLinks, telegramMessages } from "../db/schema.js";
import { sendResendEmail } from "../email/resend-client.js";
import { checkDueSources } from "../news/check-due-sources.js";
import {
  claimTopicWatcherMatches,
  finishTopicWatcherMatch,
  queueTopicWatcherMatches,
} from "../news/topic-watchers.js";
import { getBrief } from "../brief/get-brief.js";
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
    const sent = await options.bot.api.sendMessage(config.TELEGRAM_OWNER_CHAT_ID, options.text, {
      ...(options.disableLinkPreview ? { link_preview_options: { is_disabled: true } } : {}),
    });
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
}): Promise<void> {
  if (!config.RESEND_API_KEY || !config.RESEND_FROM || !config.RESEND_TO) return;
  const deliveryId = await reserveDelivery(options.jobId, "email", options.idempotencyKey);
  if (!deliveryId) return;
  try {
    await sendResendEmail({
      apiKey: config.RESEND_API_KEY,
      from: config.RESEND_FROM,
      to: config.RESEND_TO,
      subject: options.subject,
      text: options.text,
      idempotencyKey: options.idempotencyKey,
    });
    await completeDelivery(deliveryId, "delivered");
  } catch (error) {
    const message = safeOperationalError(error);
    console.error(`[scheduler] email delivery ${options.idempotencyKey} failed: ${message}`);
    await completeDelivery(deliveryId, "unknown", message);
  }
}

export function createJobHandlers(bot: Bot): Record<string, JobHandler> {
  return {
    async collect_news(job) {
      const results = await checkDueSources();
      const failures = results.filter((result) => result.outcome === "failed").length;
      console.info(`[scheduler] checked ${results.length} due feeds (${failures} failed)`);
      await queueTopicWatcherMatches();
      const matches = await claimTopicWatcherMatches(20);
      for (const match of matches) {
        const key = `topic:${match.id}`;
        const text = [
          `Topic watch: ${match.watcherName}`,
          match.title,
          `Source: ${match.source}`,
          `Matched: ${match.matched_keywords.join(", ")}`,
          match.url,
        ].join("\n");
        const deliveryId = await reserveDelivery(job.id, "telegram", key);
        if (!deliveryId) {
          await finishTopicWatcherMatch(match.id, "unknown", "A prior delivery attempt was recorded");
          continue;
        }
        try {
          const sent = await bot.api.sendMessage(config.TELEGRAM_OWNER_CHAT_ID, text, {
            link_preview_options: { is_disabled: true },
          });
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
          await finishTopicWatcherMatch(match.id, "sent");
        } catch (error) {
          const message = safeOperationalError(error);
          console.error(`[scheduler] topic watcher delivery failed: ${message}`);
          await completeDelivery(deliveryId, "unknown", message);
          await finishTopicWatcherMatch(match.id, "unknown", message);
        }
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
      await sendEmailOnce({
        jobId: job.id,
        idempotencyKey: `${key}:email`,
        subject: `PIOS daily brief — ${dateKey}`,
        text,
      });
    },
  };
}
