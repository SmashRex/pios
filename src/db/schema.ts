import { pgTable, uuid, text, bigint, timestamp, unique, integer } from "drizzle-orm/pg-core";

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