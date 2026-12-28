import { z } from "zod";
import { intentIdSchema, type IntentId } from "../interaction/intent-contract.js";

export const playbookStatusSchema = z.enum(["active", "planned", "draft", "disabled"]);
export type PlaybookStatus = z.infer<typeof playbookStatusSchema>;

export const qualityCheckOutcomeSchema = z.enum(["passed", "needs_review", "failed"]);
export type QualityCheckOutcome = z.infer<typeof qualityCheckOutcomeSchema>;

export const executionStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "completed_with_warnings",
  "needs_review",
  "failed",
]);
export type ExecutionStatus = z.infer<typeof executionStatusSchema>;

export const playbookFrontmatterSchema = z.object({
  id: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/),
  name: z.string().min(2).max(120),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  status: playbookStatusSchema,
  description: z.string().min(5).max(500),
  intents: z.array(intentIdSchema).min(1),
});

export type PlaybookFrontmatter = z.infer<typeof playbookFrontmatterSchema>;

export type PlaybookRegistryEntry = {
  id: string;
  name: string;
  version: string;
  status: PlaybookStatus;
  description: string;
  relativePath: string;
  intents: IntentId[];
  requiredCapabilities: string[];
  toolboxAssetIds: string[];
  qualityCheckIds: string[];
  requiresOwnerApprovalFor: string[];
};

export type LoadedPlaybook = {
  registry: PlaybookRegistryEntry;
  frontmatter: PlaybookFrontmatter;
  body: string;
  filePath: string;
  validatedAssets: string[];
};

export type QualityCheckResult = {
  id: string;
  label: string;
  outcome: QualityCheckOutcome;
  evidence: string;
  humanReviewRequired?: boolean;
};

export type PlaybookExecutionRecord = {
  id: string;
  chatId: number | null;
  telegramUpdateId?: number | null;
  telegramMessageId?: number | null;
  durablyRecorded?: boolean;
  originalMessage?: string | null;
  normalizedMessage?: string | null;
  languageResourceVersion?: string | null;
  interpretationSource?: string | null;
  playbookId: string;
  playbookVersion: string;
  intent: string;
  inputSummary: Record<string, unknown>;
  capabilitiesInvoked: string[];
  status: ExecutionStatus;
  qualityChecks: QualityCheckResult[];
  deliveryStatus: "pending" | "delivered" | "failed" | "skipped" | "unknown";
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
};
