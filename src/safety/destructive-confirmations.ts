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
  const tokenHash = createHash("sha256").update(params.token.trim()).digest("hex");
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

  const key = `${params.chatId}:${params.token.trim()}`;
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
  const tokenHash = createHash("sha256").update(params.token.trim()).digest("hex");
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

  const key = `${params.chatId}:${params.token.trim()}`;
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
  if (isDatabaseConfigured) {
    const tokenHash = createHash("sha256").update(params.token.trim()).digest("hex");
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

  const key = `${params.chatId}:${params.token.trim()}`;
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

