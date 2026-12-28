import type { IntentId } from "../interaction/intent-contract.js";
import type { PlaybookRegistryEntry } from "./types.js";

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
  },
  {
    id: "topic-monitoring",
    name: "Topic Monitoring",
    version: "1.0.0",
    status: "active",
    description: "Monitors selected topics and reports relevant new developments.",
    relativePath: "intelligence/topic-monitoring.md",
    intents: ["LIST_TOPIC_WATCHES", "CREATE_TOPIC_WATCH", "REMOVE_TOPIC_WATCH"],
    requiredCapabilities: ["topic_watcher_store", "keyword_matching"],
    toolboxAssetIds: ["news-source-evaluation", "quality-gate-checklist"],
    qualityCheckIds: ["watch_persistence_verified", "literal_matching_boundary"],
    requiresOwnerApprovalFor: ["delete_watch_if_ambiguous", "remove_topic_watch"],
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
    requiredCapabilities: ["reminder_store", "scheduler_delivery", "telegram_reply"],
    toolboxAssetIds: ["quality-gate-checklist"],
    qualityCheckIds: ["reminder_persistence_verified", "reminder_schedule_verified"],
    requiresOwnerApprovalFor: ["cancel_reminder"],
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

export function validateRegistry(
  entries: readonly PlaybookRegistryEntry[] = PLAYBOOK_REGISTRY
): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();

  for (const entry of entries) {
    if (seenIds.has(entry.id)) errors.push(`Duplicate playbook ID: ${entry.id}`);
    seenIds.add(entry.id);
    if (seenPaths.has(entry.relativePath)) {
      errors.push(`Duplicate playbook path: ${entry.relativePath}`);
    }
    seenPaths.add(entry.relativePath);
    if (entry.intents.length === 0) {
      errors.push(`Playbook ${entry.id} has no intents`);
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
