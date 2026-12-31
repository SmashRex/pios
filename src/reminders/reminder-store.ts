import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { config, isDatabaseConfigured } from "../config.js";
import { db } from "../db/client.js";
import {
  reminders,
  type ReminderNotifyChannel,
  type ReminderRecurrence,
  type ReminderStatus,
  type ReminderUrgency,
} from "../db/schema.js";
import { advanceRecurrenceToFuture, isValidTimeZone } from "./reminder-parser.js";

export type ReminderRecord = {
  id: string;
  chatId: number;
  title: string;
  notes: string | null;
  dueAt: Date;
  timeZone: string;
  recurrence: ReminderRecurrence;
  status: ReminderStatus;
  urgency: ReminderUrgency;
  notifyVia: ReminderNotifyChannel;
  nextNotifyAt: Date | null;
  lastNotifiedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  deliveryAttempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export const MAX_REMINDER_DELIVERY_ATTEMPTS = 5;
export const DEFAULT_REMINDER_CLAIM_LEASE_MS = 5 * 60 * 1000;
export const REMINDER_RETRY_DELAYS_MS = [60_000, 120_000, 300_000, 600_000] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIVE_OR_PAUSED_STATUSES: ReminderStatus[] = ["pending", "paused"];
const COMPLETABLE_STATUSES: ReminderStatus[] = ["pending", "paused", "sent", "failed"];
const MUTABLE_STATUSES: ReminderStatus[] = ["pending", "paused", "sent", "failed"];

export function computeReminderRetryDelayMs(attempts: number): number {
  const index = Math.min(Math.max(0, attempts - 1), REMINDER_RETRY_DELAYS_MS.length - 1);
  return REMINDER_RETRY_DELAYS_MS[index]!;
}

const inMemoryReminders = new Map<string, ReminderRecord>();

export function clearInMemoryRemindersForTest(): void {
  inMemoryReminders.clear();
}

export async function createReminder(input: {
  chatId: number;
  title: string;
  notes?: string | null;
  dueAt: Date;
  timeZone?: string;
  recurrence?: ReminderRecurrence;
  urgency?: ReminderUrgency;
  notifyVia?: ReminderNotifyChannel;
}): Promise<ReminderRecord> {
  const title = input.title.trim().slice(0, 240);
  if (title.length < 2) throw new Error("Reminder title must be at least 2 characters");
  if (!(input.dueAt instanceof Date) || Number.isNaN(input.dueAt.getTime())) {
    throw new Error("Reminder dueAt must be a valid date");
  }
  const candidateTz = input.timeZone ?? (config.OWNER_TIME_ZONE || "Africa/Lagos");
  if (!isValidTimeZone(candidateTz)) {
    throw new Error(`Invalid reminder timezone: ${candidateTz}`);
  }
  const timeZone = candidateTz;
  const recurrence = input.recurrence ?? "none";
  const urgency = input.urgency ?? "normal";
  const notifyVia = input.notifyVia ?? "telegram";

  if (!isDatabaseConfigured) {
    const now = new Date();
    const record: ReminderRecord = {
      id: randomUUID(),
      chatId: input.chatId,
      title,
      notes: input.notes?.trim() || null,
      dueAt: input.dueAt,
      timeZone,
      recurrence,
      status: "pending",
      urgency,
      notifyVia,
      nextNotifyAt: input.dueAt,
      lastNotifiedAt: null,
      completedAt: null,
      cancelledAt: null,
      deliveryAttempts: 0,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    };
    inMemoryReminders.set(record.id, record);
    return { ...record };
  }

  const inserted = await db
    .insert(reminders)
    .values({
      chatId: input.chatId,
      title,
      notes: input.notes?.trim() || null,
      dueAt: input.dueAt,
      timeZone,
      recurrence,
      status: "pending",
      urgency,
      notifyVia,
      nextNotifyAt: input.dueAt,
    })
    .returning();
  return inserted[0]!;
}

export async function listReminders(
  chatId: number,
  options: { statuses?: ReminderStatus[]; limit?: number } = {}
): Promise<ReminderRecord[]> {
  const statuses = options.statuses ?? ["pending", "paused"];
  const limit = Math.max(1, Math.min(50, options.limit ?? 20));
  if (!isDatabaseConfigured) {
    return [...inMemoryReminders.values()]
      .filter((r) => r.chatId === chatId && statuses.includes(r.status))
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
  return db
    .select()
    .from(reminders)
    .where(and(eq(reminders.chatId, chatId), inArray(reminders.status, statuses)))
    .orderBy(asc(reminders.dueAt))
    .limit(limit);
}

export async function getReminderById(chatId: number, id: string): Promise<ReminderRecord | null> {
  if (!UUID_RE.test(id)) return null;
  if (!isDatabaseConfigured) {
    const found = inMemoryReminders.get(id);
    return found && found.chatId === chatId ? { ...found } : null;
  }
  const rows = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.chatId, chatId), eq(reminders.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function findReminderByReference(
  chatId: number,
  options: { id?: string | null; query?: string | null; position?: number | null; allowInactive?: boolean }
): Promise<
  | { status: "resolved"; reminder: ReminderRecord }
  | { status: "stale"; reminder: ReminderRecord }
  | { status: "not_found" }
  | { status: "ambiguous"; matches: ReminderRecord[] }
> {
  if (options.id) {
    const exact = await getReminderById(chatId, options.id);
    if (!exact) return { status: "not_found" };
    if (!options.allowInactive && exact.status !== "pending" && exact.status !== "paused") {
      return { status: "stale", reminder: exact };
    }
    return { status: "resolved", reminder: exact };
  }

  const active = await listReminders(chatId, { statuses: ["pending", "paused"], limit: 50 });
  if (active.length === 0) return { status: "not_found" };

  if (options.position && options.position >= 1 && options.position <= active.length) {
    return { status: "resolved", reminder: active[options.position - 1]! };
  }

  if (options.query?.trim()) {
    const q = options.query.trim().toLowerCase();
    const matches = active.filter((r) => r.title.toLowerCase().includes(q));
    if (matches.length === 1) return { status: "resolved", reminder: matches[0]! };
    if (matches.length > 1) return { status: "ambiguous", matches };
    return { status: "not_found" };
  }

  return { status: "not_found" };
}

export async function updateReminderSchedule(
  chatId: number,
  id: string,
  patch: {
    title?: string;
    dueAt?: Date;
    timeZone?: string;
    recurrence?: ReminderRecurrence;
    urgency?: ReminderUrgency;
    notifyVia?: ReminderNotifyChannel;
    status?: ReminderStatus;
  }
): Promise<ReminderRecord | null> {
  if (!UUID_RE.test(id)) return null;
  if (patch.dueAt !== undefined && (!(patch.dueAt instanceof Date) || Number.isNaN(patch.dueAt.getTime()))) {
    throw new Error("Updated reminder dueAt must be a valid date");
  }
  if (patch.timeZone !== undefined && !isValidTimeZone(patch.timeZone)) {
    throw new Error(`Invalid reminder timezone: ${patch.timeZone}`);
  }
  let sanitizedTitle: string | undefined;
  if (patch.title !== undefined) {
    sanitizedTitle = patch.title.trim().slice(0, 240);
    if (sanitizedTitle.length < 2) {
      throw new Error("Reminder title must be at least 2 characters");
    }
  }
  // Never allow transitioning to terminal statuses via updateReminderSchedule;
  // callers must use completeReminder / cancelReminder.
  if (patch.status === "completed" || patch.status === "cancelled" || patch.status === "sent" || patch.status === "failed") {
    return null;
  }

  const now = new Date();
  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(id);
    if (!current || current.chatId !== chatId) return null;
    if (current.status === "completed" || current.status === "cancelled") return null;
    if (patch.status === "paused" && !ACTIVE_OR_PAUSED_STATUSES.includes(current.status)) {
      return null;
    }
    if (
      patch.status === "pending" &&
      !patch.dueAt &&
      current.status !== "paused" &&
      current.status !== "pending"
    ) {
      return null;
    }

    const nextDue = patch.dueAt ?? current.dueAt;
    const nextStatus: ReminderStatus =
      patch.status === "paused"
        ? "paused"
        : patch.dueAt
          ? "pending"
          : patch.status ?? current.status;
    const nextNotifyAt =
      nextStatus === "paused"
        ? null
        : patch.dueAt
          ? patch.dueAt
          : patch.status === "pending" && current.status === "paused"
            ? current.dueAt
            : current.nextNotifyAt;
    const updated: ReminderRecord = {
      ...current,
      ...(sanitizedTitle !== undefined ? { title: sanitizedTitle } : {}),
      ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
      ...(patch.timeZone !== undefined ? { timeZone: patch.timeZone } : {}),
      ...(patch.recurrence !== undefined ? { recurrence: patch.recurrence } : {}),
      ...(patch.urgency !== undefined ? { urgency: patch.urgency } : {}),
      ...(patch.notifyVia !== undefined ? { notifyVia: patch.notifyVia } : {}),
      dueAt: nextDue,
      nextNotifyAt,
      status: nextStatus,
      deliveryAttempts: patch.dueAt ? 0 : current.deliveryAttempts,
      lastError: patch.dueAt ? null : current.lastError,
      updatedAt: now,
    };
    inMemoryReminders.set(id, updated);
    return { ...updated };
  }

  const existing = await getReminderById(chatId, id);
  if (!existing || existing.status === "completed" || existing.status === "cancelled") {
    return null;
  }
  if (patch.status === "paused" && !ACTIVE_OR_PAUSED_STATUSES.includes(existing.status)) {
    return null;
  }
  if (
    patch.status === "pending" &&
    !patch.dueAt &&
    existing.status !== "paused" &&
    existing.status !== "pending"
  ) {
    return null;
  }

  const nextStatus: ReminderStatus =
    patch.status === "paused"
      ? "paused"
      : patch.dueAt
        ? "pending"
        : patch.status ?? existing.status;

  const updateFields: Record<string, unknown> = {
    updatedAt: now,
    status: nextStatus,
  };
  if (sanitizedTitle !== undefined) updateFields.title = sanitizedTitle;
  if (patch.dueAt !== undefined) {
    updateFields.dueAt = patch.dueAt;
    updateFields.nextNotifyAt = nextStatus === "paused" ? null : patch.dueAt;
    updateFields.deliveryAttempts = 0;
    updateFields.lastError = null;
  } else if (nextStatus === "paused") {
    updateFields.nextNotifyAt = null;
  } else if (nextStatus === "pending" && existing.status === "paused") {
    updateFields.nextNotifyAt = existing.dueAt;
  }
  if (patch.timeZone !== undefined) updateFields.timeZone = patch.timeZone;
  if (patch.recurrence !== undefined) updateFields.recurrence = patch.recurrence;
  if (patch.urgency !== undefined) updateFields.urgency = patch.urgency;
  if (patch.notifyVia !== undefined) updateFields.notifyVia = patch.notifyVia;

  const rows = await db
    .update(reminders)
    .set(updateFields)
    .where(
      and(
        eq(reminders.chatId, chatId),
        eq(reminders.id, id),
        inArray(reminders.status, MUTABLE_STATUSES)
      )
    )
    .returning();
  return rows[0] ?? null;
}

export async function completeReminder(chatId: number, id: string): Promise<ReminderRecord | null> {
  if (!UUID_RE.test(id)) return null;
  const now = new Date();
  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(id);
    if (!current || current.chatId !== chatId) return null;
    if (!COMPLETABLE_STATUSES.includes(current.status)) return null;
    const updated: ReminderRecord = {
      ...current,
      status: "completed",
      nextNotifyAt: null,
      completedAt: now,
      updatedAt: now,
    };
    inMemoryReminders.set(id, updated);
    return { ...updated };
  }
  const rows = await db
    .update(reminders)
    .set({ status: "completed", nextNotifyAt: null, completedAt: now, updatedAt: now })
    .where(
      and(
        eq(reminders.chatId, chatId),
        eq(reminders.id, id),
        inArray(reminders.status, COMPLETABLE_STATUSES)
      )
    )
    .returning();
  return rows[0] ?? null;
}

export async function cancelReminder(
  chatId: number,
  id: string,
  expected?: { title?: string; status?: ReminderStatus; dueAt?: Date }
): Promise<ReminderRecord | null> {
  if (!UUID_RE.test(id)) return null;
  if (expected?.title !== undefined && !expected.title.trim()) return null;
  if (expected?.status !== undefined && !expected.status.trim()) return null;
  if (expected?.status === "completed" || expected?.status === "cancelled") return null;

  const now = new Date();
  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(id);
    if (!current || current.chatId !== chatId) return null;
    if (current.status === "completed" || current.status === "cancelled") return null;
    if (!expected?.status && !ACTIVE_OR_PAUSED_STATUSES.includes(current.status)) return null;
    if (expected?.title !== undefined && current.title !== expected.title) return null;
    if (expected?.status !== undefined && current.status !== expected.status) return null;
    if (expected?.dueAt && current.dueAt.getTime() !== expected.dueAt.getTime()) return null;
    const updated: ReminderRecord = {
      ...current,
      status: "cancelled",
      nextNotifyAt: null,
      cancelledAt: now,
      updatedAt: now,
    };
    inMemoryReminders.set(id, updated);
    return { ...updated };
  }

  const conditions = [
    eq(reminders.chatId, chatId),
    eq(reminders.id, id),
    inArray(reminders.status, expected?.status ? [expected.status] : ACTIVE_OR_PAUSED_STATUSES),
  ];
  if (expected?.title !== undefined) conditions.push(eq(reminders.title, expected.title));
  if (expected?.dueAt) conditions.push(eq(reminders.dueAt, expected.dueAt));
  const rows = await db
    .update(reminders)
    .set({ status: "cancelled", nextNotifyAt: null, cancelledAt: now, updatedAt: now })
    .where(and(...conditions))
    .returning();
  return rows[0] ?? null;
}

export async function deleteReminder(chatId: number, id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false;
  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(id);
    if (!current || current.chatId !== chatId) return false;
    return inMemoryReminders.delete(id);
  }
  const deleted = await db
    .delete(reminders)
    .where(and(eq(reminders.chatId, chatId), eq(reminders.id, id)))
    .returning({ id: reminders.id });
  return deleted.length > 0;
}

export async function claimDueReminders(
  limit = 20,
  now: Date = new Date(),
  options: { leaseMs?: number } = {}
): Promise<ReminderRecord[]> {
  const leaseMs =
    typeof options.leaseMs === "number" && Number.isFinite(options.leaseMs) && options.leaseMs > 0
      ? options.leaseMs
      : DEFAULT_REMINDER_CLAIM_LEASE_MS;
  const leaseUntil = new Date(now.getTime() + leaseMs);

  if (!isDatabaseConfigured) {
    const due = [...inMemoryReminders.values()]
      .filter((r) =>
        r.status === "pending"
        && r.deliveryAttempts < MAX_REMINDER_DELIVERY_ATTEMPTS
        && r.nextNotifyAt
        && r.nextNotifyAt.getTime() <= now.getTime()
      )
      .sort((a, b) => a.nextNotifyAt!.getTime() - b.nextNotifyAt!.getTime())
      .slice(0, limit);
    const claimed: ReminderRecord[] = [];
    for (const r of due) {
      const updated: ReminderRecord = {
        ...r,
        deliveryAttempts: r.deliveryAttempts + 1,
        nextNotifyAt: leaseUntil,
        updatedAt: now,
      };
      inMemoryReminders.set(r.id, updated);
      claimed.push({ ...updated });
    }
    return claimed;
  }

  return db.transaction(async (tx) => {
    const selected = await tx.execute(sql`
      SELECT id
      FROM reminders
      WHERE status = 'pending'
        AND next_notify_at IS NOT NULL
        AND next_notify_at <= ${now}
        AND delivery_attempts < ${MAX_REMINDER_DELIVERY_ATTEMPTS}
      ORDER BY next_notify_at ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    `);
    const ids = selected.rows.map((row) => (row as { id: string }).id);
    if (ids.length === 0) return [];
    const claimed = await tx
      .update(reminders)
      .set({
        deliveryAttempts: sql`${reminders.deliveryAttempts} + 1`,
        nextNotifyAt: leaseUntil,
        updatedAt: now,
      })
      .where(inArray(reminders.id, ids))
      .returning();
    return claimed;
  });
}

export async function finalizeReminderDelivery(
  reminder: ReminderRecord,
  outcome: { ok: boolean; error?: string | null; now?: Date; retryDelayMs?: number }
): Promise<void> {
  const now = outcome.now ?? new Date();
  const nextOccurrence =
    reminder.recurrence !== "none"
      ? advanceRecurrenceToFuture(reminder.dueAt, reminder.recurrence, reminder.timeZone, now)
      : null;

  const retryLimitReached = reminder.deliveryAttempts >= MAX_REMINDER_DELIVERY_ATTEMPTS;
  const shouldAdvanceRecurring =
    reminder.recurrence !== "none" && Boolean(nextOccurrence) && (outcome.ok || retryLimitReached);

  const nextStatus: ReminderStatus = outcome.ok
    ? (shouldAdvanceRecurring ? "pending" : "sent")
    : retryLimitReached
      ? (shouldAdvanceRecurring ? "pending" : "failed")
      : "pending";
  const nextDue = shouldAdvanceRecurring && nextOccurrence ? nextOccurrence : reminder.dueAt;
  const retryDelayMs =
    typeof outcome.retryDelayMs === "number" && Number.isFinite(outcome.retryDelayMs) && outcome.retryDelayMs >= 0
      ? outcome.retryDelayMs
      : computeReminderRetryDelayMs(reminder.deliveryAttempts);
  const nextNotifyAt = outcome.ok
    ? (shouldAdvanceRecurring ? nextOccurrence : null)
    : retryLimitReached
      ? (shouldAdvanceRecurring ? nextOccurrence : null)
      : new Date(now.getTime() + retryDelayMs);
  const nextAttempts = shouldAdvanceRecurring ? 0 : reminder.deliveryAttempts;
  const nextError = outcome.ok ? null : (outcome.error?.slice(0, 300) ?? null);

  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(reminder.id);
    if (!current || current.status !== "pending") return;
    inMemoryReminders.set(reminder.id, {
      ...current,
      status: nextStatus,
      dueAt: nextDue,
      nextNotifyAt,
      deliveryAttempts: nextAttempts,
      lastNotifiedAt: outcome.ok ? now : current.lastNotifiedAt,
      lastError: nextError,
      updatedAt: now,
    });
    return;
  }

  await db
    .update(reminders)
    .set({
      status: nextStatus,
      dueAt: nextDue,
      nextNotifyAt,
      deliveryAttempts: nextAttempts,
      lastNotifiedAt: outcome.ok ? now : reminder.lastNotifiedAt,
      lastError: nextError,
      updatedAt: now,
    })
    .where(and(eq(reminders.id, reminder.id), eq(reminders.status, "pending")));
}

export async function listRecentReminders(chatId: number, limit = 10): Promise<ReminderRecord[]> {
  if (!isDatabaseConfigured) {
    return [...inMemoryReminders.values()]
      .filter((r) => r.chatId === chatId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
  return db
    .select()
    .from(reminders)
    .where(eq(reminders.chatId, chatId))
    .orderBy(desc(reminders.createdAt))
    .limit(limit);
}
