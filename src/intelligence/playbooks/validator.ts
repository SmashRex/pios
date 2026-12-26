import type { ExecutionStatus, QualityCheckOutcome, QualityCheckResult } from "./types.js";

export function evaluateCheck(params: {
  id: string;
  label: string;
  condition: boolean;
  evidence: string;
  failOutcome?: "failed" | "needs_review";
  humanReviewRequired?: boolean;
}): QualityCheckResult {
  const outcome: QualityCheckOutcome = params.condition
    ? "passed"
    : params.failOutcome ?? "failed";
  return {
    id: params.id,
    label: params.label,
    outcome,
    evidence: params.evidence,
    ...(params.humanReviewRequired ? { humanReviewRequired: true } : {}),
  };
}

export function deriveExecutionStatus(checks: QualityCheckResult[]): ExecutionStatus {
  if (checks.length === 0) return "completed_with_warnings";
  if (checks.some((check) => check.outcome === "failed")) return "failed";
  if (checks.some((check) => check.outcome === "needs_review")) return "needs_review";
  return "completed";
}

export function verifyNewsBriefChecks(params: {
  briefId: string | null;
  storyCount: number;
  urlsValid: boolean;
  usedStoredOnly: boolean;
}): QualityCheckResult[] {
  const checks: QualityCheckResult[] = [
    evaluateCheck({
      id: "brief_persisted",
      label: "Brief ID recorded",
      condition: Boolean(params.briefId),
      evidence: params.briefId
        ? `Saved brief ID: ${params.briefId}`
        : "No saved brief ID returned",
      failOutcome: "needs_review",
    }),
    evaluateCheck({
      id: "story_count",
      label: "Stories present",
      condition: params.storyCount > 0,
      evidence: `${params.storyCount} stored story/stories included`,
      failOutcome: "needs_review",
    }),
    evaluateCheck({
      id: "source_urls_valid",
      label: "Valid source URLs associated",
      condition: params.urlsValid,
      evidence: params.urlsValid
        ? "All referenced items carry valid HTTP(S) URLs"
        : "One or more story URLs failed validation",
      failOutcome: "failed",
    }),
    evaluateCheck({
      id: "evidence_basis_disclosed",
      label: "Stored-only scope respected",
      condition: params.usedStoredOnly,
      evidence: "Results retrieved from stored RSS/Atom records only",
      failOutcome: "needs_review",
    }),
  ];
  return checks;
}

export function verifyStoryCheck(params: {
  storyFound: boolean;
  storyUrl: string | null;
  usedPageText: boolean;
  sourceDisclosed: boolean;
}): QualityCheckResult[] {
  const validUrl = Boolean(params.storyUrl && /^https?:\/\//i.test(params.storyUrl));
  return [
    evaluateCheck({
      id: "story_exists",
      label: "Referenced story exists in saved brief",
      condition: params.storyFound,
      evidence: params.storyFound
        ? "Resolved directly against saved brief items"
        : "Referenced story could not be found in persisted brief items",
      failOutcome: "failed",
    }),
    evaluateCheck({
      id: "source_url_valid",
      label: "Saved source URL verified",
      condition: validUrl,
      evidence: validUrl ? `Source URL verified: ${params.storyUrl}` : "Missing or invalid story URL",
      failOutcome: "failed",
    }),
    evaluateCheck({
      id: "evidence_basis_disclosed",
      label: "Article retrieval basis disclosed",
      condition: params.sourceDisclosed,
      evidence: params.usedPageText
        ? "Article text retrieved via safe HTTP fetch"
        : "Limited to stored headline and feed summary (disclosed)",
      failOutcome: "needs_review",
    }),
  ];
}

export function verifyDeliveryCheck(params: {
  attempted: boolean;
  delivered: boolean;
  detail: string;
}): QualityCheckResult {
  return evaluateCheck({
    id: "delivery_verified",
    label: "Delivery outcome verified",
    condition: params.attempted && params.delivered,
    evidence: params.detail,
    failOutcome: "failed",
  });
}

export function verifyDocumentSearchChecks(params: {
  query: string;
  matchedIds: string[];
}): QualityCheckResult[] {
  return [
    evaluateCheck({
      id: "document_query_valid",
      label: "Search query valid",
      condition: params.query.trim().length >= 2,
      evidence: `Query length: ${params.query.trim().length}`,
      failOutcome: "failed",
    }),
    evaluateCheck({
      id: "document_references_verified",
      label: "Matching document IDs verified",
      condition: params.matchedIds.length > 0,
      evidence:
        params.matchedIds.length > 0
          ? `Matched ${params.matchedIds.length} stored document(s): ${params.matchedIds.join(", ")}`
          : "No stored documents matched this search query",
      failOutcome: "needs_review",
    }),
  ];
}

export function verifyWatchChecks(params: {
  action: "list" | "create" | "remove";
  persistedId?: string | null;
  succeeded: boolean;
  detail: string;
}): QualityCheckResult[] {
  return [
    evaluateCheck({
      id: "watch_persistence_verified",
      label: `Topic watch ${params.action} verified`,
      condition: params.succeeded && (params.action !== "create" || Boolean(params.persistedId)),
      evidence: params.detail,
      failOutcome: "failed",
    }),
    evaluateCheck({
      id: "literal_matching_boundary",
      label: "Literal keyword matching disclosed",
      condition: true,
      evidence: "Current topic monitoring uses literal keyword matching on stored news items",
    }),
  ];
}

export function verifyReminderChecks(params: {
  action: "create" | "list" | "update" | "complete" | "cancel";
  persistedId?: string | null;
  succeeded: boolean;
  scheduleValid?: boolean;
  detail: string;
}): QualityCheckResult[] {
  return [
    evaluateCheck({
      id: "reminder_persistence_verified",
      label: `Reminder ${params.action} persisted`,
      condition: params.succeeded && (params.action === "list" || Boolean(params.persistedId)),
      evidence: params.detail,
      failOutcome: "failed",
    }),
    evaluateCheck({
      id: "reminder_schedule_verified",
      label: "Reminder schedule timezone verified",
      condition: params.scheduleValid ?? true,
      evidence: params.scheduleValid === false ? "Missing or ambiguous schedule time" : params.detail,
      failOutcome: "needs_review",
    }),
  ];
}

