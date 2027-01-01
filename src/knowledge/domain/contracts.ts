import { z } from "zod";
import {
  DECISION_STATUSES,
  DEFAULT_KNOWLEDGE_LIMITS,
  EPISTEMIC_STATES,
  KNOWLEDGE_DOMAINS,
  KNOWLEDGE_RECORD_TYPES,
  REVIEW_LIFECYCLE_STATES,
  SENSITIVITY_LEVELS,
  SOURCE_AUTHORITY_LEVELS,
  formatBytesAsMb,
  formatIngestionSourceLabel,
  getMaxFileBytesForSource,
  type IngestionSource,
} from "./constants.js";

/**
 * Evidence link schema enforcing the non-negotiable provenance invariant:
 * every link MUST reference at least one concrete immutable source pointer.
 */
export const evidenceLinkSchema = z
  .object({
    id: z.string().uuid(),
    ownerChatId: z.number().int().positive(),
    targetKind: z.enum([
      "knowledge_record",
      "entity",
      "relationship",
      "action_proposal",
      "document_version",
    ]),
    targetId: z.string().min(1),
    evidenceKind: z.enum([
      "document_segment",
      "telegram_message",
      "news_item",
      "web_snapshot",
      "owner_assertion",
      "external_api",
    ]),
    sourceId: z.string().uuid().nullable().optional(),
    versionId: z.string().uuid().nullable().optional(),
    segmentId: z.string().uuid().nullable().optional(),
    telegramChatId: z.number().int().nullable().optional(),
    telegramMessageId: z.number().int().nullable().optional(),
    newsItemId: z.string().uuid().nullable().optional(),
    quoteText: z.string().max(4000).nullable().optional(),
    pageNumber: z.number().int().positive().nullable().optional(),
    sheetName: z.string().max(255).nullable().optional(),
    cellRef: z.string().max(64).nullable().optional(),
    stance: z.enum(["supports", "contradicts", "qualifies", "mentions", "supersedes"]),
  })
  .refine(
    (v) =>
      Boolean(
        v.segmentId ||
          v.versionId ||
          v.sourceId ||
          v.telegramMessageId !== null && v.telegramMessageId !== undefined ||
          v.newsItemId ||
          v.evidenceKind === "owner_assertion"
      ),
    { message: "EvidenceLink must include at least one concrete source pointer" }
  );
export type EvidenceLink = z.infer<typeof evidenceLinkSchema>;

export const knowledgeRecordHeaderSchema = z.object({
  id: z.string().uuid(),
  ownerChatId: z.number().int().positive(),
  recordType: z.enum(KNOWLEDGE_RECORD_TYPES),
  domain: z.enum(KNOWLEDGE_DOMAINS),
  sensitivity: z.enum(SENSITIVITY_LEVELS),
  epistemicState: z.enum(EPISTEMIC_STATES),
  authorityLevel: z.enum(SOURCE_AUTHORITY_LEVELS),
  statement: z.string().min(1).max(8000),
  sourceCreatedAt: z.string().datetime().nullable(),
  eventOccurredAt: z.string().datetime().nullable(),
  validFrom: z.string().datetime().nullable(),
  validTo: z.string().datetime().nullable(),
  recordedAt: z.string().datetime(),
  reviewAfterAt: z.string().datetime().nullable(),
});
export type KnowledgeRecordHeader = z.infer<typeof knowledgeRecordHeaderSchema>;

export const decisionDetailsSchema = z.object({
  recordId: z.string().uuid(),
  decisionStatus: z.enum(DECISION_STATUSES),
  rationale: z.string().max(4000).nullable(),
  alternativesConsidered: z.array(z.string().max(500)).max(25),
  decidedAt: z.string().datetime().nullable(),
});
export type DecisionDetails = z.infer<typeof decisionDetailsSchema>;

export const commitmentDetailsSchema = z.object({
  recordId: z.string().uuid(),
  commitmentKind: z.enum(["promise", "obligation", "plan", "idea"]),
  counterpartyEntityId: z.string().uuid().nullable(),
  dueAt: z.string().datetime().nullable(),
  fulfillmentStatus: z.enum(["open", "completed", "broken", "cancelled", "unknown"]),
  externalTaskRef: z.string().max(255).nullable(),
});
export type CommitmentDetails = z.infer<typeof commitmentDetailsSchema>;

export const goalDetailsSchema = z.object({
  recordId: z.string().uuid(),
  goalStatus: z.enum(["active", "paused", "achieved", "dropped"]),
  targetDate: z.string().datetime().nullable(),
  progressNote: z.string().max(2000).nullable(),
});
export type GoalDetails = z.infer<typeof goalDetailsSchema>;

export const actionProposalHeaderSchema = z.object({
  id: z.string().uuid(),
  ownerChatId: z.number().int().positive(),
  proposalKind: z.string().min(1).max(80),
  targetModule: z.enum(["reminders", "topic_watchers", "knowledge", "export", "tasks", "calendar"]),
  lifecycleState: z.enum(REVIEW_LIFECYCLE_STATES),
  externalResultId: z.string().max(255).nullable(),
});
export type ActionProposalHeader = z.infer<typeof actionProposalHeaderSchema>;

/** Replaceable object storage contract (Cloudflare R2 remains DISABLED pending zero-cost verification). */
export interface BlobStore {
  readonly backendName: "r2" | "local_dev_only" | "s3_compatible";
  isEnabled(): boolean;
  put(params: {
    ownerChatId: number;
    key: string;
    bytes: Uint8Array;
    contentType: string;
    sha256: string;
  }): Promise<{ key: string; byteSize: number; sha256: string }>;
  get(params: { ownerChatId: number; key: string }): Promise<Uint8Array | null>;
  delete(params: { ownerChatId: number; key: string }): Promise<{ deleted: boolean }>;
  exists(params: { ownerChatId: number; key: string }): Promise<boolean>;
}

/** Replaceable original-document library contract (Google Drive is the proposed initial library). */
export interface OriginalDocumentStore {
  readonly providerName: "google_drive" | "local_dev_only";
  isConfigured(): boolean;
  uploadOriginal(params: {
    ownerChatId: number;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    sha256: string;
  }): Promise<{ externalFileId: string; webViewRef: string | null; checksumVerified: boolean }>;
  downloadOriginal(params: { ownerChatId: number; externalFileId: string }): Promise<Uint8Array>;
  trashOriginal(params: { ownerChatId: number; externalFileId: string }): Promise<{ trashed: boolean }>;
}

/** Replaceable speech-to-text interface (TinyASR candidate or future free engine). */
export interface TranscriptionAdapter {
  readonly engineName: string;
  isAvailable(): boolean;
  transcribe(params: {
    audioBytes: Uint8Array;
    mimeType: string;
    languageHint?: string;
  }): Promise<
    | {
        ok: true;
        text: string;
        detectedLanguage: string | null;
        confidence: number | null;
        segments: Array<{ startMs: number; endMs: number; text: string; confidence: number | null }>;
      }
    | { ok: false; reason: string; unavailable: boolean }
  >;
}

/** Replaceable semantic vector index (backed by Neon pgvector in K4). */
export interface EmbeddingIndex {
  readonly providerName: "pgvector";
  readonly modelId: string;
  readonly dimensions: number;
  isConfigured(): boolean;
  upsert(params: {
    ownerChatId: number;
    targetKind: "segment" | "knowledge_record";
    targetId: string;
    vector: number[];
  }): Promise<void>;
  search(params: {
    ownerChatId: number;
    queryVector: number[];
    topK: number;
    domains?: readonly string[];
  }): Promise<Array<{ targetKind: "segment" | "knowledge_record"; targetId: string; score: number }>>;
}

export type BatchLimitValidationResult =
  | {
      ok: true;
      source: IngestionSource;
      effectiveSingleFileLimitBytes: number;
      fileCount: number;
      totalBytes: number;
      warnings: string[];
    }
  | {
      ok: false;
      source: IngestionSource;
      code:
        | "empty_batch"
        | "too_many_files"
        | "file_too_large"
        | "batch_too_large"
        | "invalid_file_size"
        | "telegram_public_download_cap_exceeded";
      reason: string;
    };

/**
 * Validates single-file and batch limits against the approved Batch 2 zero-cost policy:
 *   - Telegram incoming files: max 20 MB (cannot be bypassed; no Local Bot API server).
 *   - Other approved ingestion sources (incl. Google Drive): max 50 MB.
 *   - Batch ceiling: max 5 files and 200 MB combined total.
 * Defaults conservatively to "telegram" (stricter 20 MB limit) when source is omitted.
 */
export function validateBatchLimits(params: {
  fileSizesBytes: readonly number[];
  source?: IngestionSource;
  maxSingleFileBytes?: number;
  maxFilesPerBatch?: number;
  maxBatchTotalBytes?: number;
}): BatchLimitValidationResult {
  const source: IngestionSource = params.source ?? "telegram";
  const sourceCeiling = getMaxFileBytesForSource(source);
  const requestedSingle = params.maxSingleFileBytes;
  const maxSingle =
    typeof requestedSingle === "number" && Number.isFinite(requestedSingle) && requestedSingle > 0
      ? Math.min(requestedSingle, sourceCeiling)
      : sourceCeiling;

  const maxFiles = Math.min(
    params.maxFilesPerBatch ?? DEFAULT_KNOWLEDGE_LIMITS.maxFilesPerBatch,
    DEFAULT_KNOWLEDGE_LIMITS.maxFilesPerBatch
  );
  const maxTotal = Math.min(
    params.maxBatchTotalBytes ?? DEFAULT_KNOWLEDGE_LIMITS.maxBatchTotalBytes,
    DEFAULT_KNOWLEDGE_LIMITS.maxBatchTotalBytes
  );
  const sourceLabel = formatIngestionSourceLabel(source);

  if (params.fileSizesBytes.length === 0) {
    return {
      ok: false,
      source,
      code: "empty_batch",
      reason: "Batch must contain at least one file.",
    };
  }
  if (params.fileSizesBytes.length > maxFiles) {
    return {
      ok: false,
      source,
      code: "too_many_files",
      reason: `Batch from ${sourceLabel} has ${params.fileSizesBytes.length} files, exceeding the ${maxFiles}-file batch limit.`,
    };
  }

  let totalBytes = 0;
  const warnings: string[] = [];
  for (let i = 0; i < params.fileSizesBytes.length; i += 1) {
    const size = params.fileSizesBytes[i];
    if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) {
      return {
        ok: false,
        source,
        code: "invalid_file_size",
        reason: `File #${i + 1} from ${sourceLabel} has an invalid byte size.`,
      };
    }
    if (size > maxSingle) {
      const code =
        source === "telegram" ? "telegram_public_download_cap_exceeded" : "file_too_large";
      return {
        ok: false,
        source,
        code,
        reason: `File #${i + 1} (${formatBytesAsMb(size)}) exceeds the ${formatBytesAsMb(maxSingle)} limit for ${sourceLabel}.`,
      };
    }
    totalBytes += size;
  }

  if (totalBytes > maxTotal) {
    return {
      ok: false,
      source,
      code: "batch_too_large",
      reason: `Combined batch size (${formatBytesAsMb(totalBytes)}) from ${sourceLabel} exceeds the ${formatBytesAsMb(maxTotal)} total batch limit.`,
    };
  }

  return {
    ok: true,
    source,
    effectiveSingleFileLimitBytes: maxSingle,
    fileCount: params.fileSizesBytes.length,
    totalBytes,
    warnings,
  };
}
