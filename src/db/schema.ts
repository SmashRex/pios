import {
  pgTable,
  uuid,
  text,
  bigint,
  timestamp,
  unique,
  integer,
  boolean,
  jsonb,
  index,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  telegramChatId: bigint("telegram_chat_id", { mode: "number" }).unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const telegramMessages = pgTable(
  "telegram_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    direction: text("direction").notNull(), // "in" or "out"
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    messageId: bigint("message_id", { mode: "number" }).notNull(),
    updateId: bigint("update_id", { mode: "number" }).unique(),
    replyToMessageId: bigint("reply_to_message_id", { mode: "number" }),
    text: text("text"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique("telegram_messages_chat_message_unique").on(t.chatId, t.messageId)]
);

export const telegramMessageEntityLinks = pgTable(
  "telegram_message_entity_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    messageId: bigint("message_id", { mode: "number" }).notNull(),
    entityType: text("entity_type").notNull(), // e.g. "research", "job"
    entityId: text("entity_id").notNull(), // id of the row in that entity's own table
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("telegram_message_entity_links_chat_message_unique").on(
      t.chatId,
      t.messageId
    ),
  ]
);

export const geminiModelDailyUsage = pgTable(
  "gemini_model_daily_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    modelId: text("model_id").notNull(),
    quotaDay: text("quota_day").notNull(), // Pacific date, like "2026-10-12"
    requestCount: integer("request_count").notNull().default(0),
    lastRateLimitedAt: timestamp("last_rate_limited_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("gemini_model_daily_usage_model_day_unique").on(t.modelId, t.quotaDay),
  ]
);

export const newsSources = pgTable("news_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  feedUrl: text("feed_url").notNull().unique(),
  trustTier: integer("trust_tier").notNull(), // 1 official, 2 reputable press, 3 community, 4 unknown
  enabled: boolean("enabled").notNull().default(true),
  checkEveryMinutes: integer("check_every_minutes").notNull().default(60),
  etag: text("etag"),
  lastModified: text("last_modified"),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const newsItems = pgTable("news_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceId: uuid("source_id")
    .notNull()
    .references(() => newsSources.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  canonicalUrl: text("canonical_url").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary"),
  publishedAt: timestamp("published_at", { withTimezone: true }), // empty when the feed gives no date
  contentHash: text("content_hash").notNull(),
  foundAtSetup: boolean("found_at_setup").notNull().default(false),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

export const briefs = pgTable("briefs", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull().default("daily"),
  messageText: text("message_text").notNull(),
  storiesOffered: integer("stories_offered").notNull(),
  modelId: text("model_id"),
  promptVersion: integer("prompt_version"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const briefItems = pgTable(
  "brief_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    briefId: uuid("brief_id")
      .notNull()
      .references(() => briefs.id, { onDelete: "cascade" }),
    position: integer("position").notNull(), // 1, 2, 3... as shown in the message
    newsItemId: uuid("news_item_id").references(() => newsItems.id, { onDelete: "set null" }),
    // Copies of the story's details, so the brief still makes sense after old stories are cleaned up.
    title: text("title").notNull(),
    source: text("source").notNull(),
    url: text("url").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    why: text("why"), // the AI's opinion sentence, only on older briefs
    category: text("category"), // AI, Tech, Nigeria... on newer briefs
    line: text("line"), // one-line summary written by the bot from the title and short summary
  },
  (t) => [unique("brief_items_brief_position_unique").on(t.briefId, t.position)]
);

export const schedulerJobs = pgTable(
  "scheduler_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("pending"),
    runAt: timestamp("run_at", { withTimezone: true }).notNull(),
    scheduleType: text("schedule_type").notNull().default("once"),
    intervalSeconds: integer("interval_seconds"),
    localTime: text("local_time"),
    timeZone: text("time_zone"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    leaseOwner: text("lease_owner"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastError: text("last_error"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("scheduler_jobs_due_idx").on(t.status, t.runAt, t.leaseExpiresAt)]
);

export const schedulerJobRuns = pgTable(
  "scheduler_job_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => schedulerJobs.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull(),
    workerId: text("worker_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    outcome: text("outcome").notNull().default("running"),
    error: text("error"),
  }
);

export const scheduledDeliveries = pgTable(
  "scheduled_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => schedulerJobs.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    lastError: text("last_error"),
  }
);

export const topicWatchers = pgTable("topic_watchers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  keywords: text("keywords").array().notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const topicWatcherMatches = pgTable(
  "topic_watcher_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    watcherId: uuid("watcher_id")
      .notNull()
      .references(() => topicWatchers.id, { onDelete: "cascade" }),
    newsItemId: uuid("news_item_id")
      .notNull()
      .references(() => newsItems.id, { onDelete: "cascade" }),
    matchedKeywords: text("matched_keywords").array().notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (t) => [
    unique("topic_watcher_matches_watcher_story_unique").on(t.watcherId, t.newsItemId),
    index("topic_watcher_matches_pending_idx").on(t.status, t.createdAt),
  ]
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    filename: text("filename").notNull(),
    mediaType: text("media_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull().unique(),
    extractedText: text("extracted_text").notNull(),
    pageCount: integer("page_count"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_created_at_idx").on(t.createdAt)]
);

export type ActiveStoryContext = {
  briefId: string | null;
  position: number | null;
  newsItemId: string | null;
  title: string;
  source: string;
  url: string;
  publishedAt: string | null;
  summary: string | null;
  why: string | null;
  trustTier: number | null;
  pageText: string | null;
  pageReadOk: boolean;
  pageNote: string | null;
  updatedAt: string;
};

export type TopicListItemContext = {
  position: number;
  newsItemId: string;
  title: string;
  source: string;
  url: string;
  publishedAt: string | null;
  summary: string | null;
  trustTier: number | null;
};

export type PendingActionContext =
  | {
      kind: "confirm_delete_document";
      documentId: string;
      filename: string;
      createdAt: string;
    }
  | {
      kind: "confirm_create_watch";
      name: string;
      keywords: string[];
      createdAt: string;
    }
  | {
      kind: "clarify_story_reference";
      action: "explain" | "link" | "continue";
      options: { label: string; briefId: string | null; story: ActiveStoryContext }[];
      createdAt: string;
    };

export const conversationContexts = pgTable("conversation_contexts", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
  lastBriefId: uuid("last_brief_id").references(() => briefs.id, { onDelete: "set null" }),
  lastBriefAt: timestamp("last_brief_at", { withTimezone: true }),
  lastTopicList: jsonb("last_topic_list").$type<TopicListItemContext[] | null>(),
  lastTopicQuery: text("last_topic_query"),
  lastTopicListAt: timestamp("last_topic_list_at", { withTimezone: true }),
  activeStory: jsonb("active_story").$type<ActiveStoryContext | null>(),
  pendingAction: jsonb("pending_action").$type<PendingActionContext | null>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});