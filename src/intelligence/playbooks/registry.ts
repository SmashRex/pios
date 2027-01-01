import { intentIdSchema, type IntentId } from "../interaction/intent-contract.js";
import {
  getMissingCapabilityApprovals,
  getRequiredApprovalForIntent,
  RUNTIME_CAPABILITY_MANIFEST,
  type RuntimeCapabilitySpec,
} from "./capabilities.js";
import { playbookStatusSchema, type PlaybookRegistryEntry } from "./types.js";

export const PLAYBOOK_REGISTRY: readonly PlaybookRegistryEntry[] = [
  {
    id: "general-conversation",
    name: "General Conversation",
    version: "1.0.0",
    status: "active",
    description: "Handles ordinary conversation, clarification, explanations and conversational follow-ups.",
    relativePath: "core/general-conversation.md",
    intents: [
      "GENERAL_CONVERSATION",
      "CONTINUE_STORY_DISCUSSION",
      "GET_SYSTEM_INFO",
      "UPDATE_STYLE_PREFERENCE",
    ],
    requiredCapabilities: ["telegram_reply", "conversation_context", "gemini_conversation"],
    toolboxAssetIds: ["quality-gate-checklist", "story-analysis-template", "resolved-intent-schema"],
    qualityCheckIds: ["context_checked", "honest_capability_boundary"],
    requiresOwnerApprovalFor: [],
    aiRequirements: {
      task: "conversation",
      minimumTier: "routine",
      sensitivity: "standard",
      outputContract: "text",
      canDefer: false,
      requiresClarificationOnFailure: false,
    },
  },
  {
    id: "news-intelligence",
    name: "News Intelligence",
    version: "1.0.0",
    status: "active",
    description: "Discovers, organises, analyses and communicates relevant news and developments.",
    relativePath: "intelligence/news-intelligence.md",
    intents: [
      "GET_GENERAL_NEWS_BRIEF",
      "GET_CATEGORY_NEWS",
      "GET_TOPIC_NEWS",
      "GET_NEWS_FOR_TIME_WINDOW",
      "GET_STORY_LINK",
      "EXPLAIN_STORY",
      "CONTINUE_STORY_DISCUSSION",
    ],
    requiredCapabilities: ["stored_news", "brief_generation", "safe_article_fetch", "gemini_analysis"],
    toolboxAssetIds: ["news-source-evaluation", "news-brief-template", "story-analysis-template", "quality-gate-checklist"],
    qualityCheckIds: ["stored_source_references", "time_window_valid", "evidence_basis_disclosed"],
    requiresOwnerApprovalFor: [],
    aiRequirements: {
      task: "brief_selection",
      requiredCapabilities: ["jsonMode"],
      minimumTier: "routine",
      sensitivity: "standard",
      outputContract: "json",
      canDefer: true,
      requiresClarificationOnFailure: false,
    },
  },
  {
    id: "topic-monitoring",
    name: "Topic Monitoring",
    version: "1.0.0",
    status: "active",
    description: "Monitors selected topics and reports relevant new developments.",
    relativePath: "intelligence/topic-monitoring.md",
    intents: ["LIST_TOPIC_WATCHES", "CREATE_TOPIC_WATCH", "REMOVE_TOPIC_WATCH"],
    requiredCapabilities: ["topic_watcher_store", "topic_watcher_delete", "keyword_matching"],
    toolboxAssetIds: ["news-source-evaluation", "quality-gate-checklist"],
    qualityCheckIds: ["watch_persistence_verified", "literal_matching_boundary"],
    requiresOwnerApprovalFor: ["delete_watch_if_ambiguous", "remove_topic_watch"],
    aiRequirements: {
      task: "classification",
      requiredCapabilities: ["jsonMode"],
      minimumTier: "routine",
      sensitivity: "standard",
      outputContract: "structured_schema",
      canDefer: false,
      requiresClarificationOnFailure: true,
    },
  },
  {
    id: "document-intelligence",
    name: "Document Intelligence",
    version: "1.0.0",
    status: "active",
    description: "Processes, searches and explains owner-provided documents.",
    relativePath: "knowledge/document-intelligence.md",
    intents: ["SEARCH_DOCUMENTS", "DELETE_DOCUMENT"],
    requiredCapabilities: ["document_store", "document_search", "document_delete"],
    toolboxAssetIds: ["quality-gate-checklist"],
    qualityCheckIds: ["document_references_verified", "deletion_verified"],
    requiresOwnerApprovalFor: ["delete_document"],
    aiRequirements: {
      task: "document_analysis",
      requiredCapabilities: ["documentAnalysis", "longContext"],
      minimumTier: "heavy",
      sensitivity: "sensitive",
      outputContract: "text",
      canDefer: true,
      requiresClarificationOnFailure: true,
    },
  },
  {
    id: "research-methodology",
    name: "Research Methodology",
    version: "1.0.0",
    status: "active",
    description: "Defines evidence-led research procedures used across PIOS.",
    relativePath: "core/research-methodology.md",
    intents: ["GET_RESEARCH_INFORMATION"],
    requiredCapabilities: ["stored_news", "document_search", "gemini_analysis"],
    toolboxAssetIds: ["news-source-evaluation", "quality-gate-checklist"],
    qualityCheckIds: ["evidence_basis_disclosed", "no_fabricated_citations"],
    requiresOwnerApprovalFor: [],
    aiRequirements: {
      task: "research_synthesis",
      requiredCapabilities: ["reasoning"],
      minimumTier: "heavy",
      // Public news/web research may use standard free-tier models; when stored owner document
      // matches are present, conversation-service.ts withholds doc excerpts from standard-tier prompts.
      sensitivity: "standard",
      outputContract: "text",
      canDefer: true,
      requiresClarificationOnFailure: false,
    },
  },
  {
    id: "reminder-management",
    name: "Reminder Management",
    version: "1.0.0",
    status: "active",
    description: "Creates, lists, updates, completes, cancels, and delivers time-zone aware reminders for the owner.",
    relativePath: "core/reminder-management.md",
    intents: [
      "CREATE_REMINDER",
      "LIST_REMINDERS",
      "UPDATE_REMINDER",
      "COMPLETE_REMINDER",
      "CANCEL_REMINDER",
    ],
    requiredCapabilities: ["reminder_store", "reminder_cancel", "scheduler_delivery", "telegram_reply"],
    toolboxAssetIds: ["quality-gate-checklist"],
    qualityCheckIds: ["reminder_persistence_verified", "reminder_schedule_verified"],
    requiresOwnerApprovalFor: ["cancel_reminder"],
    aiRequirements: {
      task: "structured_extraction",
      requiredCapabilities: ["structuredOutput"],
      minimumTier: "routine",
      sensitivity: "standard",
      outputContract: "structured_schema",
      canDefer: false,
      requiresClarificationOnFailure: true,
    },
  },
  {
    id: "career-intelligence",
    name: "Career Intelligence",
    version: "1.0.0",
    status: "planned",
    description: "Discovers career opportunities and evaluates them against the owner's verified professional profile.",
    relativePath: "opportunities/career-intelligence.md",
    intents: ["GET_CAREER_INFORMATION"],
    requiredCapabilities: ["job_discovery", "career_profile_store", "cv_generation"],
    toolboxAssetIds: [],
    qualityCheckIds: ["profile_evidence_verified", "owner_review_required"],
    requiresOwnerApprovalFor: ["submit_application", "overwrite_cv"],
  },
  {
    id: "scholarship-intelligence",
    name: "Scholarship Intelligence",
    version: "1.0.0",
    status: "planned",
    description: "Discovers and evaluates scholarships, fellowships and graduate opportunities.",
    relativePath: "opportunities/scholarship-intelligence.md",
    intents: ["GET_SCHOLARSHIP_INFORMATION"],
    requiredCapabilities: ["scholarship_discovery", "official_page_verification"],
    toolboxAssetIds: [],
    qualityCheckIds: ["official_source_verified", "deadline_supported"],
    requiresOwnerApprovalFor: [],
  },
  {
    id: "nigeria-intelligence",
    name: "Nigeria Intelligence",
    version: "1.0.0",
    status: "planned",
    description: "Monitors Nigerian technology, policy, digital infrastructure and innovation developments.",
    relativePath: "intelligence/nigeria-intelligence.md",
    intents: ["GET_NIGERIA_TECH_INFORMATION"],
    requiredCapabilities: ["official_policy_sources", "nigeria_source_curated_feeds"],
    toolboxAssetIds: [],
    qualityCheckIds: ["official_source_distinguished", "policy_status_verified"],
    requiresOwnerApprovalFor: [],
  },
  {
    id: "ai-intelligence",
    name: "AI Intelligence",
    version: "1.0.0",
    status: "planned",
    description: "Tracks and analyses artificial intelligence, agents, models and infrastructure.",
    relativePath: "intelligence/ai-intelligence.md",
    intents: ["GET_AI_INFORMATION"],
    requiredCapabilities: ["primary_ai_source_tracking", "model_availability_check"],
    toolboxAssetIds: [],
    qualityCheckIds: ["primary_source_identified"],
    requiresOwnerApprovalFor: [],
  },
  {
    id: "quantum-intelligence",
    name: "Quantum Intelligence",
    version: "1.0.0",
    status: "planned",
    description: "Monitors quantum computing and quantum machine learning research.",
    relativePath: "intelligence/quantum-intelligence.md",
    intents: ["GET_QUANTUM_INFORMATION"],
    requiredCapabilities: ["paper_discovery", "quantum_literature_tracking"],
    toolboxAssetIds: [],
    qualityCheckIds: ["primary_source_identified", "experimental_status_distinguished"],
    requiresOwnerApprovalFor: [],
  },
  {
    id: "research-library",
    name: "Research Library",
    version: "1.0.0",
    status: "planned",
    description: "Organises, indexes and connects research papers and technical resources.",
    relativePath: "knowledge/research-library.md",
    intents: ["GET_RESEARCH_INFORMATION"],
    requiredCapabilities: ["paper_library_store", "doi_resolver", "semantic_paper_search"],
    toolboxAssetIds: [],
    qualityCheckIds: ["bibliographic_metadata_verified"],
    requiresOwnerApprovalFor: [],
  },
];

/**
 * Explicit deterministic precedence rules for intents mapped to multiple
 * playbooks (active or planned). Active candidates are always preferred over
 * non-active ones; within active candidates, listed order wins.
 */
export const PLAYBOOK_INTENT_PRECEDENCE: Readonly<Partial<Record<IntentId, readonly string[]>>> = {
  CONTINUE_STORY_DISCUSSION: ["news-intelligence", "general-conversation"],
  GET_RESEARCH_INFORMATION: ["research-methodology", "research-library"],
};

function findDuplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const value of values) {
    if (seen.has(value)) duplicates.push(value);
    seen.add(value);
  }
  return duplicates;
}

export function validateRegistry(
  entries: readonly PlaybookRegistryEntry[] = PLAYBOOK_REGISTRY,
  options: {
    capabilityManifest?: Readonly<Record<string, RuntimeCapabilitySpec>>;
    precedence?: Readonly<Partial<Record<IntentId, readonly string[]>>>;
  } = {}
): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();
  const activeIntentOwners = new Map<IntentId, PlaybookRegistryEntry[]>();
  const manifest = options.capabilityManifest ?? RUNTIME_CAPABILITY_MANIFEST;
  const precedence = options.precedence ?? PLAYBOOK_INTENT_PRECEDENCE;

  for (const entry of entries) {
    if (!/^[a-z0-9-]+$/.test(entry.id) || entry.id.length < 2 || entry.id.length > 80) {
      errors.push(`Invalid playbook ID format: "${entry.id}"`);
    }
    if (seenIds.has(entry.id)) errors.push(`Duplicate playbook ID: ${entry.id}`);
    seenIds.add(entry.id);

    if (!entry.name || entry.name.trim().length < 2) {
      errors.push(`Playbook "${entry.id}" has an invalid name`);
    }
    if (!/^\d+\.\d+\.\d+$/.test(entry.version)) {
      errors.push(`Playbook "${entry.id}" has invalid semver version: "${entry.version}"`);
    }
    if (!playbookStatusSchema.safeParse(entry.status).success) {
      errors.push(`Playbook "${entry.id}" has invalid status: "${String(entry.status)}"`);
    }
    if (!entry.description || entry.description.trim().length < 5) {
      errors.push(`Playbook "${entry.id}" has an invalid description`);
    }
    if (
      !entry.relativePath ||
      entry.relativePath.includes("\0") ||
      entry.relativePath.startsWith("/") ||
      entry.relativePath.includes("..") ||
      !entry.relativePath.endsWith(".md")
    ) {
      errors.push(`Playbook "${entry.id}" has invalid relativePath: "${entry.relativePath}"`);
    }
    if (seenPaths.has(entry.relativePath)) {
      errors.push(`Duplicate playbook path: ${entry.relativePath}`);
    }
    seenPaths.add(entry.relativePath);

    if (entry.intents.length === 0) {
      errors.push(`Playbook ${entry.id} has no intents`);
    }
    for (const intent of entry.intents) {
      if (!intentIdSchema.safeParse(intent).success) {
        errors.push(`Playbook "${entry.id}" declares unknown intent: "${String(intent)}"`);
      }
    }
    for (const dupIntent of findDuplicates(entry.intents)) {
      errors.push(`Playbook "${entry.id}" has duplicate intent: ${dupIntent}`);
    }
    for (const dupCap of findDuplicates(entry.requiredCapabilities)) {
      errors.push(`Playbook "${entry.id}" has duplicate requiredCapability: ${dupCap}`);
    }
    for (const dupAsset of findDuplicates(entry.toolboxAssetIds)) {
      errors.push(`Playbook "${entry.id}" has duplicate toolboxAssetId: ${dupAsset}`);
    }
    for (const dupCheck of findDuplicates(entry.qualityCheckIds)) {
      errors.push(`Playbook "${entry.id}" has duplicate qualityCheckId: ${dupCheck}`);
    }
    for (const dupApproval of findDuplicates(entry.requiresOwnerApprovalFor)) {
      errors.push(`Playbook "${entry.id}" has duplicate requiresOwnerApprovalFor: ${dupApproval}`);
    }

    if (entry.status === "active") {
      if (entry.requiredCapabilities.length === 0) {
        errors.push(`Active playbook "${entry.id}" must declare at least one requiredCapability`);
      }
      for (const cap of entry.requiredCapabilities) {
        const spec = manifest[cap];
        if (!spec || !spec.implemented) {
          errors.push(
            `Active playbook "${entry.id}" requires unimplemented/unknown capability "${cap}"`
          );
        }
      }
      const missingCapApprovals = getMissingCapabilityApprovals(
        entry.requiredCapabilities,
        entry.requiresOwnerApprovalFor
      );
      for (const missingApproval of missingCapApprovals) {
        errors.push(
          `Active playbook "${entry.id}" declares destructive capability without requiresOwnerApprovalFor "${missingApproval}"`
        );
      }
      for (const intent of entry.intents) {
        const requiredApproval = getRequiredApprovalForIntent(intent);
        if (requiredApproval && !entry.requiresOwnerApprovalFor.includes(requiredApproval)) {
          errors.push(
            `Active playbook "${entry.id}" handles destructive intent "${intent}" without declaring requiresOwnerApprovalFor "${requiredApproval}"`
          );
        }
        const owners = activeIntentOwners.get(intent) ?? [];
        owners.push(entry);
        activeIntentOwners.set(intent, owners);
      }
    }
  }

  for (const [intent, owners] of activeIntentOwners.entries()) {
    if (owners.length <= 1) continue;
    const explicitOrder = precedence[intent] ?? [];
    const missingFromPrecedence = owners.filter((o) => !explicitOrder.includes(o.id));
    if (missingFromPrecedence.length > 0) {
      const priorities = owners.map((o) => o.priority);
      const hasDistinctPriorities =
        priorities.every((p): p is number => typeof p === "number" && Number.isFinite(p)) &&
        new Set(priorities).size === priorities.length;
      if (!hasDistinctPriorities) {
        errors.push(
          `Active intent "${intent}" has overlapping playbooks (${owners.map((o) => o.id).join(", ")}) without explicit precedence or distinct priorities`
        );
      }
    }
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

export function getRegisteredPlaybook(
  id: string,
  entries: readonly PlaybookRegistryEntry[] = PLAYBOOK_REGISTRY
): PlaybookRegistryEntry | null {
  return entries.find((entry) => entry.id === id) ?? null;
}

export function findPlaybooksForIntent(
  intent: IntentId,
  entries: readonly PlaybookRegistryEntry[] = PLAYBOOK_REGISTRY
): PlaybookRegistryEntry[] {
  return entries.filter((entry) => entry.intents.includes(intent));
}
