import { and, desc, eq } from "drizzle-orm";
import { loadBriefItems, type BriefItemDetails } from "../../brief/load-brief-items.js";
import { isDatabaseConfigured } from "../../config.js";
import { db } from "../../db/client.js";
import {
  briefs,
  conversationContext,
  telegramMessageContexts,
  type ConversationStylePreferences,
  type MessageContextItem,
  type MessageContextType,
} from "../../db/schema.js";
import {
  listRecentConversationTurns,
  recordInMemoryTurn,
  type ConversationTurnRecord,
} from "./history-context.js";
import {
  defaultPendingClarificationStore,
  type PendingClarificationRecord,
  type PendingClarificationStatus,
  type SavePendingClarificationInput,
} from "./pending-clarification.js";

export type {
  ConversationStylePreferences,
  ConversationTurnRecord,
  MessageContextItem,
  MessageContextType,
  PendingClarificationRecord,
};

export type ConversationContextRecord = {
  chatId: number;
  lastBriefId: string | null;
  lastBriefMessageId: number | null;
  lastStoryPosition: number | null;
  lastStoryNewsItemId: string | null;
  lastStoryTitle: string | null;
  lastStoryUrl: string | null;
  lastDocumentId: string | null;
  lastDocumentFilename: string | null;
  lastReminderId: string | null;
  lastReminderTitle: string | null;
  lastIntent: string | null;
  lastPlaybookId: string | null;
  lastExecutionId: string | null;
  lastTopic: string | null;
  lastCategory: string | null;
  lastUserMessage: string | null;
  lastAssistantMessage: string | null;
  stylePreferences?: ConversationStylePreferences;
  updatedAt: Date;
};

export type ConversationContextPatch = Partial<
  Omit<ConversationContextRecord, "chatId" | "updatedAt">
>;

export type MessageContextRecord = {
  chatId: number;
  messageId: number;
  replyToMessageId: number | null;
  contextType: MessageContextType;
  query: string | null;
  briefId: string | null;
  items: MessageContextItem[];
  createdAt: Date;
};

export type SaveMessageContextInput = Omit<MessageContextRecord, "createdAt"> & {
  createdAt?: Date;
};

export type ContextStore = {
  get(chatId: number): Promise<ConversationContextRecord | null>;
  upsert(chatId: number, patch: ConversationContextPatch): Promise<ConversationContextRecord>;
  loadBriefItems(briefId: string): Promise<BriefItemDetails[]>;
  findLatestBriefId(): Promise<string | null>;
  saveMessageContext?(input: SaveMessageContextInput): Promise<MessageContextRecord>;
  getMessageContext?(chatId: number, messageId: number): Promise<MessageContextRecord | null>;
  listRecentMessageContexts?(chatId: number, limit?: number): Promise<MessageContextRecord[]>;
  getRecentConversationTurns?(chatId: number, limit?: number): Promise<ConversationTurnRecord[]>;
  recordConversationTurn?(chatId: number, turn: ConversationTurnRecord): Promise<void>;
  getPendingClarification?(chatId: number, now?: Date): Promise<PendingClarificationRecord | null>;
  savePendingClarification?(input: SavePendingClarificationInput): Promise<PendingClarificationRecord>;
  transitionPendingClarification?(
    chatId: number,
    id: string,
    status: Exclude<PendingClarificationStatus, "active">,
    now?: Date
  ): Promise<PendingClarificationRecord | null>;
  cancelPendingClarifications?(chatId: number, now?: Date): Promise<number>;
};

// Lightweight process-local mirror ONLY when PostgreSQL is unconfigured/mocked.
// When DATABASE_URL is configured, PostgreSQL is the sole authoritative source of truth.
const mockFallbackStore = new Map<number, ConversationContextRecord>();
const mockMessageContextStore = new Map<string, MessageContextRecord>();

function messageContextKey(chatId: number, messageId: number): string {
  return `${chatId}:${messageId}`;
}

export function briefItemToContextItem(item: BriefItemDetails): MessageContextItem {
  return {
    position: item.position,
    newsItemId: item.newsItemId ?? null,
    title: item.title,
    url: item.url,
    source: item.source,
    publishedAt: item.publishedAt ? item.publishedAt.toISOString() : null,
    summary: item.summary ?? null,
    why: item.why ?? null,
    category: item.category ?? null,
    line: item.line ?? null,
    trustTier: item.trustTier ?? null,
  };
}

export function contextItemToBriefItem(item: MessageContextItem): BriefItemDetails {
  return {
    position: item.position,
    newsItemId: item.newsItemId,
    title: item.title,
    source: item.source,
    url: item.url,
    publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
    why: item.why,
    category: item.category,
    line: item.line,
    summary: item.summary,
    trustTier: item.trustTier,
  };
}

function emptyRecord(chatId: number): ConversationContextRecord {
  return {
    chatId,
    lastBriefId: null,
    lastBriefMessageId: null,
    lastStoryPosition: null,
    lastStoryNewsItemId: null,
    lastStoryTitle: null,
    lastStoryUrl: null,
    lastDocumentId: null,
    lastDocumentFilename: null,
    lastReminderId: null,
    lastReminderTitle: null,
    lastIntent: null,
    lastPlaybookId: null,
    lastExecutionId: null,
    lastTopic: null,
    lastCategory: null,
    lastUserMessage: null,
    lastAssistantMessage: null,
    stylePreferences: {},
    updatedAt: new Date(),
  };
}

function mapMessageContextRow(row: typeof telegramMessageContexts.$inferSelect): MessageContextRecord {
  return {
    chatId: row.chatId,
    messageId: row.messageId,
    replyToMessageId: row.replyToMessageId ?? null,
    contextType: row.contextType as MessageContextType,
    query: row.query ?? null,
    briefId: row.briefId ?? null,
    items: Array.isArray(row.items) ? row.items : [],
    createdAt: row.createdAt,
  };
}

export const defaultContextStore: ContextStore = {
  async get(chatId) {
    if (!isDatabaseConfigured) {
      return mockFallbackStore.get(chatId) ?? null;
    }
    const rows = await db
      .select()
      .from(conversationContext)
      .where(eq(conversationContext.chatId, chatId))
      .limit(1);
    return (rows[0] as ConversationContextRecord | undefined) ?? null;
  },

  async upsert(chatId, patch) {
    const now = new Date();
    if (!isDatabaseConfigured) {
      const current = mockFallbackStore.get(chatId) ?? emptyRecord(chatId);
      const updated: ConversationContextRecord = { ...current, ...patch, chatId, updatedAt: now };
      mockFallbackStore.set(chatId, updated);
      return updated;
    }

    const sanitized: ConversationContextPatch = {};
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) {
        (sanitized as Record<string, unknown>)[key] = value;
      }
    }

    const rows = await db
      .insert(conversationContext)
      .values({
        chatId,
        ...sanitized,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: conversationContext.chatId,
        set: {
          ...sanitized,
          updatedAt: now,
        },
      })
      .returning();

    return (rows[0] as ConversationContextRecord | undefined) ?? {
      ...emptyRecord(chatId),
      ...sanitized,
      updatedAt: now,
    };
  },

  loadBriefItems,

  async findLatestBriefId() {
    if (!isDatabaseConfigured) return null;
    const rows = await db
      .select({ id: briefs.id })
      .from(briefs)
      .orderBy(desc(briefs.createdAt))
      .limit(1);
    return rows[0]?.id ?? null;
  },

  async saveMessageContext(input) {
    const createdAt = input.createdAt ?? new Date();
    if (!isDatabaseConfigured) {
      const record: MessageContextRecord = {
        ...input,
        replyToMessageId: input.replyToMessageId ?? null,
        query: input.query ?? null,
        briefId: input.briefId ?? null,
        createdAt,
      };
      mockMessageContextStore.set(messageContextKey(input.chatId, input.messageId), record);
      return record;
    }

    const rows = await db
      .insert(telegramMessageContexts)
      .values({
        chatId: input.chatId,
        messageId: input.messageId,
        replyToMessageId: input.replyToMessageId ?? null,
        contextType: input.contextType,
        query: input.query ?? null,
        briefId: input.briefId ?? null,
        items: input.items,
        createdAt,
      })
      .onConflictDoUpdate({
        target: [telegramMessageContexts.chatId, telegramMessageContexts.messageId],
        set: {
          replyToMessageId: input.replyToMessageId ?? null,
          contextType: input.contextType,
          query: input.query ?? null,
          briefId: input.briefId ?? null,
          items: input.items,
        },
      })
      .returning();

    return rows[0]
      ? mapMessageContextRow(rows[0])
      : { ...input, createdAt };
  },

  async getMessageContext(chatId, messageId) {
    if (!isDatabaseConfigured) {
      return mockMessageContextStore.get(messageContextKey(chatId, messageId)) ?? null;
    }
    const rows = await db
      .select()
      .from(telegramMessageContexts)
      .where(
        and(
          eq(telegramMessageContexts.chatId, chatId),
          eq(telegramMessageContexts.messageId, messageId)
        )
      )
      .limit(1);
    return rows[0] ? mapMessageContextRow(rows[0]) : null;
  },

  async listRecentMessageContexts(chatId, limit = 8) {
    if (!isDatabaseConfigured) {
      return [...mockMessageContextStore.values()]
        .filter((record) => record.chatId === chatId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.messageId - a.messageId)
        .slice(0, limit);
    }
    const rows = await db
      .select()
      .from(telegramMessageContexts)
      .where(eq(telegramMessageContexts.chatId, chatId))
      .orderBy(desc(telegramMessageContexts.createdAt), desc(telegramMessageContexts.messageId))
      .limit(limit);
    return rows.map(mapMessageContextRow);
  },

  async getRecentConversationTurns(chatId, limit = 6) {
    return listRecentConversationTurns(chatId, limit);
  },

  async recordConversationTurn(chatId, turn) {
    if (!isDatabaseConfigured) {
      await recordInMemoryTurn(chatId, turn);
    }
  },

  async getPendingClarification(chatId, now) {
    return defaultPendingClarificationStore.getActive(chatId, now);
  },

  async savePendingClarification(input) {
    return defaultPendingClarificationStore.save(input);
  },

  async transitionPendingClarification(chatId, id, status, now) {
    return defaultPendingClarificationStore.transition(chatId, id, status, now);
  },

  async cancelPendingClarifications(chatId, now) {
    return defaultPendingClarificationStore.cancelAllActive(chatId, now);
  },
};

export type ResolvedStoryResult =
  | {
      status: "resolved";
      briefId: string | null;
      contextType: MessageContextType | null;
      sourceMessageId: number | null;
      items: BriefItemDetails[];
      item: BriefItemDetails;
      resolutionSource:
        | "replied_message"
        | "replied_brief"
        | "latest_message_context"
        | "last_brief"
        | "active_story"
        | "latest_brief";
    }
  | {
      status: "all_items";
      briefId: string | null;
      contextType: MessageContextType | null;
      sourceMessageId: number | null;
      items: BriefItemDetails[];
      resolutionSource:
        | "replied_message"
        | "replied_brief"
        | "latest_message_context"
        | "last_brief"
        | "latest_brief";
    }
  | {
      status: "needs_clarification";
      reason: string;
      briefId: string | null;
      itemCount: number;
      ambiguous?: boolean;
    }
  | {
      status: "not_found";
      reason: string;
    };

const LIST_CONTEXT_TYPES = new Set<MessageContextType>([
  "morning_brief",
  "stored_news_search",
  "topic_watch_results",
]);

const STORY_CONTEXT_TYPES = new Set<MessageContextType>([
  "morning_brief",
  "stored_news_search",
  "topic_watch_results",
  "story_explanation",
  "link_response",
]);

function describeContext(record: MessageContextRecord): string {
  const count = record.items.length;
  const countLabel = `${count} ${count === 1 ? "story" : "stories"}`;
  if (record.contextType === "morning_brief") return `Morning brief (${countLabel})`;
  if (record.contextType === "stored_news_search") {
    return record.query
      ? `${record.query} search (${countLabel})`
      : `News search (${countLabel})`;
  }
  if (record.contextType === "topic_watch_results") {
    return record.query
      ? `${record.query} watch results (${countLabel})`
      : `Topic watch results (${countLabel})`;
  }
  return record.items[0]?.title ?? "Previous story";
}

function buildAmbiguousListClarification(candidates: MessageContextRecord[]): string {
  const top = candidates.slice(0, 3);
  const lines = top.map((c, idx) => `${idx + 1}. **${describeContext(c)}**`);
  return [
    "Which story do you mean? 🤔 I recently shared more than one set of results:",
    "",
    ...lines,
    "",
    "Reply directly to the message you mean, or mention the topic and story number.",
  ].join("\n");
}

function contextSignature(record: MessageContextRecord): string {
  if (record.briefId) return `brief:${record.briefId}`;
  return `items:${record.items.map((i) => i.newsItemId ?? i.url).join("|")}`;
}

function distinctRecentLists(records: MessageContextRecord[]): MessageContextRecord[] {
  const seen = new Set<string>();
  const lists: MessageContextRecord[] = [];
  for (const record of records) {
    if (!LIST_CONTEXT_TYPES.has(record.contextType) || record.items.length === 0) continue;
    const sig = contextSignature(record);
    if (seen.has(sig)) continue;
    seen.add(sig);
    lists.push(record);
  }
  return lists;
}

/**
 * Resolves explicit numbered story references ("number 2", "the second article")
 * or implicit follow-up references ("this", "that story", "continue") using:
 * 1. Explicit Telegram reply message context (highest precedence)
 * 2. Recent message-specific contexts (with ambiguity clarification)
 * 3. Persisted chat-level conversation_context & brief pointers (compatibility fallback)
 */
export async function resolveStoryReference(
  params: {
    chatId: number;
    repliedToMessageId?: number | null;
    repliedMessageContext?: MessageContextRecord | null;
    repliedBriefId?: string | null;
    itemNumber?: number | null;
    allItems?: boolean;
    refersToPrevious?: boolean;
  },
  store: ContextStore = defaultContextStore
): Promise<ResolvedStoryResult> {
  // 1. Explicit Telegram reply takes strict precedence over any latest pointer.
  const repliedCtx =
    params.repliedMessageContext ??
    (params.repliedToMessageId && store.getMessageContext
      ? await store.getMessageContext(params.chatId, params.repliedToMessageId)
      : null);

  if (repliedCtx && repliedCtx.items.length > 0) {
    const items = repliedCtx.items.map(contextItemToBriefItem);
    const isSingleStory = items.length === 1;

    if (params.allItems) {
      return {
        status: "all_items",
        briefId: repliedCtx.briefId,
        contextType: repliedCtx.contextType,
        sourceMessageId: repliedCtx.messageId,
        items,
        resolutionSource: "replied_message",
      };
    }

    if (typeof params.itemNumber === "number") {
      const match = items.find((item) => item.position === params.itemNumber);
      if (!match) {
        return {
          status: "needs_clarification",
          reason: `🤔 That ${describeContext(repliedCtx).toLowerCase()} doesn't have item #${params.itemNumber}. Which story number should I use (1–${items.length})?`,
          briefId: repliedCtx.briefId,
          itemCount: items.length,
        };
      }
      return {
        status: "resolved",
        briefId: repliedCtx.briefId,
        contextType: repliedCtx.contextType,
        sourceMessageId: repliedCtx.messageId,
        items,
        item: match,
        resolutionSource: "replied_message",
      };
    }

    if (params.refersToPrevious || isSingleStory) {
      if (isSingleStory) {
        return {
          status: "resolved",
          briefId: repliedCtx.briefId,
          contextType: repliedCtx.contextType,
          sourceMessageId: repliedCtx.messageId,
          items,
          item: items[0]!,
          resolutionSource: "replied_message",
        };
      }
      return {
        status: "needs_clarification",
        reason: `🤔 Which story from that list do you mean? Reply with a number from 1 to ${items.length}.`,
        briefId: repliedCtx.briefId,
        itemCount: items.length,
      };
    }

    return {
      status: "needs_clarification",
      reason: `🤔 Which story from that message should I look at (1–${items.length})?`,
      briefId: repliedCtx.briefId,
      itemCount: items.length,
    };
  }

  // 1b. Backward-compatible explicit reply linked via telegram_message_entity_links.
  if (params.repliedBriefId) {
    const items = await store.loadBriefItems(params.repliedBriefId);
    if (items.length === 0) {
      return { status: "not_found", reason: "That brief has no saved story items." };
    }
    if (params.allItems) {
      return {
        status: "all_items",
        briefId: params.repliedBriefId,
        contextType: "morning_brief",
        sourceMessageId: params.repliedToMessageId ?? null,
        items,
        resolutionSource: "replied_brief",
      };
    }
    if (typeof params.itemNumber === "number") {
      const match = items.find((item) => item.position === params.itemNumber);
      if (!match) {
        return {
          status: "needs_clarification",
          reason: `That brief only has ${items.length} ${items.length === 1 ? "story" : "stories"}, so I couldn't find item #${params.itemNumber}. Which story number should I use (1–${items.length})?`,
          briefId: params.repliedBriefId,
          itemCount: items.length,
        };
      }
      return {
        status: "resolved",
        briefId: params.repliedBriefId,
        contextType: "morning_brief",
        sourceMessageId: params.repliedToMessageId ?? null,
        items,
        item: match,
        resolutionSource: "replied_brief",
      };
    }
    if (params.refersToPrevious && items.length === 1) {
      return {
        status: "resolved",
        briefId: params.repliedBriefId,
        contextType: "morning_brief",
        sourceMessageId: params.repliedToMessageId ?? null,
        items,
        item: items[0]!,
        resolutionSource: "replied_brief",
      };
    }
    return {
      status: "needs_clarification",
      reason: `🤔 Which story from that brief do you mean? Reply with a number from 1 to ${items.length}.`,
      briefId: params.repliedBriefId,
      itemCount: items.length,
    };
  }

  // 2. Unquoted follow-up: consult chat-level state AND recent message-specific contexts.
  const ctx = await store.get(params.chatId);
  const recent = store.listRecentMessageContexts
    ? await store.listRecentMessageContexts(params.chatId, 8)
    : [];
  const storyContexts = recent.filter(
    (r) => r.items.length > 0 && STORY_CONTEXT_TYPES.has(r.contextType)
  );
  const recentLists = distinctRecentLists(storyContexts);
  const latestList = recentLists[0] ?? null;
  const latestStoryContext = storyContexts[0] ?? null;

  if (params.allItems && latestList) {
    return {
      status: "all_items",
      briefId: latestList.briefId,
      contextType: latestList.contextType,
      sourceMessageId: latestList.messageId,
      items: latestList.items.map(contextItemToBriefItem),
      resolutionSource: "latest_message_context",
    };
  }

  if (typeof params.itemNumber === "number" && latestList) {
    const latestItems = latestList.items.map(contextItemToBriefItem);
    const matchInLatest = latestItems.find((item) => item.position === params.itemNumber);

    // If the newest list is shorter than the requested number, never falsely blame a 1-story brief
    // when another recent list actually contains that number!
    if (!matchInLatest) {
      const otherWithNumber = recentLists
        .slice(1)
        .find((list) => list.items.some((item) => item.position === params.itemNumber));
      if (otherWithNumber) {
        return {
          status: "needs_clarification",
          reason: buildAmbiguousListClarification([latestList, otherWithNumber]),
          briefId: latestList.briefId,
          itemCount: latestItems.length,
          ambiguous: true,
        };
      }
      return {
        status: "needs_clarification",
        reason: `That brief only has ${latestItems.length} ${latestItems.length === 1 ? "story" : "stories"}, so I couldn't find item #${params.itemNumber}. Which story number should I use (1–${latestItems.length})?`,
        briefId: latestList.briefId,
        itemCount: latestItems.length,
      };
    }

    // Newest list context supersedes older implicit contexts for numbered follow-ups.
    return {
      status: "resolved",
      briefId: latestList.briefId,
      contextType: latestList.contextType,
      sourceMessageId: latestList.messageId,
      items: latestItems,
      item: matchInLatest,
      resolutionSource: "latest_message_context",
    };
  }

  if (params.refersToPrevious && storyContexts.length > 0) {
    // If the most recent story-bearing message is a single-story explanation or link response,
    // "this" / "original link" clearly refers to that story!
    if (
      latestStoryContext &&
      (latestStoryContext.contextType === "story_explanation" ||
        latestStoryContext.contextType === "link_response") &&
      latestStoryContext.items.length === 1
    ) {
      const items = latestStoryContext.items.map(contextItemToBriefItem);
      return {
        status: "resolved",
        briefId: latestStoryContext.briefId,
        contextType: latestStoryContext.contextType,
        sourceMessageId: latestStoryContext.messageId,
        items,
        item: items[0]!,
        resolutionSource: "active_story",
      };
    }

    // Active story pointer saved in conversation_context (even if message context wasn't recorded yet)
    if (ctx?.lastStoryPosition && ctx.lastBriefId) {
      const matchingList = latestList?.briefId === ctx.lastBriefId ? latestList : null;
      const items = matchingList
        ? matchingList.items.map(contextItemToBriefItem)
        : await store.loadBriefItems(ctx.lastBriefId);
      const match = items.find((item) => item.position === ctx.lastStoryPosition);
      if (match) {
        return {
          status: "resolved",
          briefId: ctx.lastBriefId,
          contextType: matchingList?.contextType ?? null,
          sourceMessageId: matchingList?.messageId ?? null,
          items,
          item: match,
          resolutionSource: "active_story",
        };
      }
    }

    // Multiple distinct recent lists with no active story selected -> ask clarification instead of guessing!
    if (recentLists.length >= 2) {
      return {
        status: "needs_clarification",
        reason: buildAmbiguousListClarification(recentLists),
        briefId: latestList?.briefId ?? null,
        itemCount: latestList?.items.length ?? 0,
        ambiguous: true,
      };
    }

    if (latestList && latestList.items.length === 1) {
      const items = latestList.items.map(contextItemToBriefItem);
      return {
        status: "resolved",
        briefId: latestList.briefId,
        contextType: latestList.contextType,
        sourceMessageId: latestList.messageId,
        items,
        item: items[0]!,
        resolutionSource: "latest_message_context",
      };
    }

    if (latestList && latestList.items.length > 1) {
      return {
        status: "needs_clarification",
        reason: `🤔 Which story from the ${describeContext(latestList).toLowerCase()} do you mean? Reply with a number from 1 to ${latestList.items.length}.`,
        briefId: latestList.briefId,
        itemCount: latestList.items.length,
      };
    }
  }

  // 3. Fallback to legacy single-pointer brief resolution (backward compatibility).
  let briefId: string | null = null;
  let source: "last_brief" | "latest_brief" = "last_brief";

  if (ctx?.lastBriefId) {
    briefId = ctx.lastBriefId;
    source = "last_brief";
  } else {
    briefId = await store.findLatestBriefId();
    source = "latest_brief";
  }

  if (!briefId) {
    return {
      status: "not_found",
      reason: "There is no saved brief available to resolve that story reference.",
    };
  }

  const items = await store.loadBriefItems(briefId);
  if (items.length === 0) {
    return {
      status: "not_found",
      reason: "That brief has no saved story items.",
    };
  }

  if (params.allItems) {
    return {
      status: "all_items",
      briefId,
      contextType: null,
      sourceMessageId: null,
      items,
      resolutionSource: source,
    };
  }

  if (typeof params.itemNumber === "number") {
    const match = items.find((item) => item.position === params.itemNumber);
    if (!match) {
      return {
        status: "needs_clarification",
        reason: `That brief only has ${items.length} ${items.length === 1 ? "story" : "stories"}, so I couldn't find item #${params.itemNumber}. Which story number should I use (1–${items.length})?`,
        briefId,
        itemCount: items.length,
      };
    }
    return {
      status: "resolved",
      briefId,
      contextType: null,
      sourceMessageId: null,
      items,
      item: match,
      resolutionSource: source,
    };
  }

  if (params.refersToPrevious) {
    if (ctx?.lastStoryPosition && ctx.lastBriefId === briefId) {
      const match = items.find((item) => item.position === ctx.lastStoryPosition);
      if (match) {
        return {
          status: "resolved",
          briefId,
          contextType: null,
          sourceMessageId: null,
          items,
          item: match,
          resolutionSource: "active_story",
        };
      }
    }

    if (items.length === 1) {
      return {
        status: "resolved",
        briefId,
        contextType: null,
        sourceMessageId: null,
        items,
        item: items[0]!,
        resolutionSource: source,
      };
    }

    return {
      status: "needs_clarification",
      reason: `🤔 Which story from the brief do you mean? Reply with a number from 1 to ${items.length}.`,
      briefId,
      itemCount: items.length,
    };
  }

  return {
    status: "needs_clarification",
    reason: `🤔 Which story from the brief should I look at (1–${items.length})?`,
    briefId,
    itemCount: items.length,
  };
}
