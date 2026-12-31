import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, lte } from "drizzle-orm";
import { isDatabaseConfigured } from "../../config.js";
import { db } from "../../db/client.js";
import {
  pendingClarifications,
  type PendingClarificationKind,
  type PendingClarificationStatus,
} from "../../db/schema.js";

export type { PendingClarificationKind, PendingClarificationStatus };

export const DEFAULT_PENDING_CLARIFICATION_TTL_MS = 10 * 60 * 1000;
export const MAX_PENDING_CLARIFICATION_TTL_MS = 60 * 60 * 1000;

export type PendingClarificationRecord = {
  id: string;
  chatId: number;
  kind: PendingClarificationKind;
  status: PendingClarificationStatus;
  originalIntent: string;
  originalMessage: string;
  promptText: string;
  payload: Record<string, unknown>;
  repliedToMessageId: number | null;
  ttlSeconds: number;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  resolvedAt: Date | null;
};

export type SavePendingClarificationInput = {
  chatId: number;
  kind: PendingClarificationKind;
  originalIntent: string;
  originalMessage: string;
  promptText: string;
  payload?: Record<string, unknown>;
  repliedToMessageId?: number | null;
  ttlMs?: number;
  now?: Date;
};

export type PendingClarificationStore = {
  getActive(chatId: number, now?: Date): Promise<PendingClarificationRecord | null>;
  save(input: SavePendingClarificationInput): Promise<PendingClarificationRecord>;
  transition(
    chatId: number,
    id: string,
    status: Exclude<PendingClarificationStatus, "active">,
    now?: Date
  ): Promise<PendingClarificationRecord | null>;
  cancelAllActive(chatId: number, now?: Date): Promise<number>;
};

const inMemoryPending = new Map<string, PendingClarificationRecord>();

export function clearPendingClarificationsForTest(): void {
  inMemoryPending.clear();
}

function clampTtlMs(ttlMs?: number): number {
  if (typeof ttlMs !== "number" || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    return DEFAULT_PENDING_CLARIFICATION_TTL_MS;
  }
  return Math.max(1_000, Math.min(MAX_PENDING_CLARIFICATION_TTL_MS, Math.round(ttlMs)));
}

function mapRow(row: typeof pendingClarifications.$inferSelect): PendingClarificationRecord {
  return {
    id: row.id,
    chatId: row.chatId,
    kind: row.kind as PendingClarificationKind,
    status: row.status as PendingClarificationStatus,
    originalIntent: row.originalIntent,
    originalMessage: row.originalMessage,
    promptText: row.promptText,
    payload: (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>,
    repliedToMessageId: row.repliedToMessageId ?? null,
    ttlSeconds: row.ttlSeconds,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    expiresAt: row.expiresAt,
    resolvedAt: row.resolvedAt ?? null,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_TRANSITION_TARGETS = new Set<Exclude<PendingClarificationStatus, "active">>([
  "resolved",
  "cancelled",
  "superseded",
  "expired",
]);

export const defaultPendingClarificationStore: PendingClarificationStore = {
  async getActive(chatId, now = new Date()) {
    if (!isDatabaseConfigured) {
      let newest: PendingClarificationRecord | null = null;
      for (const [key, rec] of inMemoryPending.entries()) {
        if (rec.chatId !== chatId || rec.status !== "active") continue;
        if (rec.expiresAt.getTime() <= now.getTime()) {
          inMemoryPending.set(key, {
            ...rec,
            status: "expired",
            updatedAt: now,
            resolvedAt: now,
          });
          continue;
        }
        if (!newest || rec.createdAt.getTime() > newest.createdAt.getTime()) {
          newest = rec;
        }
      }
      return newest ? { ...newest, payload: { ...newest.payload } } : null;
    }

    await db
      .update(pendingClarifications)
      .set({ status: "expired", updatedAt: now, resolvedAt: now })
      .where(
        and(
          eq(pendingClarifications.chatId, chatId),
          eq(pendingClarifications.status, "active"),
          lte(pendingClarifications.expiresAt, now)
        )
      );

    const rows = await db
      .select()
      .from(pendingClarifications)
      .where(
        and(
          eq(pendingClarifications.chatId, chatId),
          eq(pendingClarifications.status, "active"),
          gt(pendingClarifications.expiresAt, now)
        )
      )
      .orderBy(desc(pendingClarifications.createdAt))
      .limit(1);
    return rows[0] ? mapRow(rows[0]) : null;
  },

  async save(input) {
    const now = input.now ?? new Date();
    const ttlMs = clampTtlMs(input.ttlMs);
    const expiresAt = new Date(now.getTime() + ttlMs);
    const ttlSeconds = Math.max(1, Math.round(ttlMs / 1000));
    const payload = input.payload ?? {};

    if (!isDatabaseConfigured) {
      for (const [key, rec] of inMemoryPending.entries()) {
        if (rec.chatId === input.chatId && rec.status === "active") {
          const nextStatus: PendingClarificationStatus =
            rec.expiresAt.getTime() <= now.getTime() ? "expired" : "superseded";
          inMemoryPending.set(key, {
            ...rec,
            status: nextStatus,
            updatedAt: now,
            resolvedAt: now,
          });
        }
      }
      const created: PendingClarificationRecord = {
        id: randomUUID(),
        chatId: input.chatId,
        kind: input.kind,
        status: "active",
        originalIntent: input.originalIntent,
        originalMessage: input.originalMessage.slice(0, 1000),
        promptText: input.promptText.slice(0, 1000),
        payload: { ...payload },
        repliedToMessageId: input.repliedToMessageId ?? null,
        ttlSeconds,
        createdAt: now,
        updatedAt: now,
        expiresAt,
        resolvedAt: null,
      };
      inMemoryPending.set(created.id, created);
      return { ...created, payload: { ...created.payload } };
    }

    return db.transaction(async (tx) => {
      await tx
        .update(pendingClarifications)
        .set({ status: "expired", updatedAt: now, resolvedAt: now })
        .where(
          and(
            eq(pendingClarifications.chatId, input.chatId),
            eq(pendingClarifications.status, "active"),
            lte(pendingClarifications.expiresAt, now)
          )
        );
      await tx
        .update(pendingClarifications)
        .set({ status: "superseded", updatedAt: now, resolvedAt: now })
        .where(
          and(
            eq(pendingClarifications.chatId, input.chatId),
            eq(pendingClarifications.status, "active")
          )
        );
      const inserted = await tx
        .insert(pendingClarifications)
        .values({
          chatId: input.chatId,
          kind: input.kind,
          status: "active",
          originalIntent: input.originalIntent,
          originalMessage: input.originalMessage.slice(0, 1000),
          promptText: input.promptText.slice(0, 1000),
          payload,
          repliedToMessageId: input.repliedToMessageId ?? null,
          ttlSeconds,
          createdAt: now,
          updatedAt: now,
          expiresAt,
        })
        .returning();
      return mapRow(inserted[0]!);
    });
  },

  async transition(chatId, id, status, now = new Date()) {
    if (!ALLOWED_TRANSITION_TARGETS.has(status) || !UUID_RE.test(id)) {
      return null;
    }

    if (!isDatabaseConfigured) {
      const existing = inMemoryPending.get(id);
      if (!existing || existing.chatId !== chatId || existing.status !== "active") {
        return null;
      }
      if (existing.expiresAt.getTime() <= now.getTime() && status !== "expired") {
        inMemoryPending.set(id, {
          ...existing,
          status: "expired",
          updatedAt: now,
          resolvedAt: now,
        });
        return null;
      }
      const next: PendingClarificationRecord = {
        ...existing,
        status,
        updatedAt: now,
        resolvedAt: now,
      };
      inMemoryPending.set(id, next);
      return { ...next, payload: { ...next.payload } };
    }

    if (status === "expired") {
      const rows = await db
        .update(pendingClarifications)
        .set({ status: "expired", updatedAt: now, resolvedAt: now })
        .where(
          and(
            eq(pendingClarifications.id, id),
            eq(pendingClarifications.chatId, chatId),
            eq(pendingClarifications.status, "active")
          )
        )
        .returning();
      return rows[0] ? mapRow(rows[0]) : null;
    }

    const rows = await db
      .update(pendingClarifications)
      .set({ status, updatedAt: now, resolvedAt: now })
      .where(
        and(
          eq(pendingClarifications.id, id),
          eq(pendingClarifications.chatId, chatId),
          eq(pendingClarifications.status, "active"),
          gt(pendingClarifications.expiresAt, now)
        )
      )
      .returning();
    if (rows[0]) return mapRow(rows[0]);

    await db
      .update(pendingClarifications)
      .set({ status: "expired", updatedAt: now, resolvedAt: now })
      .where(
        and(
          eq(pendingClarifications.id, id),
          eq(pendingClarifications.chatId, chatId),
          eq(pendingClarifications.status, "active"),
          lte(pendingClarifications.expiresAt, now)
        )
      );
    return null;
  },

  async cancelAllActive(chatId, now = new Date()) {
    if (!isDatabaseConfigured) {
      let count = 0;
      for (const [key, rec] of inMemoryPending.entries()) {
        if (rec.chatId === chatId && rec.status === "active") {
          inMemoryPending.set(key, {
            ...rec,
            status: "cancelled",
            updatedAt: now,
            resolvedAt: now,
          });
          count += 1;
        }
      }
      return count;
    }

    const rows = await db
      .update(pendingClarifications)
      .set({ status: "cancelled", updatedAt: now, resolvedAt: now })
      .where(
        and(
          eq(pendingClarifications.chatId, chatId),
          eq(pendingClarifications.status, "active")
        )
      )
      .returning({ id: pendingClarifications.id });
    return rows.length;
  },
};

const PENDING_CANCEL_FILLER_RE = /^(?:oh|ok|okay|actually|well|hey|uh|um|please|thanks|thank\s+you)\b[\s,.:;-]*/i;
const PENDING_CANCEL_TRAILING_FILLER_RE = /[\s,.:;-]*\b(?:please|thanks|thank\s+you|for\s+now|then|anyway|actually)[!.?\s]*$/i;
const PENDING_CANCEL_ATOM_RE =
  /^(?:never\s*mind|nevermind|forget\s+(?:it|that|this|about\s+(?:it|that|this))|cancel\s+(?:that|this|it|pending|the\s+(?:pending\s+)?request|what\s+i\s+(?:just\s+)?(?:asked|said))|skip(?:\s+(?:it|that|this))?|don'?t\s+bother|stop(?:\s+(?:it|that|this))?|drop\s+(?:it|that|this)|actually\s+no|no\s+thanks|leave\s+(?:it|that|this)|abort(?:\s+(?:it|that|this))?)$/i;

export function isPendingCancellationMessage(text: string): boolean {
  const normalized = text
    .replace(/[\u2018\u2019\u2032\u02BC]/g, "'")
    .trim()
    .toLowerCase();
  if (!normalized) return false;
  if (PENDING_CANCEL_ATOM_RE.test(normalized.replace(/[!.?\s]+$/g, ""))) {
    return true;
  }
  const clauses = normalized
    .split(/(?:[,;]+|\s+[\u2013\u2014-]+\s+|\s+\band\b\s+|\s+\bjust\b\s+)/i)
    .map((part) => {
      let cleaned = part.replace(/[!.?\s]+$/g, "").trim();
      if (PENDING_CANCEL_ATOM_RE.test(cleaned)) return cleaned;
      cleaned = cleaned.replace(PENDING_CANCEL_TRAILING_FILLER_RE, "").trim();
      if (PENDING_CANCEL_ATOM_RE.test(cleaned)) return cleaned;
      while (PENDING_CANCEL_FILLER_RE.test(cleaned)) {
        const next = cleaned.replace(PENDING_CANCEL_FILLER_RE, "").trim();
        if (next === cleaned) break;
        cleaned = next;
        if (PENDING_CANCEL_ATOM_RE.test(cleaned)) return cleaned;
      }
      return cleaned;
    })
    .filter(Boolean);
  if (clauses.length === 0) return false;
  return clauses.every((clause) => PENDING_CANCEL_ATOM_RE.test(clause));
}

export function isCorrectionOrRefinementMessage(text: string): boolean {
  const trimmed = text.trim();
  return /^(?:actually\b|no[,\s]+(?:i\s+meant|only|just|make\s+it|use|not\s+that)|i\s+meant\b|instead[,\s]|only\s+(?:summari[sz]e|show|read|check|the\s+)|just\s+(?:summari[sz]e|show|the\s+)|make\s+it\b|change\s+(?:it|that)\s+to\b|use\s+(?:the\s+)?(?:first|second|third|fourth|fifth|\d+(?:st|nd|rd|th))\s+(?:one|option|document|story)\b)/i.test(
    trimmed
  );
}

const FRESH_NEWS_OR_BRIEF_RE =
  /\b(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:show|give|get|fetch|send|read|check|pull\s+up|bring\s+up)\s+(?:me\s+|us\s+)?(?:my\s+|the\s+|a\s+|some\s+|all\s+)?(?:(?:today'?s|yesterday'?s|latest|recent|current|new|daily|morning|evening|ai|tech|nigeria|nigerian|africa|african|quantum|science|security|world|global|opportunities?)\s+){0,3}(?:news(?:\s+(?:brief(?:ing)?|updates?|digest|summary|roundup))?|brief(?:ing)?|headlines?)\b/i;

export function isFreshUnrelatedCommand(text: string): boolean {
  const trimmed = text.replace(/[\u2018\u2019\u2032\u02BC]/g, "'").trim();
  if (!trimmed) return false;
  if (/^\/[a-z0-9_]+/i.test(trimmed)) return true;
  if (/^confirm\s+[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (FRESH_NEWS_OR_BRIEF_RE.test(lower)) {
    return true;
  }
  if (
    /\b(?:weather|forecast|temperature|what\s+ai\s+model|which\s+ai\s+model|your\s+capabilities|what\s+can\s+you\s+do|list\s+(?:my\s+)?reminders|what\s+topics\s+am\s+i\s+(?:monitoring|watching)|what'?s\s+(?:the\s+)?(?:latest\s+)?news|morning\s+brief|find\s+my\s+.+\s+document|search\s+(?:my\s+)?documents\s+for)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  if (/^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|goodbye|bye)[!.?\s]*$/i.test(lower)) {
    return true;
  }
  return false;
}

const ORDINAL_TOKENS: Record<string, number> = {
  first: 1,
  "1st": 1,
  one: 1,
  second: 2,
  "2nd": 2,
  two: 2,
  third: 3,
  "3rd": 3,
  three: 3,
  fourth: 4,
  "4th": 4,
  four: 4,
  fifth: 5,
  "5th": 5,
  five: 5,
  sixth: 6,
  "6th": 6,
  seventh: 7,
  "7th": 7,
  eighth: 8,
  "8th": 8,
  ninth: 9,
  "9th": 9,
  tenth: 10,
  "10th": 10,
};

export function extractOrdinalSelection(text: string): number | null {
  const trimmed = text.trim().toLowerCase();
  const bareNum = /^(?:no\.?\s*|#)?(\d{1,2})[!.?\s]*$/i.exec(trimmed);
  if (bareNum) {
    const n = Number(bareNum[1]);
    return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null;
  }
  const phrase =
    /\b(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th)\s*(?:one|option|choice|document|story|item|reminder|list)?\b/i.exec(
      trimmed
    ) ??
    /\b(?:option|number|item|choice|#)\s*(one|two|three|four|five|\d{1,2})\b/i.exec(trimmed);
  if (phrase) {
    const tok = phrase[1]!.toLowerCase();
    const mapped = ORDINAL_TOKENS[tok] ?? Number(tok);
    return Number.isInteger(mapped) && mapped >= 1 && mapped <= 20 ? mapped : null;
  }
  return null;
}

export function extractMultiSelectionIndices(text: string, maxCount: number): number[] {
  const lower = text.trim().toLowerCase();
  if (/^(?:both|both\s+of\s+them|all|all\s+of\s+them|those|them|those\s+options)[!.?\s]*$/i.test(lower)) {
    return Array.from({ length: Math.min(maxCount, 8) }, (_, i) => i + 1);
  }
  const found = new Set<number>();
  for (const m of lower.matchAll(/\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|\d{1,2})\b/g)) {
    const n = ORDINAL_TOKENS[m[1]!] ?? Number(m[1]);
    if (Number.isInteger(n) && n >= 1 && n <= maxCount) found.add(n);
  }
  return [...found].sort((a, b) => a - b);
}

export type DocumentCandidateSummary = {
  position: number;
  id: string;
  filename: string;
  excerpt?: string;
};

export function resolveDocumentCandidateFromReply(
  candidates: DocumentCandidateSummary[],
  replyText: string
): DocumentCandidateSummary | null {
  if (candidates.length === 0) return null;
  const trimmed = replyText.trim();
  const ordinal = extractOrdinalSelection(trimmed);
  if (ordinal !== null) {
    return candidates.find((c) => c.position === ordinal) ?? candidates[ordinal - 1] ?? null;
  }
  if (/^(?:that\s+one|this\s+one|the\s+document|yes|summarise\s+(?:it|that))$/i.test(trimmed)) {
    return candidates.length === 1 ? candidates[0]! : null;
  }
  const lower = trimmed.toLowerCase();
  const matched = candidates.filter((c) => {
    const fn = c.filename.toLowerCase();
    return (
      fn === lower ||
      fn.includes(lower) ||
      lower
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3)
        .some((w) => fn.includes(w))
    );
  });
  return matched.length === 1 ? matched[0]! : null;
}

export type PendingReminderDraft = {
  title?: string | null;
  dateExpression?: string | null;
  recurrence?: string | null;
  urgency?: string | null;
  notifyVia?: string | null;
  timeZone?: string | null;
  missingField?: "schedule" | "time" | "title" | "meridiem";
  partialHour?: number | null;
};

export function isLikelyScheduleFragment(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return (
    /\b(?:tomorrow|today|tonight|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun)\b/.test(
      lower
    ) ||
    /\b(?:in\s+\d+\s+(?:minutes?|mins?|hours?|hrs?|days?|weeks?))\b/.test(lower) ||
    /\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)\b/.test(lower) ||
    /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(lower) ||
    /\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s+(?:in\s+the\s+|at\s+)?(?:morning|afternoon|evening|night)\b/.test(
      lower
    ) ||
    /\b(?:at\s+(?:1[0-2]|[1-9])|morning|afternoon|evening|tonight|noon|midnight)\b/.test(lower) ||
    /^\d{4}-\d{2}-\d{2}/.test(lower)
  );
}

export function buildMergedReminderTextFromPending(
  draft: PendingReminderDraft,
  replyText: string
): string | null {
  const cleanReply = replyText.trim().replace(/^actually[,:\s]+/i, "").trim();
  if (!cleanReply) return null;

  const missing = draft.missingField ?? "schedule";
  const prefixFlags = [
    draft.urgency === "urgent" ? "urgent" : null,
    draft.recurrence && draft.recurrence !== "none" ? draft.recurrence : null,
  ]
    .filter(Boolean)
    .join(" ");

  if (missing === "title") {
    const schedule = draft.dateExpression?.trim() ?? "";
    if (!schedule) return null;
    return `Remind me ${prefixFlags} ${schedule} to ${cleanReply}`.replace(/\s+/g, " ").trim();
  }

  // Schedule/time/meridiem reply for an existing title
  const title = draft.title?.trim();
  if (!title) return null;

  const replyHasDay =
    /\b(?:today|tonight|tomorrow|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thurs|friday|fri|saturday|sat|sunday|sun|\d{4}-\d{2}-\d{2}|in\s+\d+\s+(?:minutes?|mins?|hours?|hrs?|days?|weeks?))\b/i.test(
      cleanReply
    );
  const replyHasExplicitClock =
    /\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)\b/i.test(cleanReply) ||
    /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(cleanReply) ||
    /\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s+(?:in\s+the\s+|at\s+)?(?:morning|afternoon|evening|night)\b/i.test(
      cleanReply
    ) ||
    /^(?:am|pm|in\s+the\s+morning|in\s+the\s+evening|at\s+night)$/i.test(cleanReply);

  let mergedSchedule = cleanReply;
  if (missing === "meridiem" && draft.partialHour && /^(?:am|pm|morning|evening|night|in\s+the\s+morning|in\s+the\s+evening|at\s+night)$/i.test(cleanReply)) {
    const period = /pm|evening|night/i.test(cleanReply) ? "pm" : "am";
    mergedSchedule = `${draft.dateExpression ? `${draft.dateExpression} ` : ""}at ${draft.partialHour}${period}`;
  } else if (!replyHasDay && draft.dateExpression && replyHasExplicitClock) {
    mergedSchedule = `${draft.dateExpression} ${cleanReply}`;
  }

  const channel =
    draft.notifyVia === "email"
      ? "via email"
      : draft.notifyVia === "both"
        ? "via telegram and email"
        : "";

  return `Remind me ${prefixFlags} ${mergedSchedule} to ${title} ${channel}`
    .replace(/\s+/g, " ")
    .trim();
}
