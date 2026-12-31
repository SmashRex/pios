import { createHash, randomUUID } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { isDatabaseConfigured } from "../config.js";
import { db } from "../db/client.js";
import { destructiveConfirmations } from "../db/schema.js";

export type DestructiveAction =
  | "delete_document"
  | "cancel_reminder"
  | "remove_topic_watch";

export type DestructiveConfirmation = {
  token: string;
  chatId: number;
  action: DestructiveAction;
  targetId: string;
  targetLabel: string;
  expiresAt: Date;
  targetSnapshot: Record<string, unknown>;
};

const pendingConfirmations = new Map<string, DestructiveConfirmation>();

export function clearDestructiveConfirmationsForTest(): void {
  pendingConfirmations.clear();
}

export type TopicWatchSnapshotSource = {
  id: string;
  name: string;
  keywords: string[];
  enabled: boolean;
};

function normalizeKeywords(keywords: string[]): string[] {
  return [...keywords].map((keyword) => keyword.trim()).sort();
}

/**
 * Captures the complete security-relevant state of a topic watch for
 * confirmation snapshot verification prior to removal.
 */
export function buildTopicWatchSnapshot(watcher: TopicWatchSnapshotSource): Record<string, unknown> | null {
  if (
    typeof watcher.id !== "string" ||
    !watcher.id.trim() ||
    typeof watcher.name !== "string" ||
    !watcher.name.trim() ||
    !Array.isArray(watcher.keywords) ||
    watcher.keywords.length === 0 ||
    !watcher.keywords.every((keyword) => typeof keyword === "string" && keyword.trim().length > 0) ||
    typeof watcher.enabled !== "boolean"
  ) {
    return null;
  }
  return {
    id: watcher.id,
    name: watcher.name,
    keywords: normalizeKeywords(watcher.keywords),
    enabled: Boolean(watcher.enabled),
  };
}

/**
 * Returns true only when the current topic watch matches every captured
 * required snapshot field (id, name, keywords, and enabled state).
 * Incomplete or malformed snapshots fail closed.
 */
export function doesTopicWatchSnapshotMatch(
  watcher: TopicWatchSnapshotSource,
  snapshot: Record<string, unknown>
): boolean {
  if (!snapshot || typeof snapshot !== "object") return false;
  if (typeof snapshot.id !== "string" || !snapshot.id.trim() || watcher.id !== snapshot.id) {
    return false;
  }
  if (typeof snapshot.name !== "string" || !snapshot.name.trim() || watcher.name !== snapshot.name) {
    return false;
  }
  if (typeof snapshot.enabled !== "boolean" || Boolean(watcher.enabled) !== snapshot.enabled) {
    return false;
  }
  if (
    !Array.isArray(snapshot.keywords) ||
    snapshot.keywords.length === 0 ||
    !snapshot.keywords.every((value) => typeof value === "string" && value.trim().length > 0)
  ) {
    return false;
  }
  const expectedKeywords = normalizeKeywords(snapshot.keywords as string[]);
  const actualKeywords = normalizeKeywords(watcher.keywords);
  if (expectedKeywords.length !== actualKeywords.length) return false;
  return expectedKeywords.every((value, idx) => value === actualKeywords[idx]);
}

export type DocumentSnapshotSource = {
  id: string;
  filename: string;
  sha256: string;
  sizeBytes: number;
};

/**
 * Captures the complete security-relevant state of a document for
 * confirmation snapshot verification prior to deletion.
 */
export function buildDocumentSnapshot(
  document: DocumentSnapshotSource
): Record<string, unknown> | null {
  if (
    typeof document.id !== "string" ||
    !document.id.trim() ||
    typeof document.filename !== "string" ||
    !document.filename.trim() ||
    typeof document.sha256 !== "string" ||
    !document.sha256.trim() ||
    typeof document.sizeBytes !== "number" ||
    !Number.isFinite(document.sizeBytes) ||
    !Number.isInteger(document.sizeBytes) ||
    document.sizeBytes < 0
  ) {
    return null;
  }
  return {
    id: document.id,
    filename: document.filename,
    sha256: document.sha256,
    sizeBytes: document.sizeBytes,
  };
}

/**
 * Returns true only when the current document matches every captured required
 * snapshot field (id, filename, sha256, and sizeBytes). Incomplete or malformed
 * snapshots fail closed.
 */
export function doesDocumentSnapshotMatch(
  document: DocumentSnapshotSource,
  snapshot: Record<string, unknown>
): boolean {
  if (!snapshot || typeof snapshot !== "object") return false;
  if (typeof snapshot.id !== "string" || !snapshot.id.trim() || document.id !== snapshot.id) {
    return false;
  }
  if (
    typeof snapshot.filename !== "string" ||
    !snapshot.filename.trim() ||
    document.filename !== snapshot.filename
  ) {
    return false;
  }
  if (
    typeof snapshot.sha256 !== "string" ||
    !snapshot.sha256.trim() ||
    document.sha256 !== snapshot.sha256
  ) {
    return false;
  }
  if (
    typeof snapshot.sizeBytes !== "number" ||
    !Number.isFinite(snapshot.sizeBytes) ||
    !Number.isInteger(snapshot.sizeBytes) ||
    snapshot.sizeBytes < 0 ||
    document.sizeBytes !== snapshot.sizeBytes
  ) {
    return false;
  }
  return true;
}

export type ReminderSnapshotSource = {
  id: string;
  title: string;
  status: string;
  dueAt: Date;
};

/**
 * Captures the complete security-relevant state of a reminder for
 * confirmation snapshot verification prior to cancellation.
 */
export function buildReminderSnapshot(
  reminder: ReminderSnapshotSource
): Record<string, unknown> | null {
  if (
    typeof reminder.id !== "string" ||
    !reminder.id.trim() ||
    typeof reminder.title !== "string" ||
    !reminder.title.trim() ||
    typeof reminder.status !== "string" ||
    !reminder.status.trim() ||
    !(reminder.dueAt instanceof Date) ||
    Number.isNaN(reminder.dueAt.getTime())
  ) {
    return null;
  }
  return {
    id: reminder.id,
    title: reminder.title,
    status: reminder.status,
    dueAt: reminder.dueAt.toISOString(),
  };
}

/**
 * Returns true only when the current reminder matches every captured required
 * snapshot field (id, title, status, and dueAt ISO timestamp). Incomplete or
 * malformed snapshots fail closed.
 */
export function doesReminderSnapshotMatch(
  reminder: ReminderSnapshotSource,
  snapshot: Record<string, unknown>
): boolean {
  if (!snapshot || typeof snapshot !== "object") return false;
  if (typeof snapshot.id !== "string" || !snapshot.id.trim() || reminder.id !== snapshot.id) {
    return false;
  }
  if (typeof snapshot.title !== "string" || !snapshot.title.trim() || reminder.title !== snapshot.title) {
    return false;
  }
  if (
    typeof snapshot.status !== "string" ||
    !snapshot.status.trim() ||
    reminder.status !== snapshot.status
  ) {
    return false;
  }
  if (typeof snapshot.dueAt !== "string" || !snapshot.dueAt.trim()) {
    return false;
  }
  const parsedDueAt = new Date(snapshot.dueAt);
  if (Number.isNaN(parsedDueAt.getTime()) || parsedDueAt.toISOString() !== snapshot.dueAt) {
    return false;
  }
  if (!(reminder.dueAt instanceof Date) || Number.isNaN(reminder.dueAt.getTime())) {
    return false;
  }
  return reminder.dueAt.toISOString() === snapshot.dueAt;
}


export async function createDestructiveConfirmation(params: {
  chatId: number;
  action: DestructiveAction;
  targetId: string;
  targetLabel: string;
  targetSnapshot?: Record<string, unknown>;
  now?: Date;
  ttlMs?: number;
}): Promise<DestructiveConfirmation> {
  const now = params.now ?? new Date();
  const targetSnapshot = params.targetSnapshot ?? {};
  const confirmation: DestructiveConfirmation = {
    token: randomUUID(),
    chatId: params.chatId,
    action: params.action,
    targetId: params.targetId,
    targetLabel: params.targetLabel.slice(0, 160),
    expiresAt: new Date(now.getTime() + (params.ttlMs ?? 5 * 60_000)),
    targetSnapshot,
  };
  if (isDatabaseConfigured) {
    await db
      .delete(destructiveConfirmations)
      .where(and(
        eq(destructiveConfirmations.chatId, confirmation.chatId),
        lt(destructiveConfirmations.expiresAt, now)
      ));
    await db.insert(destructiveConfirmations).values({
      chatId: confirmation.chatId,
      tokenHash: createHash("sha256").update(confirmation.token).digest("hex"),
      action: confirmation.action,
      targetId: confirmation.targetId,
      targetLabel: confirmation.targetLabel,
      targetSnapshot,
      expiresAt: confirmation.expiresAt,
      createdAt: now,
    });
  } else {
    for (const [key, existing] of pendingConfirmations) {
      if (existing.chatId === confirmation.chatId && existing.expiresAt.getTime() <= now.getTime()) {
        pendingConfirmations.delete(key);
      }
    }
    pendingConfirmations.set(`${confirmation.chatId}:${confirmation.token}`, confirmation);
  }
  return confirmation;
}

export type ConfirmationConsumeResult =
  | { status: "confirmed"; confirmation: DestructiveConfirmation }
  | { status: "missing" }
  | { status: "expired"; confirmation: DestructiveConfirmation }
  | { status: "wrong_action"; confirmation: DestructiveConfirmation }
  | { status: "wrong_target"; confirmation: DestructiveConfirmation };

export type TokenConsumeResult =
  | { status: "confirmed"; confirmation: DestructiveConfirmation }
  | { status: "missing" }
  | { status: "expired"; confirmation: DestructiveConfirmation };

export async function peekDestructiveConfirmationByToken(params: {
  chatId: number;
  token: string;
  now?: Date;
}): Promise<TokenConsumeResult> {
  const now = params.now ?? new Date();
  const normalizedToken = params.token.trim().toLowerCase();
  const tokenHash = createHash("sha256").update(normalizedToken).digest("hex");
  if (isDatabaseConfigured) {
    const rows = await db
      .select()
      .from(destructiveConfirmations)
      .where(and(
        eq(destructiveConfirmations.chatId, params.chatId),
        eq(destructiveConfirmations.tokenHash, tokenHash)
      ))
      .limit(1);
    const record = rows[0];
    if (!record) return { status: "missing" };
    if (record.consumedAt) return { status: "missing" };
    if (record.expiresAt.getTime() <= now.getTime()) {
      return {
        status: "expired",
        confirmation: {
          token: params.token.trim(),
          chatId: record.chatId,
          action: record.action as DestructiveAction,
          targetId: record.targetId,
          targetLabel: record.targetLabel,
          expiresAt: record.expiresAt,
          targetSnapshot: record.targetSnapshot,
        },
      };
    }
    return {
      status: "confirmed",
      confirmation: {
        token: params.token.trim(),
        chatId: record.chatId,
        action: record.action as DestructiveAction,
        targetId: record.targetId,
        targetLabel: record.targetLabel,
        expiresAt: record.expiresAt,
        targetSnapshot: record.targetSnapshot,
      },
    };
  }

  const key = `${params.chatId}:${normalizedToken}`;
  const confirmation = pendingConfirmations.get(key);
  if (!confirmation) return { status: "missing" };
  if (now.getTime() >= confirmation.expiresAt.getTime()) {
    return { status: "expired", confirmation };
  }
  return { status: "confirmed", confirmation };
}

export async function consumeDestructiveConfirmationByToken(params: {
  chatId: number;
  token: string;
  now?: Date;
}): Promise<TokenConsumeResult> {
  const now = params.now ?? new Date();
  const normalizedToken = params.token.trim().toLowerCase();
  const tokenHash = createHash("sha256").update(normalizedToken).digest("hex");
  if (isDatabaseConfigured) {
    const updated = await db
      .update(destructiveConfirmations)
      .set({ consumedAt: now })
      .where(and(
        eq(destructiveConfirmations.chatId, params.chatId),
        eq(destructiveConfirmations.tokenHash, tokenHash),
        isNull(destructiveConfirmations.consumedAt),
        gt(destructiveConfirmations.expiresAt, now)
      ))
      .returning();
    if (updated[0]) {
      return {
        status: "confirmed",
        confirmation: {
          token: params.token.trim(),
          chatId: updated[0].chatId,
          action: updated[0].action as DestructiveAction,
          targetId: updated[0].targetId,
          targetLabel: updated[0].targetLabel,
          expiresAt: updated[0].expiresAt,
          targetSnapshot: updated[0].targetSnapshot,
        },
      };
    }
    const existing = await db
      .select()
      .from(destructiveConfirmations)
      .where(and(
        eq(destructiveConfirmations.chatId, params.chatId),
        eq(destructiveConfirmations.tokenHash, tokenHash)
      ))
      .limit(1);
    if (existing[0]) {
      if (existing[0].consumedAt) {
        return { status: "missing" };
      }
      if (existing[0].expiresAt.getTime() <= now.getTime()) {
        return {
          status: "expired",
          confirmation: {
            token: params.token.trim(),
            chatId: existing[0].chatId,
            action: existing[0].action as DestructiveAction,
            targetId: existing[0].targetId,
            targetLabel: existing[0].targetLabel,
            expiresAt: existing[0].expiresAt,
            targetSnapshot: existing[0].targetSnapshot,
          },
        };
      }
    }
    return { status: "missing" };
  }

  const key = `${params.chatId}:${normalizedToken}`;
  const confirmation = pendingConfirmations.get(key);
  if (!confirmation) return { status: "missing" };
  if ((params.now ?? new Date()).getTime() >= confirmation.expiresAt.getTime()) {
    pendingConfirmations.delete(key);
    return { status: "expired", confirmation };
  }
  pendingConfirmations.delete(key);
  return { status: "confirmed", confirmation };
}

export async function consumeDestructiveConfirmation(params: {
  chatId: number;
  token: string;
  action: DestructiveAction;
  targetId: string;
  now?: Date;
}): Promise<ConfirmationConsumeResult> {
  const now = params.now ?? new Date();
  const normalizedToken = params.token.trim().toLowerCase();
  if (isDatabaseConfigured) {
    const tokenHash = createHash("sha256").update(normalizedToken).digest("hex");
    const existing = await db
      .select()
      .from(destructiveConfirmations)
      .where(and(
        eq(destructiveConfirmations.chatId, params.chatId),
        eq(destructiveConfirmations.tokenHash, tokenHash)
      ))
      .limit(1);
    if (!existing[0]) return { status: "missing" };
    const record = existing[0];
    // Always evaluate consumed state before expiry, action, or target so a
    // previously consumed token consistently reports "missing" without leaking
    // stale lifecycle metadata.
    if (record.consumedAt) {
      return { status: "missing" };
    }
    if (record.expiresAt.getTime() <= now.getTime()) {
      return { status: "expired", confirmation: {
        token: params.token.trim(),
        chatId: record.chatId,
        action: record.action as DestructiveAction,
        targetId: record.targetId,
        targetLabel: record.targetLabel,
        expiresAt: record.expiresAt,
        targetSnapshot: record.targetSnapshot,
      } };
    }
    if (record.action !== params.action) {
      return { status: "wrong_action", confirmation: {
        token: params.token.trim(), chatId: record.chatId,
        action: record.action as DestructiveAction, targetId: record.targetId,
        targetLabel: record.targetLabel, expiresAt: record.expiresAt, targetSnapshot: record.targetSnapshot,
      } };
    }
    if (record.targetId !== params.targetId) {
      return { status: "wrong_target", confirmation: {
        token: params.token.trim(), chatId: record.chatId,
        action: record.action as DestructiveAction, targetId: record.targetId,
        targetLabel: record.targetLabel, expiresAt: record.expiresAt, targetSnapshot: record.targetSnapshot,
      } };
    }
    const updated = await db
      .update(destructiveConfirmations)
      .set({ consumedAt: now })
      .where(and(
        eq(destructiveConfirmations.id, record.id),
        isNull(destructiveConfirmations.consumedAt),
        gt(destructiveConfirmations.expiresAt, now),
        eq(destructiveConfirmations.action, params.action),
        eq(destructiveConfirmations.targetId, params.targetId)
      ))
      .returning();
    if (!updated[0]) return { status: "missing" };
    return { status: "confirmed", confirmation: {
      token: params.token.trim(), chatId: record.chatId,
      action: record.action as DestructiveAction, targetId: record.targetId,
      targetLabel: record.targetLabel, expiresAt: record.expiresAt, targetSnapshot: record.targetSnapshot,
    } };
  }

  const key = `${params.chatId}:${normalizedToken}`;
  const confirmation = pendingConfirmations.get(key);
  if (!confirmation) return { status: "missing" };

  if ((params.now ?? new Date()).getTime() >= confirmation.expiresAt.getTime()) {
    pendingConfirmations.delete(key);
    return { status: "expired", confirmation };
  }
  if (confirmation.action !== params.action) {
    return { status: "wrong_action", confirmation };
  }
  if (confirmation.targetId !== params.targetId) {
    return { status: "wrong_target", confirmation };
  }

  pendingConfirmations.delete(key);
  return { status: "confirmed", confirmation };
}

