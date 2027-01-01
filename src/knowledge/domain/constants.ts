import type { AiDataSensitivity } from "../../ai/ai-provider.js";

/**
 * Canonical product domains from the 90-capability PIOS Document Intelligence vision.
 * Enforces explicit privacy/context boundaries across areas of life (CAP-073, CAP-074).
 */
export const KNOWLEDGE_DOMAINS = [
  "education",
  "career",
  "personal_admin",
  "projects",
  "work",
  "finance",
  "research",
  "relationships",
  "goals",
] as const;
export type KnowledgeDomain = (typeof KNOWLEDGE_DOMAINS)[number];

/**
 * Four-tier sensitivity classification aligned with Product Vision Section 16.1 (CAP-075).
 * Ordered strictly from least sensitive (index 0) to most sensitive (index 3).
 */
export const SENSITIVITY_LEVELS = [
  "general",
  "personal",
  "confidential",
  "highly_sensitive",
] as const;
export type KnowledgeSensitivity = (typeof SENSITIVITY_LEVELS)[number];

/** Maps Vision sensitivity labels deterministically onto PIOS's existing AI policy tiers. */
export const SENSITIVITY_TO_AI_TIER: Readonly<Record<KnowledgeSensitivity, AiDataSensitivity>> = {
  general: "standard",
  personal: "sensitive",
  confidential: "sensitive",
  highly_sensitive: "sensitive",
};

/**
 * Canonical 21 knowledge record types from Product Vision Section 5.2 (CAP-020).
 * Keeps entity-backed and typed-detail records distinct without losing provenance.
 */
export const KNOWLEDGE_RECORD_TYPES = [
  "person",
  "organization",
  "project",
  "course",
  "event",
  "task",
  "deadline",
  "preference",
  "fact",
  "decision",
  "commitment",
  "goal",
  "requirement",
  "document",
  "location",
  "contact",
  "financial_numeric",
  "research_topic",
  "conversation_reference",
  "source",
  "open_question",
] as const;
export type KnowledgeRecordType = (typeof KNOWLEDGE_RECORD_TYPES)[number];

/** Eleven-state review and approval lifecycle from Product Vision Section 17 (CAP-079). */
export const REVIEW_LIFECYCLE_STATES = [
  "received",
  "processing",
  "extracted",
  "needs_verification",
  "proposed",
  "awaiting_approval",
  "approved",
  "executed",
  "failed",
  "superseded",
  "archived",
] as const;
export type ReviewLifecycleState = (typeof REVIEW_LIFECYCLE_STATES)[number];

/** Six-state decision lifecycle from Product Vision Section 12.4 (CAP-065, CAP-068). */
export const DECISION_STATUSES = [
  "proposed",
  "under_consideration",
  "decided",
  "rejected",
  "superseded",
  "completed",
] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];

/** Source authority ladder used during conflict detection & reconciliation (CAP-087). */
export const SOURCE_AUTHORITY_LEVELS = [
  "owner_confirmed",
  "official_primary",
  "personal_note",
  "secondary_external",
  "forwarded_unverified",
  "ai_inference",
] as const;
export type SourceAuthorityLevel = (typeof SOURCE_AUTHORITY_LEVELS)[number];

/** Explicit epistemic states distinguishing facts, inferences, proposals & history. */
export const EPISTEMIC_STATES = [
  "stated_fact",
  "extracted_info",
  "ai_inference",
  "user_confirmed",
  "proposed",
  "decision",
  "conflict_unresolved",
  "superseded",
  "expired",
  "retracted",
] as const;
export type EpistemicState = (typeof EPISTEMIC_STATES)[number];

/** Document classification taxonomy from Product Vision Section 4.1 (CAP-010). */
export const DOCUMENT_CLASS_LABELS = [
  "academic_calendar",
  "lecture_timetable",
  "examination_timetable",
  "course_outline",
  "lecture_notes",
  "assignment_instructions",
  "project_guideline",
  "cv_resume",
  "certificate",
  "invoice_receipt",
  "letter",
  "meeting_minutes",
  "report",
  "contract_agreement",
  "personal_notes",
  "research_paper",
  "financial_statement",
  "unclassified_mixed",
] as const;
export type DocumentClassLabel = (typeof DOCUMENT_CLASS_LABELS)[number];

/**
 * Explicit zero-cost storage decision (K0 Batch 2).
 * Cloudflare R2 requires a payment method on file and bills post-paid overages without
 * a hard automatic spending stop, so it MUST remain disabled under the ₦0 budget.
 */
export const R2_STATUS = "DISABLED_PENDING_ZERO_COST_VERIFICATION" as const;
export type R2Status = typeof R2_STATUS;

/** Approved ingestion source categories with distinct byte-size ceilings. */
export const INGESTION_SOURCES = ["telegram", "google_drive", "direct_approved"] as const;
export type IngestionSource = (typeof INGESTION_SOURCES)[number];

/**
 * Approved initial configurable limits (strict ₦0 budget profile).
 * Policy (Batch 2):
 *   - Telegram incoming files: max 20 MB (public api.telegram.org getFile hard cap; no Local Bot API server).
 *   - Other approved ingestion sources (including Google Drive): max 50 MB.
 *   - Batch limit: max 5 files and 200 MB combined total.
 */
export const DEFAULT_KNOWLEDGE_LIMITS = {
  telegramMaxFileBytes: 20 * 1024 * 1024, // 20 MB hard cap for Telegram incoming files
  telegramPublicDownloadCapBytes: 20 * 1024 * 1024, // alias for backward compatibility
  otherSourceMaxFileBytes: 50 * 1024 * 1024, // 50 MB ceiling for Google Drive & approved sources
  maxSingleFileBytes: 50 * 1024 * 1024, // overall non-Telegram ceiling
  maxFilesPerBatch: 5,
  maxBatchTotalBytes: 200 * 1024 * 1024, // 200 MB combined batch cap
  deletedFileRecoveryDays: 30,
  dailyBackupRetentionCount: 7,
  weeklyBackupRetentionCount: 4,
} as const;

export function getMaxFileBytesForSource(source: IngestionSource): number {
  return source === "telegram"
    ? DEFAULT_KNOWLEDGE_LIMITS.telegramMaxFileBytes
    : DEFAULT_KNOWLEDGE_LIMITS.otherSourceMaxFileBytes;
}

export function formatIngestionSourceLabel(source: IngestionSource): string {
  switch (source) {
    case "telegram":
      return "Telegram incoming files";
    case "google_drive":
      return "Google Drive";
    case "direct_approved":
      return "approved direct ingestion";
  }
}

export function formatBytesAsMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
}
