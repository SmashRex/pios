import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { isDatabaseConfigured } from "../../config.js";
import { db } from "../../db/client.js";
import { playbookExecutions } from "../../db/schema.js";
import { redactSensitiveText } from "../../security/redact-error.js";
import { deriveExecutionStatus } from "./validator.js";
import type {
  ExecutionStatus,
  PlaybookExecutionRecord,
  QualityCheckResult,
} from "./types.js";

const mockExecutions: PlaybookExecutionRecord[] = [];

export function isPlaybookDbPersistenceEnabled(): boolean {
  return (
    isDatabaseConfigured &&
    process.env.NODE_ENV !== "test" &&
    process.env.PIOS_DISABLE_DB_PERSISTENCE !== "true"
  );
}

export async function startPlaybookExecution(params: {
  chatId: number | null;
  telegramUpdateId?: number | null;
  telegramMessageId?: number | null;
  originalMessage?: string | null;
  normalizedMessage?: string | null;
  languageResourceVersion?: string | null;
  interpretationSource?: string | null;
  playbookId: string;
  playbookVersion: string;
  intent: string;
  inputSummary?: Record<string, unknown>;
  capabilitiesInvoked?: string[];
}): Promise<PlaybookExecutionRecord> {
  const id = randomUUID();
  const startedAt = new Date();
  const record: PlaybookExecutionRecord = {
    id,
    chatId: params.chatId,
    telegramUpdateId: params.telegramUpdateId ?? null,
    telegramMessageId: params.telegramMessageId ?? null,
    durablyRecorded: true,
    originalMessage: params.originalMessage ?? null,
    normalizedMessage: params.normalizedMessage ?? null,
    languageResourceVersion: params.languageResourceVersion ?? null,
    interpretationSource: params.interpretationSource ?? null,
    playbookId: params.playbookId,
    playbookVersion: params.playbookVersion,
    intent: params.intent,
    inputSummary: params.inputSummary ?? {},
    capabilitiesInvoked: params.capabilitiesInvoked ?? [],
    status: "running",
    qualityChecks: [],
    deliveryStatus: "pending",
    error: null,
    startedAt,
    finishedAt: null,
  };

  if (!isPlaybookDbPersistenceEnabled()) {
    mockExecutions.push(record);
    if (mockExecutions.length > 100) mockExecutions.shift();
    return record;
  }

  try {
    await db.insert(playbookExecutions).values({
      id: record.id,
      chatId: record.chatId,
      telegramUpdateId: record.telegramUpdateId ?? null,
      telegramMessageId: record.telegramMessageId ?? null,
      originalMessage: record.originalMessage ?? null,
      normalizedMessage: record.normalizedMessage ?? null,
      languageResourceVersion: record.languageResourceVersion ?? null,
      interpretationSource: record.interpretationSource ?? null,
      playbookId: record.playbookId,
      playbookVersion: record.playbookVersion,
      intent: record.intent,
      inputSummary: record.inputSummary,
      capabilitiesInvoked: record.capabilitiesInvoked,
      status: record.status,
      qualityChecks: [],
      deliveryStatus: "pending",
      startedAt,
    });
  } catch (err) {
    const pgError = err as { code?: string; detail?: string; cause?: { code?: string } };
    record.durablyRecorded = false;
    console.error(
      "[playbooks] execution start persistence failed:",
      JSON.stringify({
        sqlstate: pgError.code ?? pgError.cause?.code ?? null,
        detail: pgError.detail ? redactSensitiveText(pgError.detail, { maxLength: 300 }) : null,
        chatId: record.chatId,
        telegramUpdateId: record.telegramUpdateId ?? null,
        telegramMessageId: record.telegramMessageId ?? null,
        playbookId: record.playbookId,
        intent: record.intent,
      })
    );
  }

  return record;
}

export async function finishPlaybookExecution(
  record: PlaybookExecutionRecord,
  params: {
    capabilitiesInvoked?: string[];
    qualityChecks: QualityCheckResult[];
    deliveryStatus: "pending" | "delivered" | "failed" | "skipped" | "unknown";
    statusOverride?: ExecutionStatus;
    error?: string | null;
  }
): Promise<PlaybookExecutionRecord> {
  if (!record.durablyRecorded) {
    const finishedAt = new Date();
    return {
      ...record,
      capabilitiesInvoked: params.capabilitiesInvoked ?? record.capabilitiesInvoked,
      qualityChecks: params.qualityChecks,
      deliveryStatus: "skipped",
      status: params.error ? "failed" : params.statusOverride ?? deriveExecutionStatus(params.qualityChecks),
      error: params.error ?? "Execution was not durably recorded because start persistence failed",
      finishedAt,
    };
  }
  const finishedAt = new Date();
  const status: ExecutionStatus =
    params.error
      ? "failed"
      : params.statusOverride ?? deriveExecutionStatus(params.qualityChecks);

  const updated: PlaybookExecutionRecord = {
    ...record,
    capabilitiesInvoked: params.capabilitiesInvoked ?? record.capabilitiesInvoked,
    qualityChecks: params.qualityChecks,
    deliveryStatus: params.deliveryStatus,
    status,
    error: params.error ?? null,
    finishedAt,
  };

  if (!isPlaybookDbPersistenceEnabled()) {
    const idx = mockExecutions.findIndex((item) => item.id === record.id);
    if (idx >= 0) mockExecutions[idx] = updated;
    return updated;
  }

  try {
    await db
      .update(playbookExecutions)
      .set({
        capabilitiesInvoked: updated.capabilitiesInvoked,
        status: updated.status,
        qualityChecks: updated.qualityChecks,
        deliveryStatus: updated.deliveryStatus,
        error: updated.error,
        finishedAt,
      })
      .where(eq(playbookExecutions.id, record.id));
  } catch (err) {
    const finishErr = redactSensitiveText(err, { maxLength: 300 });
    console.warn("[playbooks] could not persist execution finish:", finishErr);
    return {
      ...updated,
      durablyRecorded: false,
      error: updated.error ?? `Execution finish persistence failed: ${finishErr}`,
    };
  }

  return updated;
}

export async function updatePlaybookDeliveryStatus(
  executionId: string,
  params: {
    deliveryStatus: "delivered" | "failed" | "skipped" | "unknown";
    error?: string | null;
  }
): Promise<void> {
  if (!isPlaybookDbPersistenceEnabled()) {
    const idx = mockExecutions.findIndex((item) => item.id === executionId);
    if (idx >= 0) {
      if (!mockExecutions[idx]!.durablyRecorded) return;
      mockExecutions[idx] = {
        ...mockExecutions[idx]!,
        deliveryStatus: params.deliveryStatus,
        ...(params.error !== undefined ? { error: params.error } : {}),
      };
    }
    return;
  }

  try {
    await db
      .update(playbookExecutions)
      .set({
        deliveryStatus: params.deliveryStatus,
        ...(params.error ? { error: params.error } : {}),
      })
      .where(eq(playbookExecutions.id, executionId));
  } catch (err) {
    console.warn("[playbooks] could not update delivery status:", redactSensitiveText(err));
  }
}

export function getRecentMockExecutions(): readonly PlaybookExecutionRecord[] {
  return mockExecutions;
}

export function clearMockExecutions(): void {
  mockExecutions.length = 0;
}
