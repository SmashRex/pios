import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { config, isDatabaseConfigured } from "../config.js";
import { db } from "../db/client.js";
import {
  reminders,
  type ReminderNotifyChannel,
  type ReminderRecurrence,
  type ReminderStatus,
  type ReminderUrgency,
} from "../db/schema.js";
import { advanceRecurrenceInstant } from "./reminder-parser.js";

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
  const timeZone = input.timeZone ?? (config.OWNER_TIME_ZONE || "Africa/Lagos");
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
    return record;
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
      .slice(0, limit);
  }
  return db
    .select()
    .from(reminders)
    .where(and(eq(reminders.chatId, chatId), inArray(reminders.status, statuses)))
    .orderBy(asc(reminders.dueAt))
    .limit(limit);
}

export async function getReminderById(chatId: number, id: string): Promise<ReminderRecord | null> {
  if (!isDatabaseConfigured) {
    const found = inMemoryReminders.get(id);
    return found && found.chatId === chatId ? found : null;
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
  options: { id?: string | null; query?: string | null; position?: number | null }
): Promise<{ status: "resolved"; reminder: ReminderRecord } | { status: "not_found" } | { status: "ambiguous"; matches: ReminderRecord[] }> {
  if (options.id) {
    const exact = await getReminderById(chatId, options.id);
    return exact ? { status: "resolved", reminder: exact } : { status: "not_found" };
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
  const now = new Date();
  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(id);
    if (!current || current.chatId !== chatId) return null;
    const updated: ReminderRecord = {
      ...current,
      ...patch,
      nextNotifyAt: patch.dueAt ?? current.nextNotifyAt,
      status: patch.dueAt && current.status === "sent" ? "pending" : (patch.status ?? current.status),
      updatedAt: now,
    };
    inMemoryReminders.set(id, updated);
    return updated;
  }

  const updateFields: Record<string, unknown> = {
    ...patch,
    updatedAt: now,
  };
  if (patch.dueAt) {
    updateFields.nextNotifyAt = patch.dueAt;
    if (!patch.status) updateFields.status = "pending";
  }

  const rows = await db
    .update(reminders)
    .set(updateFields)
    .where(and(eq(reminders.chatId, chatId), eq(reminders.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function completeReminder(chatId: number, id: string): Promise<ReminderRecord | null> {
  const now = new Date();
  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(id);
    if (!current || current.chatId !== chatId) return null;
    const updated: ReminderRecord = {
      ...current,
      status: "completed",
      nextNotifyAt: null,
      completedAt: now,
      updatedAt: now,
    };
    inMemoryReminders.set(id, updated);
    return updated;
  }
  const rows = await db
    .update(reminders)
    .set({ status: "completed", nextNotifyAt: null, completedAt: now, updatedAt: now })
    .where(and(eq(reminders.chatId, chatId), eq(reminders.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function cancelReminder(
  chatId: number,
  id: string,
  expected?: { title?: string; status?: ReminderStatus; dueAt?: Date }
): Promise<ReminderRecord | null> {
  const now = new Date();
  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(id);
    if (!current || current.chatId !== chatId) return null;
    if (expected?.title && current.title !== expected.title) return null;
    if (expected?.status && current.status !== expected.status) return null;
    if (expected?.dueAt && current.dueAt.getTime() !== expected.dueAt.getTime()) return null;
    const updated: ReminderRecord = {
      ...current,
      status: "cancelled",
      nextNotifyAt: null,
      cancelledAt: now,
      updatedAt: now,
    };
    inMemoryReminders.set(id, updated);
    return updated;
  }
  const conditions = [eq(reminders.chatId, chatId), eq(reminders.id, id)];
  if (expected?.title) conditions.push(eq(reminders.title, expected.title));
  if (expected?.status) conditions.push(eq(reminders.status, expected.status));
  if (expected?.dueAt) conditions.push(eq(reminders.dueAt, expected.dueAt));
  const rows = await db
    .update(reminders)
    .set({ status: "cancelled", nextNotifyAt: null, cancelledAt: now, updatedAt: now })
    .where(and(...conditions))
    .returning();
  return rows[0] ?? null;
}

export async function deleteReminder(chatId: number, id: string): Promise<boolean> {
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

export async function claimDueReminders(limit = 20, now: Date = new Date()): Promise<ReminderRecord[]> {
  if (!isDatabaseConfigured) {
    const due = [...inMemoryReminders.values()]
      .filter((r) =>
        r.status === "pending"
        && r.deliveryAttempts < 5
        && r.nextNotifyAt
        && r.nextNotifyAt.getTime() <= now.getTime()
      )
      .sort((a, b) => a.nextNotifyAt!.getTime() - b.nextNotifyAt!.getTime())
      .slice(0, limit);
    for (const r of due) {
      inMemoryReminders.set(r.id, {
        ...r,
        deliveryAttempts: r.deliveryAttempts + 1,
        nextNotifyAt: null,
        updatedAt: now,
      });
    }
    return due;
  }

  return db.transaction(async (tx) => {
    const selected = await tx.execute(sql`
      SELECT id
      FROM reminders
      WHERE status = 'pending'
        AND next_notify_at IS NOT NULL
        AND next_notify_at <= ${now}
        AND delivery_attempts < 5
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
        nextNotifyAt: null,
        updatedAt: now,
      })
      .where(inArray(reminders.id, ids))
      .returning();
    return claimed;
  });
}

export async function finalizeReminderDelivery(
  reminder: ReminderRecord,
  outcome: { ok: boolean; error?: string | null; now?: Date }
): Promise<void> {
  const now = outcome.now ?? new Date();
  const nextOccurrence =
    reminder.recurrence !== "none"
      ? advanceRecurrenceInstant(reminder.dueAt, reminder.recurrence, reminder.timeZone)
      : null;

  const retryLimitReached = reminder.deliveryAttempts >= 5;
  const nextStatus: ReminderStatus = outcome.ok
    ? (reminder.recurrence !== "none" && nextOccurrence ? "pending" : "sent")
    : retryLimitReached
      ? (reminder.recurrence !== "none" && nextOccurrence ? "pending" : "failed")
      : "pending";
  const nextDue =
    reminder.recurrence !== "none" && nextOccurrence && (!outcome.ok && retryLimitReached)
      ? nextOccurrence
      : nextOccurrence && outcome.ok
        ? nextOccurrence
        : reminder.dueAt;
  const nextNotifyAt =
    outcome.ok
      ? nextOccurrence
      : retryLimitReached
        ? nextOccurrence
        : reminder.dueAt;

  if (!isDatabaseConfigured) {
    const current = inMemoryReminders.get(reminder.id);
    if (!current) return;
    inMemoryReminders.set(reminder.id, {
      ...current,
      status: nextStatus,
      dueAt: nextDue,
      nextNotifyAt,
      lastNotifiedAt: outcome.ok ? now : current.lastNotifiedAt,
      lastError: outcome.error?.slice(0, 300) ?? null,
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
      lastNotifiedAt: outcome.ok ? now : reminder.lastNotifiedAt,
      lastError: outcome.error?.slice(0, 300) ?? null,
      updatedAt: now,
    })
    .where(eq(reminders.id, reminder.id));
}

export async function listRecentReminders(chatId: number, limit = 10): Promise<ReminderRecord[]> {
  if (!isDatabaseConfigured) {
    return [...inMemoryReminders.values()]
      .filter((r) => r.chatId === chatId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }
  return db
    .select()
    .from(reminders)
    .where(eq(reminders.chatId, chatId))
    .orderBy(desc(reminders.createdAt))
    .limit(limit);
}
