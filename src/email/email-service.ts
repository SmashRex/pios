import { desc, eq, gte, sql } from "drizzle-orm";
import { config, isDatabaseConfigured, isEmailConfigured } from "../config.js";
import { db } from "../db/client.js";
import {
  emailDeliveries,
  emailPreferences,
  newsItems,
  newsSources,
  topicWatcherMatches,
  topicWatchers,
  type EmailCategory,
  type EmailDeliveryStatus,
} from "../db/schema.js";
import { inferStoryCategory } from "../intelligence/interaction/stored-news-search.js";
import {
  renderWeeklyDigestEmail,
  type WeeklyDigestStory,
} from "./email-templates.js";
import { ResendError, sendResendEmail, type ResendEmailOptions, type ResendSendResult } from "./resend-client.js";
import { redactSensitiveText } from "../security/redact-error.js";

export type EmailPreferencesRecord = {
  ownerKey: string;
  enabled: boolean;
  dailyBriefEnabled: boolean;
  weeklyDigestEnabled: boolean;
  weeklyDigestDay: number;
  weeklyDigestLocalTime: string;
  breakingAlertsEnabled: boolean;
  watcherSummaryEnabled: boolean;
  urgentAlertsEnabled: boolean;
  timeZone: string;
};

export type SendTrackedEmailResult = {
  status: EmailDeliveryStatus | "skipped";
  providerMessageId: string | null;
  httpStatus: number | null;
  deduplicated: boolean;
  retryable?: boolean;
  error: string | null;
};

export function defaultEmailPreferences(): EmailPreferencesRecord {
  return {
    ownerKey: "owner",
    enabled: true,
    dailyBriefEnabled: true,
    weeklyDigestEnabled: true,
    weeklyDigestDay: 0,
    weeklyDigestLocalTime: "18:00",
    breakingAlertsEnabled: true,
    watcherSummaryEnabled: true,
    urgentAlertsEnabled: true,
    timeZone: config.OWNER_TIME_ZONE || "Africa/Lagos",
  };
}

export function isCategoryEnabled(prefs: EmailPreferencesRecord, category: EmailCategory): boolean {
  if (category === "test") return true;
  if (!prefs.enabled) return false;
  switch (category) {
    case "daily_brief":
      return prefs.dailyBriefEnabled;
    case "weekly_digest":
      return prefs.weeklyDigestEnabled;
    case "breaking_alert":
      return prefs.breakingAlertsEnabled;
    case "watcher_summary":
      return prefs.watcherSummaryEnabled;
    case "urgent_alert":
      return prefs.urgentAlertsEnabled;
  }
}

export async function getOrInitEmailPreferences(): Promise<EmailPreferencesRecord> {
  const fallback = defaultEmailPreferences();
  if (!isDatabaseConfigured) return fallback;
  try {
    const existing = await db
      .select()
      .from(emailPreferences)
      .where(eq(emailPreferences.ownerKey, "owner"))
      .limit(1);
    if (existing[0]) return existing[0];

    const inserted = await db
      .insert(emailPreferences)
      .values(fallback)
      .onConflictDoNothing({ target: emailPreferences.ownerKey })
      .returning();
    return inserted[0] ?? fallback;
  } catch {
    return fallback;
  }
}

export async function updateEmailPreferences(
  patch: Partial<Omit<EmailPreferencesRecord, "ownerKey">>
): Promise<EmailPreferencesRecord> {
  const current = await getOrInitEmailPreferences();
  const next: EmailPreferencesRecord = { ...current, ...patch, ownerKey: "owner" };
  if (!isDatabaseConfigured) return next;
  const rows = await db
    .insert(emailPreferences)
    .values({ ...next, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: emailPreferences.ownerKey,
      set: { ...patch, updatedAt: new Date() },
    })
    .returning();
  return rows[0] ?? next;
}

export async function sendTrackedEmail(
  options: {
    category: EmailCategory;
    subject: string;
    text: string;
    html?: string;
    idempotencyKey: string;
    metadata?: Record<string, unknown>;
    bypassPreferences?: boolean;
  },
  deps: {
    sendFn?: (req: ResendEmailOptions) => Promise<ResendSendResult>;
    preferences?: EmailPreferencesRecord;
    persistToDb?: boolean;
  } = {}
): Promise<SendTrackedEmailResult> {
  const recipient = config.RESEND_TO;
  const from = config.RESEND_FROM;
  const apiKey = config.RESEND_API_KEY;
  if (!isEmailConfigured || !apiKey || !from || !recipient) {
    return {
      status: "skipped",
      providerMessageId: null,
      httpStatus: null,
      deduplicated: false,
      retryable: false,
      error: "Email settings (RESEND_API_KEY, RESEND_FROM, RESEND_TO) are not configured",
    };
  }

  const prefs = deps.preferences ?? (await getOrInitEmailPreferences());
  if (!options.bypassPreferences && !isCategoryEnabled(prefs, options.category)) {
    return {
      status: "skipped",
      providerMessageId: null,
      httpStatus: null,
      deduplicated: false,
      retryable: false,
      error: `Email category "${options.category}" is disabled in email preferences`,
    };
  }

  const persist = deps.persistToDb ?? isDatabaseConfigured;
  if (persist) {
    const existing = await db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.idempotencyKey, options.idempotencyKey))
      .limit(1);
    const prior = existing[0];
    if (prior && (prior.status === "accepted" || prior.status === "delivered")) {
      return {
        status: prior.status,
        providerMessageId: prior.providerMessageId,
        httpStatus: prior.httpStatus,
        deduplicated: true,
        retryable: false,
        error: null,
      };
    }
    if (!prior) {
      await db
        .insert(emailDeliveries)
        .values({
          category: options.category,
          recipient,
          subject: options.subject,
          idempotencyKey: options.idempotencyKey,
          status: "pending",
          metadata: options.metadata ?? {},
        })
        .onConflictDoNothing({ target: emailDeliveries.idempotencyKey });
    }
  }

  const sender = deps.sendFn ?? sendResendEmail;
  try {
    const result = await sender({
      apiKey,
      from,
      to: recipient,
      subject: options.subject,
      text: options.text,
      html: options.html,
      idempotencyKey: options.idempotencyKey,
    });

    if (persist) {
      await db
        .update(emailDeliveries)
        .set({
          status: "accepted",
          providerMessageId: result.providerMessageId,
          httpStatus: result.httpStatus,
          attempts: result.attempts,
          error: null,
          sentAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(emailDeliveries.idempotencyKey, options.idempotencyKey));
    }

    return {
      status: "accepted",
      providerMessageId: result.providerMessageId,
      httpStatus: result.httpStatus,
      deduplicated: false,
      retryable: false,
      error: null,
    };
  } catch (err) {
    const httpStatus = err instanceof ResendError ? err.httpStatus : null;
    const attempts = err instanceof ResendError ? err.attempts : 1;
    const retryable = err instanceof ResendError ? err.retryable : true;
    const message =
      err instanceof Error
        ? redactSensitiveText(err, { maxLength: 300, knownSecrets: [apiKey] })
        : "Email send failed";
    if (persist) {
      await db
        .update(emailDeliveries)
        .set({
          status: "failed",
          httpStatus,
          attempts,
          error: message,
          updatedAt: new Date(),
        })
        .where(eq(emailDeliveries.idempotencyKey, options.idempotencyKey));
    }
    return {
      status: "failed",
      providerMessageId: null,
      httpStatus,
      deduplicated: false,
      retryable,
      error: message,
    };
  }
}

export async function buildAndSendWeeklyDigest(
  options: { now?: Date; timeZone?: string } = {},
  deps: {
    sendFn?: (req: ResendEmailOptions) => Promise<ResendSendResult>;
    preferences?: EmailPreferencesRecord;
  } = {}
): Promise<SendTrackedEmailResult> {
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const weekLabel = `${since.toISOString().slice(0, 10)} to ${now.toISOString().slice(0, 10)}`;
  const idempotencyKey = `weekly-digest:${now.toISOString().slice(0, 10)}`;

  let stories: WeeklyDigestStory[] = [];
  let totalCollectedCount = 0;
  let watcherMatchCounts: Array<{ watcherName: string; count: number }> = [];

  if (isDatabaseConfigured) {
    const rows = await db
      .select({
        title: newsItems.title,
        summary: newsItems.summary,
        url: newsItems.url,
        source: newsSources.name,
        trustTier: newsSources.trustTier,
        publishedAt: newsItems.publishedAt,
      })
      .from(newsItems)
      .innerJoin(newsSources, eq(newsItems.sourceId, newsSources.id))
      .where(gte(newsItems.firstSeenAt, since))
      .orderBy(newsSources.trustTier, desc(newsItems.publishedAt), desc(newsItems.firstSeenAt))
      .limit(180);

    totalCollectedCount = rows.length;
    const picked: WeeklyDigestStory[] = [];
    const seenCategories = new Map<string, number>();
    for (const row of rows) {
      const category = inferStoryCategory({
        title: row.title,
        summary: row.summary,
        source: row.source,
      });
      const count = seenCategories.get(category) ?? 0;
      if (count >= 4) continue;
      seenCategories.set(category, count + 1);
      picked.push({
        title: row.title,
        source: row.source,
        url: row.url,
        category,
        publishedAt: row.publishedAt,
        summary: row.summary,
      });
      if (picked.length >= 16) break;
    }
    stories = picked;

    const watcherRows = await db
      .select({
        watcherName: topicWatchers.name,
        count: sql<number>`count(*)::int`,
      })
      .from(topicWatcherMatches)
      .innerJoin(topicWatchers, eq(topicWatcherMatches.watcherId, topicWatchers.id))
      .where(gte(topicWatcherMatches.createdAt, since))
      .groupBy(topicWatchers.name);
    watcherMatchCounts = watcherRows;
  }

  const rendered = renderWeeklyDigestEmail({
    weekLabel,
    stories,
    watcherMatchCounts,
    totalCollectedCount,
  });

  return sendTrackedEmail(
    {
      category: "weekly_digest",
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      idempotencyKey,
      metadata: {
        weekLabel,
        storyCount: stories.length,
        totalCollectedCount,
      },
    },
    deps
  );
}
