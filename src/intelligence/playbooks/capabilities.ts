import type { IntentId } from "../interaction/intent-contract.js";
import type { LoadedPlaybook, PlaybookRegistryEntry } from "./types.js";

export type RuntimeCapabilitySpec = {
  id: string;
  implemented: boolean;
  description: string;
};

/**
 * Authoritative runtime capability manifest for PIOS playbooks.
 * Only capabilities with `implemented: true` may satisfy an active playbook's
 * `requiredCapabilities` contract at validation or execution time.
 */
export const RUNTIME_CAPABILITY_MANIFEST: Readonly<Record<string, RuntimeCapabilitySpec>> = {
  // Core conversation & delivery
  telegram_reply: { id: "telegram_reply", implemented: true, description: "Reply to owner in Telegram" },
  conversation_context: { id: "conversation_context", implemented: true, description: "Owner-scoped conversation context and pending clarifications" },
  gemini_conversation: { id: "gemini_conversation", implemented: true, description: "Conversational AI generation with deterministic fallback" },
  gemini_analysis: { id: "gemini_analysis", implemented: true, description: "AI analysis/synthesis with stored-only fallback" },

  // News intelligence & acquisition
  stored_news: { id: "stored_news", implemented: true, description: "Query stored RSS/Atom news records" },
  brief_generation: { id: "brief_generation", implemented: true, description: "Build and persist daily/topic news briefs" },
  safe_article_fetch: { id: "safe_article_fetch", implemented: true, description: "SSRF-protected article fetching" },

  // Topic monitoring
  topic_watcher_store: { id: "topic_watcher_store", implemented: true, description: "Persist and delete owner topic watches" },
  keyword_matching: { id: "keyword_matching", implemented: true, description: "Normalized keyword matching on stored items" },

  // Document intelligence
  document_store: { id: "document_store", implemented: true, description: "Store uploaded owner documents" },
  document_search: { id: "document_search", implemented: true, description: "Search and excerpt stored owner documents" },
  document_delete: { id: "document_delete", implemented: true, description: "Confirmed owner document deletion" },

  // Reminder management
  reminder_store: { id: "reminder_store", implemented: true, description: "Persist, update, complete, and cancel reminders" },
  scheduler_delivery: { id: "scheduler_delivery", implemented: true, description: "Idempotent scheduled reminder delivery" },

  // Planned / unimplemented capabilities (tracked explicitly so active playbooks cannot claim them)
  job_discovery: { id: "job_discovery", implemented: false, description: "Career/job discovery integration (planned)" },
  career_profile_store: { id: "career_profile_store", implemented: false, description: "Career profile store (planned)" },
  cv_generation: { id: "cv_generation", implemented: false, description: "CV tailoring and generation (planned)" },
  scholarship_discovery: { id: "scholarship_discovery", implemented: false, description: "Scholarship discovery (planned)" },
  official_page_verification: { id: "official_page_verification", implemented: false, description: "Official scholarship page verification (planned)" },
  official_policy_sources: { id: "official_policy_sources", implemented: false, description: "Official Nigerian policy source tracking (planned)" },
  nigeria_source_curated_feeds: { id: "nigeria_source_curated_feeds", implemented: false, description: "Curated Nigerian policy feeds (planned)" },
  primary_ai_source_tracking: { id: "primary_ai_source_tracking", implemented: false, description: "Primary AI source tracking (planned)" },
  model_availability_check: { id: "model_availability_check", implemented: false, description: "Automated model release tracking (planned)" },
  paper_discovery: { id: "paper_discovery", implemented: false, description: "Automated paper discovery pipeline (planned)" },
  quantum_literature_tracking: { id: "quantum_literature_tracking", implemented: false, description: "Quantum literature tracking (planned)" },
  paper_library_store: { id: "paper_library_store", implemented: false, description: "Persistent research paper library (planned)" },
  doi_resolver: { id: "doi_resolver", implemented: false, description: "DOI bibliographic resolver (planned)" },
  semantic_paper_search: { id: "semantic_paper_search", implemented: false, description: "Semantic paper search (planned)" },
};

export const DESTRUCTIVE_INTENT_APPROVAL_MAP: Readonly<Partial<Record<IntentId, string>>> = {
  DELETE_DOCUMENT: "delete_document",
  CANCEL_REMINDER: "cancel_reminder",
  REMOVE_TOPIC_WATCH: "remove_topic_watch",
};

export function getRequiredApprovalForIntent(intent: IntentId): string | null {
  return DESTRUCTIVE_INTENT_APPROVAL_MAP[intent] ?? null;
}

export type CapabilityCheckResult = {
  passed: boolean;
  required: string[];
  missing: string[];
};

export function verifyPlaybookCapabilities(
  requiredCapabilities: readonly string[],
  manifest: Readonly<Record<string, RuntimeCapabilitySpec>> = RUNTIME_CAPABILITY_MANIFEST
): CapabilityCheckResult {
  const missing: string[] = [];
  for (const capability of requiredCapabilities) {
    const spec = manifest[capability];
    if (!spec || !spec.implemented) {
      missing.push(capability);
    }
  }
  return {
    passed: missing.length === 0,
    required: [...requiredCapabilities],
    missing,
  };
}

export type PlaybookExecutionGateResult =
  | {
      allowed: true;
      capabilityCheck: CapabilityCheckResult;
      approvalCheck: {
        required: string | null;
        declared: boolean;
        confirmed: boolean;
      };
      frontmatterValidated: true;
      validatedAssets: string[];
    }
  | {
      allowed: false;
      code:
        | "playbook_load_failed"
        | "playbook_inactive"
        | "intent_not_supported"
        | "capability_unavailable"
        | "approval_undeclared"
        | "approval_mismatch";
      reason: string;
      capabilityCheck: CapabilityCheckResult;
      approvalCheck: {
        required: string | null;
        declared: boolean;
        confirmed: boolean;
      };
    };

/**
 * Single authoritative runtime execution gate enforced for ALL playbooks
 * (both destructive and non-destructive) before creating an execution record
 * or invoking downstream capabilities.
 */
export function evaluatePlaybookExecutionGate(params: {
  intent: IntentId;
  playbookEntry: PlaybookRegistryEntry;
  loadedPlaybook: LoadedPlaybook | null;
  confirmedDestructiveAction?: string | null;
  capabilityManifest?: Readonly<Record<string, RuntimeCapabilitySpec>>;
}): PlaybookExecutionGateResult {
  const capabilityCheck = verifyPlaybookCapabilities(
    params.playbookEntry.requiredCapabilities,
    params.capabilityManifest
  );
  const requiredApproval = getRequiredApprovalForIntent(params.intent);
  const declaredApproval = requiredApproval
    ? params.playbookEntry.requiresOwnerApprovalFor.includes(requiredApproval)
    : false;
  const confirmed = Boolean(
    requiredApproval && params.confirmedDestructiveAction === requiredApproval
  );
  const approvalCheck = {
    required: requiredApproval,
    declared: declaredApproval,
    confirmed,
  };

  if (
    !params.loadedPlaybook ||
    !params.loadedPlaybook.frontmatter ||
    !Array.isArray(params.loadedPlaybook.frontmatter.intents)
  ) {
    return {
      allowed: false,
      code: "playbook_load_failed",
      reason: `Required playbook "${params.playbookEntry.id}" failed to load`,
      capabilityCheck,
      approvalCheck,
    };
  }

  if (
    params.playbookEntry.status !== "active" ||
    params.loadedPlaybook.frontmatter.status !== "active"
  ) {
    return {
      allowed: false,
      code: "playbook_inactive",
      reason: `Required playbook "${params.playbookEntry.id}" is inactive`,
      capabilityCheck,
      approvalCheck,
    };
  }

  if (
    !params.playbookEntry.intents.includes(params.intent) ||
    !params.loadedPlaybook.frontmatter.intents.includes(params.intent)
  ) {
    return {
      allowed: false,
      code: "intent_not_supported",
      reason: `Playbook "${params.playbookEntry.id}" does not declare support for intent "${params.intent}"`,
      capabilityCheck,
      approvalCheck,
    };
  }

  if (!capabilityCheck.passed) {
    return {
      allowed: false,
      code: "capability_unavailable",
      reason: `Required capability "${capabilityCheck.missing[0]}" is unavailable`,
      capabilityCheck,
      approvalCheck,
    };
  }

  if (requiredApproval && !declaredApproval) {
    return {
      allowed: false,
      code: "approval_undeclared",
      reason: `Playbook "${params.playbookEntry.id}" is missing required owner approval declaration "${requiredApproval}"`,
      capabilityCheck,
      approvalCheck,
    };
  }

  if (
    params.confirmedDestructiveAction !== null &&
    params.confirmedDestructiveAction !== undefined &&
    params.confirmedDestructiveAction !== requiredApproval
  ) {
    return {
      allowed: false,
      code: "approval_mismatch",
      reason: `Owner approval "${params.confirmedDestructiveAction}" does not match required action "${requiredApproval ?? "none"}"`,
      capabilityCheck,
      approvalCheck,
    };
  }

  return {
    allowed: true,
    capabilityCheck,
    approvalCheck,
    frontmatterValidated: true,
    validatedAssets: Array.isArray(params.loadedPlaybook.validatedAssets)
      ? [...params.loadedPlaybook.validatedAssets]
      : [],
  };
}
