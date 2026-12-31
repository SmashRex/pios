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
  (t) => [
    unique("telegram_messages_chat_message_unique").on(t.chatId, t.messageId),
    index("telegram_messages_chat_created_idx").on(t.chatId, t.createdAt, t.messageId),
  ]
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

export const aiRequestUsage = pgTable(
  "ai_request_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    requestedModelId: text("requested_model_id").notNull(),
    actualModelId: text("actual_model_id"),
    keySlot: text("key_slot"),
    quotaPool: text("quota_pool"),
    task: text("task").notNull(),
    costTier: text("cost_tier").notNull(),
    status: text("status").notNull(),
    latencyMs: integer("latency_ms").notNull().default(0),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    estimatedCostUsd: text("estimated_cost_usd"),
    fallbackCount: integer("fallback_count").notNull().default(0),
    errorSummary: text("error_summary"),
    quotaDay: text("quota_day").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ai_request_usage_quota_day_idx").on(t.quotaDay, t.provider, t.status),
    index("ai_request_usage_created_at_idx").on(t.createdAt),
  ]
);

export type SourceReviewStatus =
  | "DISCOVERED"
  | "ASSESSED"
  | "APPROVED"
  | "MONITORED"
  | "SUSPENDED";

export type RetrievalStatus =
  | "discovered"
  | "retrieved"
  | "extracted"
  | "supported"
  | "verified";

export const newsSources = pgTable("news_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  feedUrl: text("feed_url").notNull().unique(),
  trustTier: integer("trust_tier").notNull(), // 1 official, 2 reputable press, 3 community, 4 unknown
  enabled: boolean("enabled").notNull().default(true),
  checkEveryMinutes: integer("check_every_minutes").notNull().default(60),
  sourceCategory: text("source_category").notNull().default("general"),
  sourceType: text("source_type").notNull().default("rss_feed"),
  acquisitionMethod: text("acquisition_method").notNull().default("rss_atom"),
  geographicScope: text("geographic_scope").notNull().default("global"),
  subjectAreas: text("subject_areas").array().notNull().default([]),
  reviewStatus: text("review_status").$type<SourceReviewStatus>().notNull().default("MONITORED"),
  knownLimitations: text("known_limitations"),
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
  acquisitionMethod: text("acquisition_method").notNull().default("rss_atom"),
  retrievalStatus: text("retrieval_status").$type<RetrievalStatus>().notNull().default("retrieved"),
  evidenceStatus: text("evidence_status").notNull().default("feed_summary"),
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

export type ConversationStylePreferences = {
  emojis?: "more" | "minimal" | "none";
  verbosity?: "brief" | "balanced" | "detailed";
  language?: "simple" | "standard";
  structure?: "structured" | "natural";
};

export const conversationContext = pgTable("conversation_context", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
  lastBriefId: uuid("last_brief_id").references(() => briefs.id, { onDelete: "set null" }),
  lastBriefMessageId: bigint("last_brief_message_id", { mode: "number" }),
  lastStoryPosition: integer("last_story_position"),
  lastStoryNewsItemId: uuid("last_story_news_item_id").references(() => newsItems.id, {
    onDelete: "set null",
  }),
  lastStoryTitle: text("last_story_title"),
  lastStoryUrl: text("last_story_url"),
  lastDocumentId: uuid("last_document_id").references(() => documents.id, {
    onDelete: "set null",
  }),
  lastDocumentFilename: text("last_document_filename"),
  lastReminderId: uuid("last_reminder_id"),
  lastReminderTitle: text("last_reminder_title"),
  lastIntent: text("last_intent"),
  lastPlaybookId: text("last_playbook_id"),
  lastExecutionId: uuid("last_execution_id"),
  lastTopic: text("last_topic"),
  lastCategory: text("last_category"),
  lastUserMessage: text("last_user_message"),
  lastAssistantMessage: text("last_assistant_message"),
  stylePreferences: jsonb("style_preferences")
    .$type<ConversationStylePreferences>()
    .notNull()
    .default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type MessageContextType =
  | "morning_brief"
  | "stored_news_search"
  | "topic_watch_results"
  | "story_explanation"
  | "link_response"
  | "watch_list"
  | "document_results"
  | "reminder_list";

export type MessageContextItem = {
  position: number;
  newsItemId: string | null;
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  summary: string | null;
  why: string | null;
  category: string | null;
  line: string | null;
  trustTier: number | null;
};

export const telegramMessageContexts = pgTable(
  "telegram_message_contexts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    messageId: bigint("message_id", { mode: "number" }).notNull(),
    replyToMessageId: bigint("reply_to_message_id", { mode: "number" }),
    contextType: text("context_type").notNull(),
    query: text("query"),
    briefId: uuid("brief_id").references(() => briefs.id, { onDelete: "set null" }),
    items: jsonb("items").$type<MessageContextItem[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("telegram_message_contexts_chat_message_unique").on(t.chatId, t.messageId),
    index("telegram_message_contexts_chat_created_idx").on(t.chatId, t.createdAt),
  ]
);

export const playbookExecutions = pgTable(
  "playbook_executions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: bigint("chat_id", { mode: "number" }),
    telegramUpdateId: bigint("telegram_update_id", { mode: "number" }),
    telegramMessageId: bigint("telegram_message_id", { mode: "number" }),
    originalMessage: text("original_message"),
    normalizedMessage: text("normalized_message"),
    languageResourceVersion: text("language_resource_version"),
    interpretationSource: text("interpretation_source"),
    playbookId: text("playbook_id").notNull(),
    playbookVersion: text("playbook_version").notNull(),
    intent: text("intent").notNull(),
    inputSummary: jsonb("input_summary").$type<Record<string, unknown>>().notNull().default({}),
    capabilitiesInvoked: text("capabilities_invoked").array().notNull().default([]),
    status: text("status").notNull().default("pending"),
    qualityChecks: jsonb("quality_checks")
      .$type<Array<{ id: string; label: string; outcome: string; evidence: string; humanReviewRequired?: boolean }>>()
      .notNull()
      .default([]),
    deliveryStatus: text("delivery_status").notNull().default("pending"),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("playbook_executions_chat_started_idx").on(t.chatId, t.startedAt),
    index("playbook_executions_playbook_idx").on(t.playbookId, t.startedAt),
  ]
);

export const destructiveConfirmations = pgTable(
  "destructive_confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    action: text("action").notNull(),
    targetId: text("target_id").notNull(),
    targetLabel: text("target_label").notNull(),
    targetSnapshot: jsonb("target_snapshot").$type<Record<string, unknown>>().notNull().default({}),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("destructive_confirmations_chat_expiry_idx").on(t.chatId, t.expiresAt),
  ]
);

export type EmailCategory =
  | "test"
  | "daily_brief"
  | "weekly_digest"
  | "breaking_alert"
  | "watcher_summary"
  | "urgent_alert";

export type EmailDeliveryStatus =
  | "pending"
  | "accepted"
  | "delivered"
  | "bounced"
  | "failed";

export const emailPreferences = pgTable("email_preferences", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerKey: text("owner_key").notNull().unique().default("owner"),
  enabled: boolean("enabled").notNull().default(true),
  dailyBriefEnabled: boolean("daily_brief_enabled").notNull().default(true),
  weeklyDigestEnabled: boolean("weekly_digest_enabled").notNull().default(true),
  weeklyDigestDay: integer("weekly_digest_day").notNull().default(0), // 0 = Sunday
  weeklyDigestLocalTime: text("weekly_digest_local_time").notNull().default("18:00"),
  breakingAlertsEnabled: boolean("breaking_alerts_enabled").notNull().default(true),
  watcherSummaryEnabled: boolean("watcher_summary_enabled").notNull().default(true),
  urgentAlertsEnabled: boolean("urgent_alerts_enabled").notNull().default(true),
  timeZone: text("time_zone").notNull().default("Africa/Lagos"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailDeliveries = pgTable(
  "email_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: text("category").$type<EmailCategory>().notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    provider: text("provider").notNull().default("resend"),
    providerMessageId: text("provider_message_id"),
    status: text("status").$type<EmailDeliveryStatus>().notNull().default("pending"),
    httpStatus: integer("http_status"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("email_deliveries_category_created_idx").on(t.category, t.createdAt),
    index("email_deliveries_status_created_idx").on(t.status, t.createdAt),
  ]
);

export type ReminderRecurrence = "none" | "daily" | "weekly" | "monthly";
export type ReminderStatus = "pending" | "sent" | "completed" | "cancelled" | "paused" | "failed";
export type ReminderUrgency = "normal" | "urgent";
export type ReminderNotifyChannel = "telegram" | "email" | "both";

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    title: text("title").notNull(),
    notes: text("notes"),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    timeZone: text("time_zone").notNull().default("Africa/Lagos"),
    recurrence: text("recurrence").$type<ReminderRecurrence>().notNull().default("none"),
    status: text("status").$type<ReminderStatus>().notNull().default("pending"),
    urgency: text("urgency").$type<ReminderUrgency>().notNull().default("normal"),
    notifyVia: text("notify_via").$type<ReminderNotifyChannel>().notNull().default("telegram"),
    nextNotifyAt: timestamp("next_notify_at", { withTimezone: true }),
    lastNotifiedAt: timestamp("last_notified_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    deliveryAttempts: integer("delivery_attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("reminders_due_idx").on(t.status, t.nextNotifyAt),
    index("reminders_chat_status_idx").on(t.chatId, t.status, t.dueAt),
  ]
);

export const retentionPolicies = pgTable("retention_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  policyKey: text("policy_key").notNull().unique(),
  targetTable: text("target_table").notNull(),
  retentionDays: integer("retention_days").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  dryRunOnly: boolean("dry_run_only").notNull().default(true),
  description: text("description").notNull(),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastAffectedCount: integer("last_affected_count").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PendingClarificationKind =
  | "create_reminder"
  | "update_reminder"
  | "complete_reminder"
  | "cancel_reminder"
  | "document_disambiguation"
  | "search_documents"
  | "delete_document"
  | "story_disambiguation"
  | "topic_watch_create"
  | "topic_watch_remove"
  | "clarify_intent";

export type PendingClarificationStatus = "active" | "resolved" | "cancelled" | "superseded" | "expired";

export const pendingClarifications = pgTable(
  "pending_clarifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    kind: text("kind").$type<PendingClarificationKind>().notNull(),
    status: text("status").$type<PendingClarificationStatus>().notNull().default("active"),
    originalIntent: text("original_intent").notNull(),
    originalMessage: text("original_message").notNull(),
    promptText: text("prompt_text").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    repliedToMessageId: bigint("replied_to_message_id", { mode: "number" }),
    ttlSeconds: integer("ttl_seconds").notNull().default(600),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    index("pending_clarifications_chat_status_expires_idx").on(t.chatId, t.status, t.expiresAt),
  ]
);