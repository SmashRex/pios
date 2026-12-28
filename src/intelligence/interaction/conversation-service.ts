import { AllModelsUnavailableError, askAiWithFallback } from "../../ai/ask-ai-with-fallback.js";
import { loadPrompt } from "../../ai/load-prompt.js";
import type { BriefCategory } from "../../brief/brief-categories.js";
import { explainBriefItem } from "../../brief/explain-brief-item.js";
import { getBrief } from "../../brief/get-brief.js";
import type { BriefItemDetails } from "../../brief/load-brief-items.js";
import { saveBrief } from "../../brief/save-and-reuse-briefs.js";
import { config, isDatabaseConfigured, isGeminiConfigured } from "../../config.js";
import { describeNow } from "../../current-date-and-time.js";
import {
  deleteStoredDocument,
  excerptAroundMatch,
  getStoredDocumentById,
  searchStoredDocuments,
} from "../../documents/store-document.js";
import {
  createTopicWatcher,
  deleteTopicWatcher,
  deleteTopicWatcherById,
  getTopicWatcherById,
  listTopicWatchers,
} from "../../news/topic-watchers.js";
import { formatReminderLocalTime, parseReminderRequest } from "../../reminders/reminder-parser.js";
import {
  cancelReminder,
  completeReminder,
  createReminder,
  findReminderByReference,
  listReminders,
  updateReminderSchedule,
} from "../../reminders/reminder-store.js";
import {
  finishPlaybookExecution,
  startPlaybookExecution,
} from "../playbooks/executor.js";
import { loadPlaybook } from "../playbooks/loader.js";
import { resolvePlaybookForIntent } from "../playbooks/resolver.js";
import type { PlaybookExecutionRecord, QualityCheckResult } from "../playbooks/types.js";
import {
  evaluateCheck,
  verifyDocumentSearchChecks,
  verifyNewsBriefChecks,
  verifyReminderChecks,
  verifyStoryCheck,
  verifyWatchChecks,
} from "../playbooks/validator.js";
import {
  briefItemToContextItem,
  defaultContextStore,
  resolveStoryReference,
  type ContextStore,
  type MessageContextItem,
  type MessageContextRecord,
  type MessageContextType,
} from "./context-resolver.js";
import type { ResolvedIntent } from "./intent-contract.js";
import { resolveIntent, resolveIntentDeterministic } from "./intent-resolver.js";
import {
  applyStylePreferencesToText,
  formatAllStoryLinksResponse,
  formatClarificationQuestion,
  formatDocumentMatchesResponse,
  formatNewsListResponse,
  formatStoryDiscussionFallback,
  formatStoryExplanationResponse,
  formatStoryLinkResponse,
  formatStylePreferenceConfirmation,
  formatWatchListResponse,
} from "./response-formatter.js";
import { inferStoryCategory, searchStoredNews } from "./stored-news-search.js";
import {
  formatSystemIntrospectionResponse,
  gatherSystemIntrospection,
} from "./system-introspection.js";
import type { ConversationStylePreferences } from "../../db/schema.js";
import {
  acquireIntelligence,
  deepInvestigateUrl,
} from "../acquisition/acquisition-router.js";
import { LANGUAGE_RESOURCE_VERSION, normalizeLanguage } from "./language-normalizer.js";
import {
  interpretLanguageUnderstanding,
  interpretationToResolvedIntent,
  arbitrateDestructiveInterpretations,
  controlledInterpretationFallback,
  isDestructiveIntent,
  LANGUAGE_INTERPRETATION_SCHEMA_VERSION,
} from "../../ai/language-understanding.js";
import { resolvedIntentSchema } from "./intent-contract.js";
import { isNegatedOperationalInstruction } from "./intent-resolver.js";
import {
  peekDestructiveConfirmationByToken,
  consumeDestructiveConfirmation,
  createDestructiveConfirmation,
  type DestructiveAction,
} from "../../safety/destructive-confirmations.js";

export type OutboundMessageContext = {
  contextType: MessageContextType;
  query: string | null;
  briefId: string | null;
  items: MessageContextItem[];
};

export type ConversationInput = {
  chatId: number;
  messageId?: number;
  updateId?: number | null;
  text: string;
  repliedToMessageId?: number | null;
  repliedEntity?: { entityType: string; entityId: string } | null;
  repliedMessageContext?: MessageContextRecord | null;
  repliedText?: string | null;
  now?: Date;
};

export type ConversationResult = {
  text: string;
  disableLinkPreview?: boolean;
  intent: ResolvedIntent;
  playbookId: string | null;
  playbookStatus: string;
  execution: PlaybookExecutionRecord | null;
  linkBriefId?: string | null;
  outboundContext?: OutboundMessageContext | null;
  qualityChecks: QualityCheckResult[];
};

export type ConversationDependencies = {
  contextStore: ContextStore;
  interpretLanguageUnderstanding: typeof interpretLanguageUnderstanding;
  resolveIntent: typeof resolveIntent;
  getBrief: typeof getBrief;
  searchStoredNews: typeof searchStoredNews;
  explainBriefItem: typeof explainBriefItem;
  listTopicWatchers: typeof listTopicWatchers;
  createTopicWatcher: typeof createTopicWatcher;
  deleteTopicWatcher: typeof deleteTopicWatcher;
  deleteTopicWatcherById: typeof deleteTopicWatcherById;
  getTopicWatcherById: typeof getTopicWatcherById;
  createReminder: typeof createReminder;
  listReminders: typeof listReminders;
  findReminderByReference: typeof findReminderByReference;
  updateReminderSchedule: typeof updateReminderSchedule;
  completeReminder: typeof completeReminder;
  cancelReminder: typeof cancelReminder;
  searchStoredDocuments: typeof searchStoredDocuments;
  deleteStoredDocument: typeof deleteStoredDocument;
  getStoredDocumentById: typeof getStoredDocumentById;
  askAi: typeof askAiWithFallback;
  loadPrompt: typeof loadPrompt;
  loadPlaybook: typeof loadPlaybook;
  startPlaybookExecution: typeof startPlaybookExecution;
  finishPlaybookExecution: typeof finishPlaybookExecution;
  gatherSystemIntrospection: typeof gatherSystemIntrospection;
  acquireIntelligence: typeof acquireIntelligence;
  deepInvestigateUrl: typeof deepInvestigateUrl;
  saveStoredNewsBrief: (params: {
    messageText: string;
    category: BriefCategory | null;
    matches: Awaited<ReturnType<typeof searchStoredNews>>;
  }) => Promise<string | null>;
};

async function persistStoredNewsList(params: {
  messageText: string;
  category: BriefCategory | null;
  matches: Awaited<ReturnType<typeof searchStoredNews>>;
}): Promise<string | null> {
  if (!isDatabaseConfigured || params.matches.length === 0) return null;
  return saveBrief({
    messageText: params.messageText,
    storiesOffered: params.matches.length,
    modelId: null,
    promptVersion: null,
    kind: "topic",
    picks: params.matches.map((match) => ({
      category: inferStoryCategory(match),
      line: match.summary
        ? match.summary.replace(/\s+/g, " ").trim().slice(0, 180)
        : match.title,
      story: {
        id: match.id,
        source: match.source,
        trustTier: match.trustTier,
        title: match.title,
        summary: match.summary,
        url: match.url,
        publishedAt: match.publishedAt ?? match.firstSeenAt,
      },
    })),
  });
}

const defaultDependencies: ConversationDependencies = {
  contextStore: defaultContextStore,
  interpretLanguageUnderstanding,
  resolveIntent,
  getBrief,
  searchStoredNews,
  explainBriefItem,
  listTopicWatchers,
  createTopicWatcher,
  deleteTopicWatcher,
  deleteTopicWatcherById,
  getTopicWatcherById,
  createReminder,
  listReminders,
  findReminderByReference,
  updateReminderSchedule,
  completeReminder,
  cancelReminder,
  searchStoredDocuments,
  deleteStoredDocument,
  getStoredDocumentById,
  askAi: askAiWithFallback,
  loadPrompt,
  loadPlaybook,
  startPlaybookExecution,
  finishPlaybookExecution,
  gatherSystemIntrospection,
  acquireIntelligence,
  deepInvestigateUrl,
  saveStoredNewsBrief: persistStoredNewsList,
};

function isValidHttpUrl(url: string | null | undefined): boolean {
  return Boolean(url && /^https?:\/\//i.test(url));
}

function buildBlockedIntent(): ResolvedIntent {
  return resolvedIntentSchema.parse({
    intent: "GENERAL_CONVERSATION",
    confidence: 1,
    needsClarification: true,
    recommendedPlaybookId: "general-conversation",
    reason: "Destructive confirmation did not pass",
    source: "deterministic",
  });
}

function matchesToContextItems(
  matches: Awaited<ReturnType<typeof searchStoredNews>>,
  _fallbackCategory: BriefCategory | null
): MessageContextItem[] {
  return matches.map((match, idx) => ({
    position: idx + 1,
    newsItemId: match.id ?? null,
    title: match.title,
    url: match.url,
    source: match.source,
    publishedAt: (match.publishedAt ?? match.firstSeenAt)?.toISOString() ?? null,
    summary: match.summary ?? null,
    why: null,
    category: inferStoryCategory(match),
    line: match.summary
      ? match.summary.replace(/\s+/g, " ").trim().slice(0, 180)
      : match.title,
    trustTier: match.trustTier ?? null,
  }));
}

function describePlannedCapability(playbookName: string, intentTopic?: string | null): string {
  const subject = intentTopic ? ` for "${intentTopic}"` : "";
  return [
    `**🧭 Planned Capability**`,
    "",
    `I recognised this request as belonging to **${playbookName}**${subject}, which is currently a planned playbook in PIOS.`,
    "The dedicated capability isn't built yet, so I haven't searched external sources or invented results.",
  ].join("\n");
}

/**
 * Central PIOS orchestrator:
 * normalise -> load persisted context -> resolve intent -> resolve & load playbook ->
 * execute approved existing capability -> run programmatic quality gates ->
 * persist context & execution record.
 */
export async function handleConversationMessage(
  input: ConversationInput,
  overrides: Partial<ConversationDependencies> = {}
): Promise<ConversationResult> {
  const deps: ConversationDependencies = { ...defaultDependencies, ...overrides };
  const now = input.now ?? new Date();
  const originalText = input.text;
  const language = normalizeLanguage(originalText);
  const normalizedText = language.normalized;
  const timeZone = config.OWNER_TIME_ZONE || "Africa/Lagos";

  // 1. Load durable conversational context for this chat.
  const ctxRecord = await deps.contextStore.get(input.chatId);
  let intent: ResolvedIntent | null = null;
  let confirmedDestructiveAction: DestructiveAction | null = null;
  let confirmedTargetSnapshot: Record<string, unknown> = {};
  if (isNegatedOperationalInstruction(normalizedText)) {
    intent = resolvedIntentSchema.parse({
      intent: "GENERAL_CONVERSATION",
      confidence: 1,
      needsClarification: false,
      recommendedPlaybookId: "general-conversation",
      reason: "Negated instruction; the requested action was not executed",
      source: "deterministic",
    });
  }
  const confirmationMatch = /^confirm\s+([0-9a-f-]{36})$/i.exec(normalizedText);
  if (confirmationMatch) {
    let confirmation: Awaited<ReturnType<typeof peekDestructiveConfirmationByToken>>;
    try {
      confirmation = await peekDestructiveConfirmationByToken({
        chatId: input.chatId,
        token: confirmationMatch[1]!,
        now,
      });
    } catch (error) {
      const reply = "I couldn't safely verify that confirmation because of a database error. No action was taken.";
      await deps.contextStore.upsert(input.chatId, {
        lastUserMessage: originalText,
        lastAssistantMessage: reply,
      });
      return {
        text: reply,
        intent: buildBlockedIntent(),
        playbookId: null,
        playbookStatus: "confirmation_failed",
        execution: null,
        qualityChecks: [
          evaluateCheck({
            id: "destructive_confirmation_verified",
            label: "Destructive confirmation verified",
            condition: false,
            evidence: "Confirmation database lookup failed",
            failOutcome: "failed",
            humanReviewRequired: true,
          }),
        ],
      };
    }
    if (confirmation.status === "confirmed") {
      const record = confirmation.confirmation;
      confirmedDestructiveAction = record.action;
      confirmedTargetSnapshot = record.targetSnapshot;
      if (record.action === "delete_document") {
        intent = resolvedIntentSchema.parse({
          intent: "DELETE_DOCUMENT",
          confidence: 1,
          documentReference: { documentId: record.targetId, query: null, refersToPrevious: false },
          needsClarification: false,
          recommendedPlaybookId: "document-intelligence",
          reason: "Explicit owner confirmation for exact document target",
          source: "deterministic",
        });
      } else if (record.action === "cancel_reminder") {
        intent = resolvedIntentSchema.parse({
          intent: "CANCEL_REMINDER",
          confidence: 1,
          reminderReference: { reminderId: record.targetId, query: null, position: null, refersToPrevious: false },
          needsClarification: false,
          recommendedPlaybookId: "reminder-management",
          reason: "Explicit owner confirmation for exact reminder target",
          source: "deterministic",
        });
      } else {
        intent = resolvedIntentSchema.parse({
          intent: "REMOVE_TOPIC_WATCH",
          confidence: 1,
          watchName: record.targetId,
          needsClarification: false,
          recommendedPlaybookId: "topic-monitoring",
          reason: "Explicit owner confirmation for exact topic watch target",
          source: "deterministic",
        });
      }
    } else {
      const reply = confirmation.status === "expired"
        ? "That destructive-action confirmation has expired. Start the request again."
        : "That confirmation token is missing or belongs to a different request.";
      await deps.contextStore.upsert(input.chatId, {
        lastUserMessage: originalText,
        lastAssistantMessage: reply,
      });
      return {
        text: reply,
        intent: buildBlockedIntent(),
        playbookId: null,
        playbookStatus: "confirmation_failed",
        execution: null,
        qualityChecks: [
          evaluateCheck({
            id: "destructive_confirmation_verified",
            label: "Destructive confirmation verified",
            condition: false,
            evidence: reply,
            failOutcome: "failed",
            humanReviewRequired: true,
          }),
        ],
      };
    }
  }
  const repliedBriefId =
    input.repliedEntity?.entityType === "brief" ? input.repliedEntity.entityId : null;
  const repliedMessageContext =
    input.repliedMessageContext ??
    (input.repliedToMessageId && deps.contextStore.getMessageContext
      ? await deps.contextStore.getMessageContext(input.chatId, input.repliedToMessageId)
      : null);
  const recentContexts = deps.contextStore.listRecentMessageContexts
    ? await deps.contextStore.listRecentMessageContexts(input.chatId, 4)
    : [];
  const hasRecentListContext = recentContexts.some((c) => c.items.length > 0 && c.contextType !== "watch_list");
  const repliedEntityType = repliedMessageContext
    ? "message_context"
    : input.repliedEntity?.entityType ?? null;

  const stylePrefs: ConversationStylePreferences = ctxRecord?.stylePreferences ?? {};

  // 2. AI interpretation is the first semantic stage for natural-language messages.
  // The deterministic resolver remains a safety fallback and backend validation aid.
  let aiInterpretation: Awaited<ReturnType<typeof interpretLanguageUnderstanding>> = null;
  let aiInterpretationAttempted = false;
  if (!intent && isGeminiConfigured) {
    aiInterpretationAttempted = true;
    const boundedContext = [
      ctxRecord?.lastUserMessage ? `Previous user message: ${ctxRecord.lastUserMessage.slice(0, 500)}` : null,
      ctxRecord?.lastAssistantMessage ? `Previous assistant message: ${ctxRecord.lastAssistantMessage.slice(0, 500)}` : null,
      ctxRecord?.lastStoryTitle ? `Active story: #${ctxRecord.lastStoryPosition ?? "?"} ${ctxRecord.lastStoryTitle}` : null,
      repliedMessageContext?.items.length
        ? `Replied result items: ${repliedMessageContext.items.map((item) => `#${item.position} ${item.title}`).join("; ").slice(0, 1000)}`
        : null,
      input.repliedText ? `Replied text: ${input.repliedText.slice(0, 500)}` : null,
    ].filter(Boolean).join("\n");
    aiInterpretation = await deps.interpretLanguageUnderstanding({
      text: originalText,
      boundedContext,
    });
  }

  const intentContext = {
    hasRecentBrief: Boolean(ctxRecord?.lastBriefId || repliedBriefId || hasRecentListContext),
    hasActiveStory: Boolean(
      (ctxRecord?.lastStoryPosition && ctxRecord?.lastBriefId) ||
      (repliedMessageContext?.items.length === 1) ||
      recentContexts.some((c) => (c.contextType === "story_explanation" || c.contextType === "link_response") && c.items.length === 1)
    ),
    hasRecentDocument: Boolean(ctxRecord?.lastDocumentId),
    isReply: Boolean(input.repliedToMessageId),
    repliedEntityType,
    repliedText: input.repliedText ?? null,
    lastUserMessage: ctxRecord?.lastUserMessage ?? null,
    lastAssistantMessage: ctxRecord?.lastAssistantMessage ?? null,
    lastIntent: ctxRecord?.lastIntent ?? null,
    lastTopic: ctxRecord?.lastTopic ?? null,
    now,
    timeZone,
  };
  const deterministicSafety =
    intent ??
    resolveIntentDeterministic(normalizedText, intentContext);
  const deterministicFallback =
    intent ? intent : await deps.resolveIntent(normalizedText, intentContext);
  if (!intent) {
    if (aiInterpretation) {
      try {
        const aiResolved = interpretationToResolvedIntent(
          aiInterpretation.interpretation,
          `AI language interpretation ${aiInterpretation.modelId} / prompt ${aiInterpretation.promptVersion}`
        );
        if (isDestructiveIntent(aiResolved.intent) || isDestructiveIntent(deterministicSafety?.intent ?? "GENERAL_CONVERSATION")) {
          intent = arbitrateDestructiveInterpretations({
            deterministic: deterministicSafety,
            ai: aiResolved,
            originalText: originalText,
          });
        } else {
          intent = aiResolved;
        }
      } catch (error) {
        intent = controlledInterpretationFallback(
          error instanceof Error
            ? `Malformed AI interpretation: ${error.message.slice(0, 300)}`
            : "Malformed AI interpretation"
        );
      }
    } else {
      if (
        aiInterpretationAttempted &&
        isDestructiveIntent(deterministicSafety?.intent ?? "GENERAL_CONVERSATION")
      ) {
        intent = controlledInterpretationFallback(
          "AI interpretation was unavailable or malformed for a destructive deterministic decision"
        );
      } else {
        intent = deterministicFallback;
      }
    }
  }

  // 3. Clarification required before running any operational workflow.
  if (intent.needsClarification && intent.clarificationQuestion) {
    const clarificationText = formatClarificationQuestion(intent.clarificationQuestion, stylePrefs);
    await deps.contextStore.upsert(input.chatId, {
      lastIntent: intent.intent,
      lastPlaybookId: null,
      lastExecutionId: null,
      lastTopic: null,
      lastUserMessage: originalText,
      lastAssistantMessage: clarificationText,
    });
    return {
      text: clarificationText,
      intent,
      playbookId: null,
      playbookStatus: "clarification",
      execution: null,
      qualityChecks: [
        evaluateCheck({
          id: "clarification_requested",
          label: "Ambiguous request clarified",
          condition: true,
          evidence: intent.reason || "Asked focused clarification question instead of guessing",
        }),
      ],
    };
  }

  // 4. Handle explicitly unsupported capability.
  if (intent.intent === "UNSUPPORTED_CAPABILITY") {
    const capabilityLabel = intent.topic?.trim() || "that action";
    const reply = applyStylePreferencesToText(
      `PIOS doesn't support ${capabilityLabel} yet. Right now I can work with your stored RSS/Atom news feeds, topic watches, and uploaded documents.`,
      stylePrefs
    );
    await deps.contextStore.upsert(input.chatId, {
      lastIntent: intent.intent,
      lastTopic: capabilityLabel,
      lastUserMessage: originalText,
      lastAssistantMessage: reply,
    });
    return {
      text: reply,
      intent,
      playbookId: null,
      playbookStatus: "unsupported",
      execution: null,
      qualityChecks: [
        evaluateCheck({
          id: "honest_capability_boundary",
          label: "Unsupported capability disclosed honestly",
          condition: true,
          evidence: `Disclosed unsupported feature: ${capabilityLabel}`,
        }),
      ],
    };
  }

  // Ordinary conversation is a direct response path, not a specialized playbook.
  if (intent.intent === "GENERAL_CONVERSATION") {
    let reply: string;
    try {
      const system = await deps.loadPrompt("core-agent", {}, "system");
      const task = await deps.loadPrompt("answer-chat-message", {
        current_time: describeNow(now),
        message: originalText.slice(0, 2000),
        replied_text: [
          ctxRecord?.lastUserMessage ? `Previous user message: ${ctxRecord.lastUserMessage.slice(0, 300)}` : null,
          ctxRecord?.lastAssistantMessage ? `Previous assistant message: ${ctxRecord.lastAssistantMessage.slice(0, 500)}` : null,
          input.repliedText ? `Replied-to message: ${input.repliedText.slice(0, 500)}` : null,
        ].filter(Boolean).join("\n") || "none",
      });
      const answer = await deps.askAi({
        tier: "routine",
        task: "conversation",
        prompt: task.text,
        systemInstruction: `${system.text}\n\nRespond naturally and concisely. This message does not require a specialized playbook or external action. PIOS polls RSS/Atom feeds only when they are already registered and enabled in owner/operator-managed news_sources; there is no feed-registration command in Telegram and no OPML importer. Document uploads support TXT, text-based PDF, or DOCX for document search and are not for feed monitoring or source registration.`,
      });
      reply = applyStylePreferencesToText(answer.text.slice(0, 3800), stylePrefs);
    } catch {
      reply = applyStylePreferencesToText(
        "Hello. How can I help you?",
        stylePrefs
      );
    }
    await deps.contextStore.upsert(input.chatId, {
      lastIntent: intent.intent,
      lastPlaybookId: null,
      lastExecutionId: null,
      lastUserMessage: originalText,
      lastAssistantMessage: reply,
    });
    return {
      text: reply,
      intent,
      playbookId: null,
      playbookStatus: "general_conversation",
      execution: null,
      qualityChecks: [
        evaluateCheck({
          id: "no_specialized_playbook",
          label: "Ordinary conversation bypassed specialized workflow",
          condition: true,
          evidence: "GENERAL_CONVERSATION used direct conversational response generation",
        }),
      ],
    };
  }

  // 5. Resolve playbook against strict typed registry (never execute planned/unregistered).
  const resolution = resolvePlaybookForIntent(intent.intent, intent.recommendedPlaybookId);
  if (!resolution.executable) {
    const name = resolution.playbook?.name ?? "that capability";
    const reply = describePlannedCapability(name, intent.topic);
    await deps.contextStore.upsert(input.chatId, {
      lastIntent: intent.intent,
      lastPlaybookId: resolution.playbook?.id ?? null,
      lastTopic: intent.topic ?? ctxRecord?.lastTopic ?? null,
      lastUserMessage: originalText,
      lastAssistantMessage: reply,
    });
    return {
      text: reply,
      intent,
      playbookId: resolution.playbook?.id ?? null,
      playbookStatus: resolution.status,
      execution: null,
      qualityChecks: [
        evaluateCheck({
          id: "planned_playbook_blocked",
          label: "Planned playbook rejected from execution",
          condition: true,
          evidence: resolution.reason,
        }),
      ],
    };
  }

  const playbookEntry = resolution.playbook;
  let loadedPlaybook: Awaited<ReturnType<typeof loadPlaybook>> | null = null;
  try {
    loadedPlaybook = await deps.loadPlaybook(playbookEntry.id);
  } catch (err) {
    console.warn(`[playbooks] failed to load "${playbookEntry.id}":`, (err as Error).message);
  }

  const destructiveAction =
    intent.intent === "DELETE_DOCUMENT"
      ? "delete_document"
      : intent.intent === "CANCEL_REMINDER"
        ? "cancel_reminder"
        : intent.intent === "REMOVE_TOPIC_WATCH"
          ? "remove_topic_watch"
          : null;
  let blockedResponseText = "";
  if (destructiveAction) {
    const requiredApproval =
      destructiveAction === "delete_document"
        ? "delete_document"
        : destructiveAction === "cancel_reminder"
          ? "cancel_reminder"
          : "remove_topic_watch";
    const availableCapabilities = new Set([
      "document_store",
      "document_search",
      "document_delete",
      "reminder_store",
      "scheduler_delivery",
      "telegram_reply",
      "topic_watcher_store",
      "keyword_matching",
    ]);
    const missingCapability = playbookEntry.requiredCapabilities.find(
      (capability) => !availableCapabilities.has(capability)
    );
    const approvalPresent =
      confirmedDestructiveAction === destructiveAction &&
      playbookEntry.requiresOwnerApprovalFor.includes(requiredApproval);
    if (
      !loadedPlaybook ||
      loadedPlaybook.frontmatter.status !== "active" ||
      missingCapability ||
      (confirmedDestructiveAction !== null && !approvalPresent)
    ) {
      const reason = !loadedPlaybook
        ? `Required playbook "${playbookEntry.id}" failed to load`
        : loadedPlaybook.frontmatter.status !== "active"
          ? `Required playbook "${playbookEntry.id}" is inactive`
          : missingCapability
            ? `Required capability "${missingCapability}" is unavailable`
            : "Owner approval is absent";
      blockedResponseText = `I could not perform that destructive action safely: ${reason}. No action was taken.`;
      await deps.contextStore.upsert(input.chatId, {
        lastIntent: intent.intent,
        lastPlaybookId: playbookEntry.id,
        lastUserMessage: originalText,
        lastAssistantMessage: blockedResponseText,
      });
      return {
        text: blockedResponseText,
        intent,
        playbookId: playbookEntry.id,
        playbookStatus: "blocked",
        execution: null,
        qualityChecks: [
          evaluateCheck({
            id: "destructive_prerequisites_verified",
            label: "Destructive prerequisites verified",
            condition: false,
            evidence: reason,
            failOutcome: "failed",
            humanReviewRequired: true,
          }),
        ],
      };
    }
  }

  const execution = await deps.startPlaybookExecution({
    chatId: input.chatId,
    telegramUpdateId: input.updateId ?? null,
    telegramMessageId: input.messageId ?? null,
    originalMessage: originalText,
    normalizedMessage: normalizedText,
    languageResourceVersion: LANGUAGE_RESOURCE_VERSION,
    interpretationSource: intent.source,
    playbookId: playbookEntry.id,
    playbookVersion: playbookEntry.version,
    intent: intent.intent,
    inputSummary: {
      topic: intent.topic,
      category: intent.category,
      hours: intent.timeWindow?.hours ?? null,
      storyNumber: intent.storyReference?.itemNumber ?? null,
      refersToPrevious: intent.storyReference?.refersToPrevious ?? false,
    },
    capabilitiesInvoked: [],
  });

  if (destructiveAction && confirmedDestructiveAction && !execution.durablyRecorded) {
    const responseText = "I could not durably record this destructive action, so no action was taken.";
    const failedChecks = [
      evaluateCheck({
        id: "execution_record_verified",
        label: "Destructive execution record durably established",
        condition: false,
        evidence: "Execution start persistence failed before the destructive side effect",
        failOutcome: "failed",
        humanReviewRequired: true,
      }),
    ];
    await deps.finishPlaybookExecution(execution, {
      qualityChecks: failedChecks,
      deliveryStatus: "skipped",
      error: "Destructive execution record persistence failed",
    });
    await deps.contextStore.upsert(input.chatId, {
      lastIntent: intent.intent,
      lastPlaybookId: playbookEntry.id,
      lastExecutionId: execution.id,
      lastUserMessage: originalText,
      lastAssistantMessage: responseText,
    });
    return {
      text: responseText,
      intent,
      playbookId: playbookEntry.id,
      playbookStatus: playbookEntry.status,
      execution,
      qualityChecks: failedChecks,
    };
  }

  const capabilitiesInvoked: string[] = [];
  let responseText = "";
  let disableLinkPreview = false;
  let linkBriefId: string | null = null;
  let outboundContext: OutboundMessageContext | null = null;
  let qualityChecks: QualityCheckResult[] = [];
  let executionError: string | null = null;
  const contextPatch: Parameters<ContextStore["upsert"]>[1] = {
    lastIntent: intent.intent,
    lastPlaybookId: playbookEntry.id,
    lastExecutionId: execution.id,
    lastUserMessage: originalText,
  };

  try {
    switch (intent.intent) {
      case "GET_GENERAL_NEWS_BRIEF":
      case "GET_NEWS_FOR_TIME_WINDOW": {
        const hours = intent.timeWindow?.hours ?? 24;
        capabilitiesInvoked.push("getBrief");
        const brief = await deps.getBrief({ hours, now });
        if (!brief.text) {
          capabilitiesInvoked.push("searchStoredNews");
          const since = intent.timeWindow?.sinceIso
            ? new Date(intent.timeWindow.sinceIso)
            : new Date(now.getTime() - hours * 3_600_000);
          const until = intent.timeWindow?.untilIso ? new Date(intent.timeWindow.untilIso) : now;
          const fallbackMatches = await deps.searchStoredNews({ since, until, limit: 6 });
          if (fallbackMatches.length > 0) {
            const windowLabel = intent.timeWindow?.label ?? `last ${hours} hours`;
            responseText = formatNewsListResponse({
              label: "Latest News",
              windowLabel,
              category: null,
              matches: fallbackMatches,
              stylePreferences: stylePrefs,
            });
            disableLinkPreview = true;
            const savedBriefId = await deps
              .saveStoredNewsBrief({
                messageText: responseText,
                category: null,
                matches: fallbackMatches,
              })
              .catch(() => null);
            outboundContext = {
              contextType: "stored_news_search",
              query: "latest news",
              briefId: savedBriefId,
              items: matchesToContextItems(fallbackMatches, null),
            };
            if (savedBriefId) {
              linkBriefId = savedBriefId;
              contextPatch.lastBriefId = savedBriefId;
              contextPatch.lastStoryPosition = null;
              contextPatch.lastStoryNewsItemId = null;
              contextPatch.lastStoryTitle = null;
              contextPatch.lastStoryUrl = null;
            }
            qualityChecks = verifyNewsBriefChecks({
              briefId: savedBriefId ?? brief.briefId,
              storyCount: fallbackMatches.length,
              urlsValid: fallbackMatches.every((m) => isValidHttpUrl(m.url)),
              usedStoredOnly: true,
            });
          } else {
            responseText = formatNewsListResponse({
              label: "Latest News",
              windowLabel: intent.timeWindow?.label ?? `last ${hours} hours`,
              category: null,
              matches: [],
              stylePreferences: stylePrefs,
            });
            qualityChecks = verifyNewsBriefChecks({
              briefId: null,
              storyCount: 0,
              urlsValid: true,
              usedStoredOnly: true,
            });
          }
        } else {
          responseText = applyStylePreferencesToText(brief.text, stylePrefs);
          disableLinkPreview = true;
          linkBriefId = brief.briefId;
          contextPatch.lastBriefId = brief.briefId;
          contextPatch.lastStoryPosition = null;
          contextPatch.lastStoryNewsItemId = null;
          contextPatch.lastStoryTitle = null;
          contextPatch.lastStoryUrl = null;
          const savedItems = brief.briefId ? await deps.contextStore.loadBriefItems(brief.briefId) : [];
          if (savedItems.length > 0) {
            outboundContext = {
              contextType: "morning_brief",
              query: hours === 24 ? "morning brief" : `news brief (${hours}h)`,
              briefId: brief.briefId,
              items: savedItems.map(briefItemToContextItem),
            };
          }
          qualityChecks = verifyNewsBriefChecks({
            briefId: brief.briefId,
            storyCount: savedItems.length,
            urlsValid: savedItems.every((item) => isValidHttpUrl(item.url)),
            usedStoredOnly: true,
          });
        }
        break;
      }

      case "GET_CATEGORY_NEWS":
      case "GET_TOPIC_NEWS": {
        const hours = intent.timeWindow?.hours ?? 24;
        const since = intent.timeWindow?.sinceIso
          ? new Date(intent.timeWindow.sinceIso)
          : new Date(now.getTime() - hours * 3_600_000);
        const until = intent.timeWindow?.untilIso ? new Date(intent.timeWindow.untilIso) : now;
        const label = intent.topic ?? intent.category ?? "news";
        const windowLabel = intent.timeWindow?.label ?? `last ${hours} hours`;
        capabilitiesInvoked.push("searchStoredNews");
        const matches = await deps.searchStoredNews({
          since,
          until,
          category: intent.category,
          topic: intent.topic,
          limit: 8,
        });
        responseText = formatNewsListResponse({
          label,
          windowLabel,
          category: intent.category,
          matches,
          stylePreferences: stylePrefs,
        });
        disableLinkPreview = true;
        contextPatch.lastCategory = intent.category;
        contextPatch.lastTopic = intent.topic;
        const savedBriefId = await deps
          .saveStoredNewsBrief({
            messageText: responseText,
            category: intent.category,
            matches,
          })
          .catch(() => null);
        if (matches.length > 0) {
          outboundContext = {
            contextType: "stored_news_search",
            query: label,
            briefId: savedBriefId,
            items: matchesToContextItems(matches, intent.category),
          };
        }
        if (savedBriefId) {
          linkBriefId = savedBriefId;
          contextPatch.lastBriefId = savedBriefId;
          contextPatch.lastStoryPosition = null;
          contextPatch.lastStoryNewsItemId = null;
          contextPatch.lastStoryTitle = null;
          contextPatch.lastStoryUrl = null;
        }
        qualityChecks = verifyNewsBriefChecks({
          briefId: savedBriefId,
          storyCount: matches.length,
          urlsValid: matches.every((m) => isValidHttpUrl(m.url)),
          usedStoredOnly: true,
        });
        break;
      }

      case "GET_STORY_LINK": {
        capabilitiesInvoked.push("resolveStoryReference");
        const resolved = await resolveStoryReference(
          {
            chatId: input.chatId,
            repliedToMessageId: input.repliedToMessageId ?? null,
            repliedMessageContext,
            repliedBriefId,
            itemNumber: intent.storyReference?.itemNumber ?? null,
            allItems: intent.storyReference?.allItems ?? false,
            refersToPrevious: intent.storyReference?.refersToPrevious ?? false,
          },
          deps.contextStore
        );

        if (resolved.status === "all_items") {
          responseText = formatAllStoryLinksResponse(resolved.items, stylePrefs);
          disableLinkPreview = true;
          contextPatch.lastBriefId = resolved.briefId;
          outboundContext = {
            contextType: "link_response",
            query: "all links",
            briefId: resolved.briefId,
            items: resolved.items.map(briefItemToContextItem),
          };
          qualityChecks = verifyStoryCheck({
            storyFound: true,
            storyUrl: resolved.items[0]?.url ?? null,
            usedPageText: false,
            sourceDisclosed: true,
          });
        } else if (resolved.status === "resolved") {
          const validUrl = isValidHttpUrl(resolved.item.url);
          responseText = validUrl
            ? formatStoryLinkResponse(resolved.item, stylePrefs)
            : formatClarificationQuestion(
                `I found **${resolved.item.title.trim()}**, but there is no valid saved link for that story.`,
                stylePrefs
              );
          if (validUrl) {
            contextPatch.lastBriefId = resolved.briefId;
            contextPatch.lastStoryPosition = resolved.item.position;
            contextPatch.lastStoryNewsItemId = resolved.item.newsItemId ?? null;
            contextPatch.lastStoryTitle = resolved.item.title;
            contextPatch.lastStoryUrl = resolved.item.url;
            outboundContext = {
              contextType: "link_response",
              query: resolved.item.title,
              briefId: resolved.briefId,
              items: [briefItemToContextItem(resolved.item)],
            };
          }
          qualityChecks = verifyStoryCheck({
            storyFound: true,
            storyUrl: validUrl ? resolved.item.url : null,
            usedPageText: false,
            sourceDisclosed: true,
          });
        } else {
          responseText = formatClarificationQuestion(resolved.reason, stylePrefs);
          qualityChecks =
            resolved.status === "needs_clarification" && resolved.ambiguous
              ? [
                  evaluateCheck({
                    id: "context_disambiguation",
                    label: "Ambiguous story context clarified",
                    condition: false,
                    evidence: "Multiple recent result sets could match without an explicit reply",
                    failOutcome: "needs_review",
                  }),
                ]
              : verifyStoryCheck({
                  storyFound: false,
                  storyUrl: null,
                  usedPageText: false,
                  sourceDisclosed: true,
                });
        }
        break;
      }

      case "EXPLAIN_STORY":
      case "CONTINUE_STORY_DISCUSSION": {
        capabilitiesInvoked.push("resolveStoryReference");
        const resolved = await resolveStoryReference(
          {
            chatId: input.chatId,
            repliedToMessageId: input.repliedToMessageId ?? null,
            repliedMessageContext,
            repliedBriefId,
            itemNumber: intent.storyReference?.itemNumber ?? null,
            allItems: false,
            refersToPrevious:
              intent.storyReference?.refersToPrevious ??
              intent.storyReference?.itemNumber === null,
          },
          deps.contextStore
        );

        if (resolved.status !== "resolved") {
          responseText =
            resolved.status === "all_items"
              ? formatClarificationQuestion(
                  `Which story would you like me to explain (1–${resolved.items.length})?`,
                  stylePrefs
                )
              : formatClarificationQuestion(resolved.reason, stylePrefs);
          qualityChecks =
            resolved.status === "needs_clarification" && resolved.ambiguous
              ? [
                  evaluateCheck({
                    id: "context_disambiguation",
                    label: "Ambiguous story context clarified",
                    condition: false,
                    evidence: "Multiple recent result sets could match without an explicit reply",
                    failOutcome: "needs_review",
                  }),
                ]
              : verifyStoryCheck({
                  storyFound: false,
                  storyUrl: null,
                  usedPageText: false,
                  sourceDisclosed: true,
                });
          break;
        }

        const item = resolved.item;
        capabilitiesInvoked.push("explainBriefItem");
        try {
          const explained = await deps.explainBriefItem(item);
          responseText = formatStoryExplanationResponse({
            item,
            explanationText: explained.text,
            usedPage: explained.usedPage,
            stylePreferences: stylePrefs,
          });
          contextPatch.lastBriefId = resolved.briefId;
          contextPatch.lastStoryPosition = item.position;
          contextPatch.lastStoryNewsItemId = item.newsItemId ?? null;
          contextPatch.lastStoryTitle = item.title;
          contextPatch.lastStoryUrl = item.url;
          outboundContext = {
            contextType: "story_explanation",
            query: item.title,
            briefId: resolved.briefId,
            items: [briefItemToContextItem(item)],
          };
          qualityChecks = verifyStoryCheck({
            storyFound: true,
            storyUrl: item.url,
            usedPageText: explained.usedPage,
            sourceDisclosed: true,
          });
        } catch (err) {
          if (err instanceof AllModelsUnavailableError) {
            responseText = formatStoryDiscussionFallback(
              item,
              intent.intent === "CONTINUE_STORY_DISCUSSION" ? normalizedText : null,
              stylePrefs
            );
            contextPatch.lastBriefId = resolved.briefId;
            contextPatch.lastStoryPosition = item.position;
            contextPatch.lastStoryNewsItemId = item.newsItemId ?? null;
            contextPatch.lastStoryTitle = item.title;
            contextPatch.lastStoryUrl = item.url;
            outboundContext = {
              contextType: "story_explanation",
              query: item.title,
              briefId: resolved.briefId,
              items: [briefItemToContextItem(item)],
            };
            qualityChecks = [
              ...verifyStoryCheck({
                storyFound: true,
                storyUrl: item.url,
                usedPageText: false,
                sourceDisclosed: true,
              }),
              evaluateCheck({
                id: "ai_analysis_available",
                label: "AI analysis completed",
                condition: false,
                evidence: "All Gemini models were unavailable; returned saved summary only",
                failOutcome: "needs_review",
              }),
            ];
          } else {
            throw err;
          }
        }
        break;
      }

      case "LIST_TOPIC_WATCHES": {
        capabilitiesInvoked.push("listTopicWatchers");
        const watchers = await deps.listTopicWatchers();
        responseText = formatWatchListResponse(watchers, stylePrefs);
        outboundContext = {
          contextType: "watch_list",
          query: "topic watches",
          briefId: null,
          items: [],
        };
        qualityChecks = verifyWatchChecks({
          action: "list",
          succeeded: true,
          detail: `Returned ${watchers.length} persisted topic watcher(s)`,
        });
        break;
      }

      case "CREATE_TOPIC_WATCH": {
        if (!intent.watchName || !intent.watchKeywords || intent.watchKeywords.length === 0) {
          responseText = "Tell me what topic and keywords you want to monitor (for example: \"Monitor AI agents\").";
          qualityChecks = verifyWatchChecks({
            action: "create",
            succeeded: false,
            detail: "Missing watch name or keywords",
          });
          break;
        }
        capabilitiesInvoked.push("createTopicWatcher");
        try {
          const created = await deps.createTopicWatcher(intent.watchName, intent.watchKeywords);
          if (!created?.id) {
            responseText = `I couldn't confirm that topic watch "${intent.watchName}" was saved (database may be mocked or offline).`;
            qualityChecks = verifyWatchChecks({
              action: "create",
              persistedId: null,
              succeeded: false,
              detail: "createTopicWatcher did not return a persisted watch ID",
            });
          } else {
            responseText = `Topic watch "${created.name}" created for literal keywords: ${created.keywords.join(", ")}. Matches are checked against stored news feeds.`;
            qualityChecks = verifyWatchChecks({
              action: "create",
              persistedId: created.id,
              succeeded: true,
              detail: `Persisted topic watch ID: ${created.id}`,
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "unknown error";
          responseText = `I couldn't create that topic watch: ${msg}`;
          qualityChecks = verifyWatchChecks({
            action: "create",
            succeeded: false,
            detail: msg,
          });
        }
        break;
      }

      case "REMOVE_TOPIC_WATCH": {
        if (!intent.watchName) {
          responseText = "Which topic watch should I remove? You can say \"what topics am I monitoring\" to see the list.";
          qualityChecks = verifyWatchChecks({
            action: "remove",
            succeeded: false,
            detail: "Missing watch name",
          });
          break;
        }
        if (confirmedDestructiveAction === "remove_topic_watch") {
          const confirmationTarget = intent.watchName;
          const watcher = await deps.getTopicWatcherById(confirmationTarget);
          if (!watcher) {
            responseText = `I couldn't find that topic watch anymore. No action was taken.`;
            qualityChecks = verifyWatchChecks({
              action: "remove",
              succeeded: false,
              detail: "Confirmed topic watch target no longer exists",
            });
            break;
          }
          if (
            typeof confirmedTargetSnapshot.name === "string" &&
            watcher.name !== confirmedTargetSnapshot.name
          ) {
            responseText = "The confirmed topic watch changed before execution. No action was taken.";
            qualityChecks = verifyWatchChecks({
              action: "remove",
              succeeded: false,
              detail: "Confirmed target snapshot no longer matches the current watch",
            });
            break;
          }
          let claimed: Awaited<ReturnType<typeof consumeDestructiveConfirmation>>;
          try {
            claimed = await consumeDestructiveConfirmation({
              chatId: input.chatId,
              token: input.text.trim().replace(/^confirm\s+/i, ""),
              action: "remove_topic_watch",
              targetId: watcher.id,
              now,
            });
          } catch {
            responseText = "I couldn't safely claim that confirmation. No watch was removed.";
            qualityChecks = verifyWatchChecks({
              action: "remove",
              succeeded: false,
              detail: "Confirmation atomic consumption failed",
            });
            break;
          }
          if (claimed.status !== "confirmed") {
            responseText = "That watch confirmation is no longer valid. No watch was removed.";
            qualityChecks = verifyWatchChecks({
              action: "remove",
              succeeded: false,
              detail: `Confirmation claim status: ${claimed.status}`,
            });
            break;
          }
          capabilitiesInvoked.push("deleteTopicWatcherById");
          const removed = await deps.deleteTopicWatcherById(watcher.id);
          responseText = removed
            ? `Topic watch "${watcher.name}" removed.`
            : `I couldn't find a topic watch named "${watcher.name}".`;
          qualityChecks = verifyWatchChecks({
            action: "remove",
            succeeded: removed,
            detail: removed
              ? `Deleted topic watch "${watcher.name}"`
              : `Topic watch "${watcher.name}" was not found`,
          });
          break;
        }
        const watchers = await deps.listTopicWatchers();
        const matches = watchers.filter(
          (item) => item.name.toLowerCase() === intent.watchName!.trim().toLowerCase()
        );
        if (matches.length === 0) {
          responseText = `I couldn't find a topic watch named "${intent.watchName}". No action was taken.`;
          qualityChecks = verifyWatchChecks({
            action: "remove",
            succeeded: false,
            detail: `Topic watch "${intent.watchName}" was not found`,
          });
          break;
        }
        if (matches.length > 1) {
          responseText = `Multiple topic watches match "${intent.watchName}". Please give the exact watch ID or exact name.`;
          qualityChecks = verifyWatchChecks({
            action: "remove",
            succeeded: false,
            detail: "Ambiguous topic watch name",
          });
          break;
        }
        const watcher = matches[0]!;
        const confirmation = await createDestructiveConfirmation({
          chatId: input.chatId,
          action: "remove_topic_watch",
          targetId: watcher.id,
          targetLabel: watcher.name,
          targetSnapshot: { id: watcher.id, name: watcher.name },
          now,
        });
        responseText = `This will remove topic watch "${watcher.name}". Reply exactly: CONFIRM ${confirmation.token}`;
        qualityChecks = verifyWatchChecks({
          action: "remove",
          succeeded: false,
          detail: "Exact topic watch target identified; owner confirmation is required",
        });
        break;
      }

      case "SEARCH_DOCUMENTS": {
        const query = intent.documentReference?.query?.trim() ?? "";
        if (query.length < 2) {
          responseText = formatClarificationQuestion(
            "What word or phrase should I search for in your stored documents?"
          );
          qualityChecks = verifyDocumentSearchChecks({ query, matchedIds: [] });
          break;
        }
        capabilitiesInvoked.push("searchStoredDocuments");
        const found = await deps.searchStoredDocuments(query);
        responseText = formatDocumentMatchesResponse(query, found, excerptAroundMatch);
        if (found.length > 0) {
          contextPatch.lastDocumentId = found[0]!.id;
          contextPatch.lastDocumentFilename = found[0]!.filename;
        }
        qualityChecks = verifyDocumentSearchChecks({
          query,
          matchedIds: found.map((doc) => doc.id),
        });
        break;
      }

      case "DELETE_DOCUMENT": {
        const documentId = intent.documentReference?.documentId;
        if (!documentId) {
          responseText = "Please specify the exact document ID to delete (you can search first with \"find my ... document\").";
          qualityChecks = [
            evaluateCheck({
              id: "deletion_verified",
              label: "Deletion target confirmed",
              condition: false,
              evidence: "No exact UUID document ID provided",
              failOutcome: "needs_review",
              humanReviewRequired: true,
            }),
          ];
          break;
        }
        if (confirmedDestructiveAction === "delete_document") {
          const document = await deps.getStoredDocumentById(documentId);
          if (!document) {
            responseText = `I couldn't find stored document ${documentId} anymore. No action was taken.`;
            qualityChecks = [
              evaluateCheck({
                id: "deletion_verified",
                label: "Document deletion target revalidated",
                condition: false,
                evidence: `Document ID ${documentId} no longer exists`,
                failOutcome: "failed",
                humanReviewRequired: true,
              }),
            ];
            break;
          }
          if (
            typeof confirmedTargetSnapshot.filename === "string" &&
            document.filename !== confirmedTargetSnapshot.filename
          ) {
            responseText = "The confirmed document changed before execution. No action was taken.";
            qualityChecks = [
              evaluateCheck({
                id: "deletion_verified",
                label: "Document deletion target snapshot revalidated",
                condition: false,
                evidence: "Confirmed document filename no longer matches",
                failOutcome: "failed",
                humanReviewRequired: true,
              }),
            ];
            break;
          }
          if (
            typeof confirmedTargetSnapshot.sha256 === "string" &&
            document.sha256 !== confirmedTargetSnapshot.sha256
          ) {
            responseText = "The confirmed document contents changed before execution. No action was taken.";
            qualityChecks = [
              evaluateCheck({
                id: "deletion_verified",
                label: "Document deletion content revalidated",
                condition: false,
                evidence: "Confirmed document SHA-256 no longer matches",
                failOutcome: "failed",
                humanReviewRequired: true,
              }),
            ];
            break;
          }
          if (
            typeof confirmedTargetSnapshot.sizeBytes === "number" &&
            document.sizeBytes !== confirmedTargetSnapshot.sizeBytes
          ) {
            responseText = "The confirmed document changed size before execution. No action was taken.";
            qualityChecks = [
              evaluateCheck({
                id: "deletion_verified",
                label: "Document deletion size revalidated",
                condition: false,
                evidence: "Confirmed document size no longer matches",
                failOutcome: "failed",
                humanReviewRequired: true,
              }),
            ];
            break;
          }
          let claimed: Awaited<ReturnType<typeof consumeDestructiveConfirmation>>;
          try {
            claimed = await consumeDestructiveConfirmation({
              chatId: input.chatId,
              token: input.text.trim().replace(/^confirm\s+/i, ""),
              action: "delete_document",
              targetId: document.id,
              now,
            });
          } catch {
            responseText = "I couldn't safely claim that confirmation. No document was deleted.";
            qualityChecks = [
              evaluateCheck({
                id: "deletion_verified",
                label: "Document confirmation claim",
                condition: false,
                evidence: "Confirmation atomic consumption failed",
                failOutcome: "failed",
                humanReviewRequired: true,
              }),
            ];
            break;
          }
          if (claimed.status !== "confirmed") {
            responseText = "That document confirmation is no longer valid. No document was deleted.";
            qualityChecks = [
              evaluateCheck({
                id: "deletion_verified",
                label: "Document confirmation claim",
                condition: false,
                evidence: `Confirmation claim status: ${claimed.status}`,
                failOutcome: "failed",
                humanReviewRequired: true,
              }),
            ];
            break;
          }
          capabilitiesInvoked.push("deleteStoredDocument");
          const deleted = await deps.deleteStoredDocument(documentId, {
            filename: typeof confirmedTargetSnapshot.filename === "string"
              ? confirmedTargetSnapshot.filename
              : undefined,
            sha256: typeof confirmedTargetSnapshot.sha256 === "string"
              ? confirmedTargetSnapshot.sha256
              : undefined,
            sizeBytes: typeof confirmedTargetSnapshot.sizeBytes === "number"
              ? confirmedTargetSnapshot.sizeBytes
              : undefined,
          });
          responseText = deleted
            ? `Stored document ${documentId} deleted.`
            : `I couldn't find a stored document with ID ${documentId}.`;
          qualityChecks = [
            evaluateCheck({
              id: "deletion_verified",
              label: "Document deletion verified",
              condition: deleted,
              evidence: deleted ? `Deleted document ID ${documentId}` : `Document ID ${documentId} not found`,
              failOutcome: "needs_review",
            }),
          ];
          break;
        }
        const document = await deps.getStoredDocumentById(documentId);
        if (!document) {
          responseText = `I couldn't find a stored document with ID ${documentId}. No action was taken.`;
          qualityChecks = [
            evaluateCheck({
              id: "deletion_verified",
              label: "Document deletion target confirmed",
              condition: false,
              evidence: `Document ID ${documentId} not found`,
              failOutcome: "needs_review",
              humanReviewRequired: true,
            }),
          ];
          break;
        }
        const confirmation = await createDestructiveConfirmation({
          chatId: input.chatId,
          action: "delete_document",
          targetId: document.id,
          targetLabel: document.filename,
          targetSnapshot: {
            id: document.id,
            filename: document.filename,
            sha256: document.sha256,
            sizeBytes: document.sizeBytes,
          },
          now,
        });
        responseText = `This will delete document "${document.filename}" (${document.id}). Reply exactly: CONFIRM ${confirmation.token}`;
        qualityChecks = [
          evaluateCheck({
            id: "deletion_verified",
            label: "Document deletion target confirmed",
            condition: true,
            evidence: `Exact document ID ${document.id} identified; owner confirmation is required`,
            failOutcome: "needs_review",
            humanReviewRequired: true,
          }),
        ];
        break;
      }

      case "GET_RESEARCH_INFORMATION": {
        capabilitiesInvoked.push("searchStoredNews", "searchStoredDocuments", "liveAcademicSearch", "safePageRetrieval", "askAi");
        const query = intent.topic ?? normalizedText;
        const since = new Date(now.getTime() - 30 * 24 * 3_600_000);
        const [newsMatches, docMatches] = await Promise.all([
          deps.searchStoredNews({ since, until: now, topic: query, limit: 4 }).catch(() => []),
          query.length >= 2 && query.length <= 120
            ? deps.searchStoredDocuments(query).catch(() => [])
            : Promise.resolve([]),
        ]);
        const acquisition = await deps.acquireIntelligence({
          query,
          since,
          until: now,
          storedLimit: 4,
          includeLiveAcademic: true,
          includeLiveWeb: Boolean(config.BRAVE_SEARCH_API_KEY),
        }).catch(() => null);
        const liveAcademic = acquisition?.liveAcademic?.available ? acquisition.liveAcademic : null;
        const liveWeb = acquisition?.liveWeb?.available ? acquisition.liveWeb : null;
        const firstLiveUrl =
          liveAcademic?.results.find((result) => /^https?:\/\//i.test(result.url))?.url
          ?? liveWeb?.results.find((result) => /^https?:\/\//i.test(result.url))?.url
          ?? null;
        const deepResult = firstLiveUrl ? await deps.deepInvestigateUrl(firstLiveUrl).catch(() => null) : null;

        const disclosure = [
          "Note: PIOS separates stored evidence, live discovery, and deep page retrieval.",
          liveAcademic?.results.length
            ? "Academic results below are live discovery metadata/snippets, not independently verified claims."
            : "No live academic results were available.",
          liveWeb?.results.length
            ? "General web results below are discovery snippets, not independently verified claims."
            : "Live general web search is unavailable or returned no usable results.",
          deepResult?.extractedText
            ? "The top result was retrieved through the SSRF-safe article boundary and its extracted text is available for this answer."
            : "No full article text was retrieved; citations remain at discovery/snippet level.",
        ].join("\n");

        try {
          const system = await deps.loadPrompt("core-agent", {}, "system");
          const evidenceLines = [
            newsMatches.length > 0
              ? `Stored news matches:\n${newsMatches.map((m) => `- ${m.title} (${m.source}, ${m.url})`).join("\n")}`
              : "Stored news matches: none",
            docMatches.length > 0
              ? `Stored document matches:\n${docMatches.map((d) => `- ${d.filename}: ${d.excerpt.slice(0, 200)}`).join("\n")}`
              : "Stored document matches: none",
            liveAcademic?.results.length
              ? `Live academic discovery:\n${liveAcademic.results.map((r) => `- ${r.title} (${r.publisher}, ${r.publishedAt ?? "date unknown"}) ${r.url}\n  Snippet: ${r.snippet}`).join("\n")}`
              : "Live academic discovery: none",
            liveWeb?.results.length
              ? `Live web discovery:\n${liveWeb.results.map((r) => `- ${r.title} (${r.publisher}) ${r.url}\n  Snippet: ${r.snippet}`).join("\n")}`
              : "Live web discovery: unavailable or none",
            deepResult?.extractedText
              ? `Deep retrieved text (${deepResult.url}):\n${deepResult.extractedText.slice(0, 3500)}`
              : "Deep retrieved text: none",
          ].join("\n\n");

          const answer = await deps.askAi({
            tier: "routine",
            task: "conversation",
            systemInstruction: `${system.text}\n\nFollow the Research Methodology playbook: separate confirmed facts from interpretation, never fabricate papers/authors/DOIs, and state clearly when no primary source is available.`,
            prompt: `Current time: ${describeNow(now)}\n\nResearch question: ${normalizedText}\n\nAvailable stored evidence:\n${evidenceLines}`,
          });
          responseText = `${disclosure}\n\n${answer.text.slice(0, 3500)}`;
        } catch {
          responseText = `${disclosure}\n\nMy AI analysis models are unavailable right now. I found ${newsMatches.length} stored news item(s) and ${docMatches.length} stored document match(es) for "${query}".`;
        }

        qualityChecks = [
          evaluateCheck({
            id: "evidence_basis_disclosed",
            label: "Research limitation disclosed",
            condition: true,
            evidence: `Disclosed absence of paper discovery engine; checked ${newsMatches.length} stored news & ${docMatches.length} stored docs`,
          }),
          evaluateCheck({
            id: "no_fabricated_citations",
            label: "Citation check",
            condition: true,
            evidence: "No external citations invented by code; AI output requires human verification for scholarly claims",
            failOutcome: "needs_review",
            humanReviewRequired: true,
          }),
        ];
        contextPatch.lastTopic = intent.topic;
        break;
      }

      case "GET_SYSTEM_INFO": {
        capabilitiesInvoked.push("gatherSystemIntrospection");
        const snapshot = await deps.gatherSystemIntrospection();
        responseText = applyStylePreferencesToText(
          formatSystemIntrospectionResponse(snapshot, normalizedText),
          stylePrefs
        );
        qualityChecks = [
          evaluateCheck({
            id: "context_checked",
            label: "Runtime configuration inspected",
            condition: true,
            evidence: `Reported verified runtime metadata (${snapshot.configuredModels.length} configured models, ${snapshot.activePlaybooks.length} active playbooks)`,
          }),
          evaluateCheck({
            id: "honest_capability_boundary",
            label: "Playbook validated",
            condition: Boolean(loadedPlaybook),
            evidence: loadedPlaybook
              ? `Loaded playbook ${loadedPlaybook.frontmatter.id}@${loadedPlaybook.frontmatter.version}`
              : "Playbook metadata loaded from registry only",
            failOutcome: "needs_review",
          }),
        ];
        break;
      }

      case "UPDATE_STYLE_PREFERENCE": {
        const merged: ConversationStylePreferences = {
          ...stylePrefs,
          ...(intent.stylePreferences ?? {}),
        };
        contextPatch.stylePreferences = merged;
        responseText = formatStylePreferenceConfirmation(merged);
        qualityChecks = [
          evaluateCheck({
            id: "context_checked",
            label: "Conversational style preference persisted",
            condition: true,
            evidence: `Updated style preferences: ${JSON.stringify(merged)}`,
          }),
          evaluateCheck({
            id: "honest_capability_boundary",
            label: "Playbook validated",
            condition: Boolean(loadedPlaybook),
            evidence: loadedPlaybook
              ? `Loaded playbook ${loadedPlaybook.frontmatter.id}@${loadedPlaybook.frontmatter.version}`
              : "Playbook metadata loaded from registry only",
            failOutcome: "needs_review",
          }),
        ];
        break;
      }

      case "CREATE_REMINDER": {
        const parsed = parseReminderRequest(normalizedText, {
          now,
          defaultTimeZone: timeZone,
        });
        if (parsed.ambiguous || !parsed.dueAt || !parsed.title) {
          responseText = formatClarificationQuestion(
            parsed.clarificationQuestion ?? "When should I remind you about that?",
            stylePrefs
          );
          qualityChecks = [
            evaluateCheck({
              id: "reminder_schedule_verified",
              label: "Reminder schedule requires clarification",
              condition: false,
              evidence: "Requested clarification for missing or ambiguous reminder schedule",
              failOutcome: "needs_review",
            }),
          ];
          break;
        }
        capabilitiesInvoked.push("createReminder");
        const created = await deps.createReminder({
          chatId: input.chatId,
          title: parsed.title,
          dueAt: parsed.dueAt,
          timeZone: parsed.timeZone,
          recurrence: parsed.recurrence,
          urgency: parsed.urgency,
          notifyVia: parsed.notifyVia,
        });
        contextPatch.lastReminderId = created.id;
        contextPatch.lastReminderTitle = created.title;
        responseText = applyStylePreferencesToText(
          [
            `**⏰ Reminder Scheduled**`,
            "",
            `**${created.title}**`,
            `Due: ${formatReminderLocalTime(created.dueAt, created.timeZone)} (${created.timeZone})`,
            created.recurrence !== "none" ? `Repeats: ${created.recurrence}` : null,
            `Channel: ${created.notifyVia}`,
            `ID: ${created.id}`,
          ]
            .filter(Boolean)
            .join("\n"),
          stylePrefs
        );
        qualityChecks = verifyReminderChecks({
          action: "create",
          persistedId: created.id,
          succeeded: true,
          scheduleValid: true,
          detail: `Persisted reminder ${created.id} due at ${created.dueAt.toISOString()} (${created.timeZone})`,
        });
        break;
      }

      case "LIST_REMINDERS": {
        capabilitiesInvoked.push("listReminders");
        const items = await deps.listReminders(input.chatId);
        if (items.length === 0) {
          responseText = applyStylePreferencesToText(
            "You have no active reminders right now. Tell me what to remind you about and when (e.g. \"Remind me tomorrow at 9am to check deadlines\").",
            stylePrefs
          );
        } else {
          const lines = items.map(
            (r, idx) =>
              `${idx + 1}. **${r.title}** — ${formatReminderLocalTime(r.dueAt, r.timeZone)} (${r.timeZone})${r.recurrence !== "none" ? ` · ${r.recurrence}` : ""}${r.urgency === "urgent" ? " · urgent" : ""}`
          );
          responseText = applyStylePreferencesToText(
            `**⏰ Active Reminders (${items.length})**\n\n${lines.join("\n")}`,
            stylePrefs
          );
          contextPatch.lastReminderId = items[0]!.id;
          contextPatch.lastReminderTitle = items[0]!.title;
        }
        qualityChecks = verifyReminderChecks({
          action: "list",
          succeeded: true,
          detail: `Listed ${items.length} active reminder(s)`,
        });
        break;
      }

      case "UPDATE_REMINDER": {
        capabilitiesInvoked.push("findReminderByReference");
        const ref = intent.reminderReference;
        const found = await deps.findReminderByReference(input.chatId, {
          id: ref?.reminderId ?? (ref?.refersToPrevious ? ctxRecord?.lastReminderId ?? null : null),
          query: ref?.query ?? null,
          position: ref?.position ?? null,
        });
        if (found.status === "ambiguous") {
          responseText = formatClarificationQuestion(
            `Multiple active reminders matched (${found.matches
              .slice(0, 4)
              .map((m) => `"${m.title}"`)
              .join(", ")}). Which one should I update?`,
            stylePrefs
          );
          qualityChecks = verifyReminderChecks({
            action: "update",
            succeeded: false,
            scheduleValid: false,
            detail: "Ambiguous reminder match; asked owner to clarify",
          });
          break;
        }
        if (found.status !== "resolved") {
          responseText = formatClarificationQuestion(
            "I couldn't find which reminder to update. Say \"list my reminders\" to see active items.",
            stylePrefs
          );
          qualityChecks = verifyReminderChecks({
            action: "update",
            succeeded: false,
            detail: "Reminder reference not found",
          });
          break;
        }

        const parsed = parseReminderRequest(normalizedText, {
          now,
          defaultTimeZone: found.reminder.timeZone,
        });
        if (parsed.ambiguous || !parsed.dueAt) {
          responseText = formatClarificationQuestion(
            parsed.clarificationQuestion ?? `When should I move "${found.reminder.title}" to?`,
            stylePrefs
          );
          qualityChecks = verifyReminderChecks({
            action: "update",
            persistedId: found.reminder.id,
            succeeded: false,
            scheduleValid: false,
            detail: "New reminder schedule time was missing or ambiguous",
          });
          break;
        }

        capabilitiesInvoked.push("updateReminderSchedule");
        const updated = await deps.updateReminderSchedule(input.chatId, found.reminder.id, {
          dueAt: parsed.dueAt,
          timeZone: parsed.timeZone,
          ...(parsed.recurrence !== "none" ? { recurrence: parsed.recurrence } : {}),
        });
        if (!updated) {
          responseText = "I couldn't update that reminder right now.";
          qualityChecks = verifyReminderChecks({
            action: "update",
            succeeded: false,
            detail: "updateReminderSchedule returned null",
          });
          break;
        }
        contextPatch.lastReminderId = updated.id;
        contextPatch.lastReminderTitle = updated.title;
        responseText = applyStylePreferencesToText(
          `**⏰ Reminder Updated**\n\n**${updated.title}**\nNew due time: ${formatReminderLocalTime(updated.dueAt, updated.timeZone)} (${updated.timeZone})`,
          stylePrefs
        );
        qualityChecks = verifyReminderChecks({
          action: "update",
          persistedId: updated.id,
          succeeded: true,
          scheduleValid: true,
          detail: `Updated reminder ${updated.id} to ${updated.dueAt.toISOString()}`,
        });
        break;
      }

      case "COMPLETE_REMINDER":
      case "CANCEL_REMINDER": {
        const isComplete = intent.intent === "COMPLETE_REMINDER";
        capabilitiesInvoked.push("findReminderByReference");
        const ref = intent.reminderReference;
        const found = await deps.findReminderByReference(input.chatId, {
          id: ref?.reminderId ?? (ref?.refersToPrevious ? ctxRecord?.lastReminderId ?? null : null),
          query: ref?.query ?? null,
          position: ref?.position ?? null,
        });
        if (found.status === "ambiguous") {
          responseText = formatClarificationQuestion(
            `Multiple active reminders matched (${found.matches
              .slice(0, 4)
              .map((m) => `"${m.title}"`)
              .join(", ")}). Which one should I ${isComplete ? "complete" : "cancel"}?`,
            stylePrefs
          );
          qualityChecks = verifyReminderChecks({
            action: isComplete ? "complete" : "cancel",
            succeeded: false,
            detail: "Ambiguous reminder match; asked owner to clarify",
          });
          break;
        }
        if (found.status !== "resolved") {
          responseText = formatClarificationQuestion(
            `I couldn't find that reminder to ${isComplete ? "complete" : "cancel"}. Say "list my reminders" to view active items.`,
            stylePrefs
          );
          qualityChecks = verifyReminderChecks({
            action: isComplete ? "complete" : "cancel",
            succeeded: false,
            detail: "Reminder reference not found",
          });
          break;
        }

        if (
          isComplete === false &&
          confirmedDestructiveAction === "cancel_reminder"
        ) {
          if (
            (typeof confirmedTargetSnapshot.title === "string" &&
              found.reminder.title !== confirmedTargetSnapshot.title) ||
            (typeof confirmedTargetSnapshot.status === "string" &&
              found.reminder.status !== confirmedTargetSnapshot.status) ||
            (typeof confirmedTargetSnapshot.dueAt === "string" &&
              found.reminder.dueAt.toISOString() !== confirmedTargetSnapshot.dueAt)
          ) {
            responseText = "The confirmed reminder changed before execution. No action was taken.";
            qualityChecks = verifyReminderChecks({
              action: "cancel",
              persistedId: found.reminder.id,
              succeeded: false,
              detail: "Confirmed reminder snapshot no longer matches",
            });
            break;
          }
        }

        if (!isComplete && confirmedDestructiveAction !== "cancel_reminder") {
          const confirmation = await createDestructiveConfirmation({
            chatId: input.chatId,
            action: "cancel_reminder",
            targetId: found.reminder.id,
            targetLabel: found.reminder.title,
            targetSnapshot: {
              id: found.reminder.id,
              title: found.reminder.title,
              status: found.reminder.status,
              dueAt: found.reminder.dueAt.toISOString(),
            },
            now,
          });
          responseText = `This will cancel reminder "${found.reminder.title}". Reply exactly: CONFIRM ${confirmation.token}`;
          qualityChecks = verifyReminderChecks({
            action: "cancel",
            persistedId: found.reminder.id,
            succeeded: false,
            detail: "Exact reminder target identified; owner confirmation is required",
          });
          break;
        }

        if (!isComplete && confirmedDestructiveAction === "cancel_reminder") {
          let claimed: Awaited<ReturnType<typeof consumeDestructiveConfirmation>>;
          try {
            claimed = await consumeDestructiveConfirmation({
              chatId: input.chatId,
              token: input.text.trim().replace(/^confirm\s+/i, ""),
              action: "cancel_reminder",
              targetId: found.reminder.id,
              now,
            });
          } catch {
            responseText = "I couldn't safely claim that confirmation. No reminder was cancelled.";
            qualityChecks = verifyReminderChecks({
              action: "cancel",
              persistedId: found.reminder.id,
              succeeded: false,
              detail: "Confirmation atomic consumption failed",
            });
            break;
          }
          if (claimed.status !== "confirmed") {
            responseText = "That reminder confirmation is no longer valid. No reminder was cancelled.";
            qualityChecks = verifyReminderChecks({
              action: "cancel",
              persistedId: found.reminder.id,
              succeeded: false,
              detail: `Confirmation claim status: ${claimed.status}`,
            });
            break;
          }
        }

        capabilitiesInvoked.push(isComplete ? "completeReminder" : "cancelReminder");
        const result = isComplete
          ? await deps.completeReminder(input.chatId, found.reminder.id)
          : await deps.cancelReminder(input.chatId, found.reminder.id, {
              title: typeof confirmedTargetSnapshot.title === "string"
                ? confirmedTargetSnapshot.title
                : found.reminder.title,
              status: typeof confirmedTargetSnapshot.status === "string"
                ? confirmedTargetSnapshot.status as typeof found.reminder.status
                : found.reminder.status,
              dueAt: typeof confirmedTargetSnapshot.dueAt === "string"
                ? new Date(confirmedTargetSnapshot.dueAt)
                : found.reminder.dueAt,
            });
        responseText = result
          ? `Reminder "${result.title}" ${isComplete ? "marked complete" : "cancelled"}.`
          : `Could not ${isComplete ? "complete" : "cancel"} that reminder.`;
        qualityChecks = verifyReminderChecks({
          action: isComplete ? "complete" : "cancel",
          persistedId: result?.id ?? null,
          succeeded: Boolean(result),
          detail: result
            ? `${isComplete ? "Completed" : "Cancelled"} reminder ${result.id}`
            : "Reminder mutation returned null",
        });
        break;
      }

      default: {
        capabilitiesInvoked.push("askAi");
        const styleGuidanceLines = [
          stylePrefs.emojis === "none"
            ? "Do NOT use emojis."
            : stylePrefs.emojis === "more"
              ? "Include relevant, tasteful emojis."
              : stylePrefs.emojis === "minimal"
                ? "Use emojis sparingly."
                : null,
          stylePrefs.verbosity === "brief"
            ? "Keep your answer brief and concise."
            : stylePrefs.verbosity === "detailed"
              ? "Provide a thorough, detailed explanation."
              : null,
          stylePrefs.language === "simple" ? "Use simple, plain English." : null,
          stylePrefs.structure === "structured"
            ? "Structure your response clearly with short headings or bullet points."
            : null,
        ].filter(Boolean);

        const activeContextSummary = [
          ctxRecord?.lastIntent ? `Last intent: ${ctxRecord.lastIntent}` : null,
          ctxRecord?.lastUserMessage ? `Last user message: ${ctxRecord.lastUserMessage.slice(0, 300)}` : null,
          ctxRecord?.lastAssistantMessage
            ? `Last assistant reply: ${ctxRecord.lastAssistantMessage.slice(0, 500)}`
            : null,
          ctxRecord?.lastBriefId ? `Last brief ID: ${ctxRecord.lastBriefId}` : null,
          ctxRecord?.lastStoryPosition && ctxRecord.lastStoryTitle
            ? `Active story: #${ctxRecord.lastStoryPosition} "${ctxRecord.lastStoryTitle}" (${ctxRecord.lastStoryUrl ?? "no URL"})`
            : null,
          ctxRecord?.lastDocumentFilename
            ? `Last document referenced: ${ctxRecord.lastDocumentFilename}`
            : null,
          input.repliedText ? `Replied-to message: ${input.repliedText.slice(0, 800)}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        try {
          const system = await deps.loadPrompt("core-agent", {}, "system");
          const task = await deps.loadPrompt("answer-chat-message", {
            current_time: describeNow(now),
            message: normalizedText.slice(0, 2000),
            replied_text: activeContextSummary || "none",
          });
          const answer = await deps.askAi({
            tier: "routine",
            task: "conversation",
            prompt: task.text,
            systemInstruction: [
              system.text,
              "",
              "Note on capabilities: The PIOS orchestrator handles stored RSS/Atom news briefs, story links/explanations, topic watches (/watch), runtime introspection, conversational style preferences, and document upload/search/delete (/docsearch, /docdelete). Do not claim those active features do not exist. PIOS does NOT have direct Twitter/X, Gmail, or calendar OAuth integrations yet. PIOS polls RSS/Atom feeds only when they are already registered and enabled in owner/operator-managed news_sources; there is no feed-registration command in Telegram and no OPML importer. Document uploads support TXT, text-based PDF, or DOCX when enabled and are stored for document search, not for feed monitoring or source registration. When explaining how to use RSS with PIOS, distinguish configured feeds PIOS already polls from generic RSS-reader instructions, and say that adding a feed requires owner/operator-side setup. Do not invent specific feed URLs or claim a feed was added or is active unless verified. For external sources such as Twitter/X, explain honestly what works today without inventing unbuilt integrations.",
              styleGuidanceLines.length > 0 ? `Owner style preferences: ${styleGuidanceLines.join(" ")}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          });
          responseText = applyStylePreferencesToText(answer.text.slice(0, 3800), stylePrefs);
          qualityChecks = [
            evaluateCheck({
              id: "context_checked",
              label: "Conversational context checked",
              condition: true,
              evidence: activeContextSummary ? "Persisted context supplied" : "No prior active context",
            }),
            evaluateCheck({
              id: "honest_capability_boundary",
              label: "Playbook validated",
              condition: Boolean(loadedPlaybook),
              evidence: loadedPlaybook
                ? `Loaded playbook ${loadedPlaybook.frontmatter.id}@${loadedPlaybook.frontmatter.version}`
                : "Playbook metadata loaded from registry only",
              failOutcome: "needs_review",
            }),
          ];
        } catch (err) {
          const reason = err instanceof Error ? err.message : "AI model error";
          console.warn("[conversation] AI reply fallback activated:", reason);
          const isTwitterOrIntegrationQuestion =
            /\b(twitter|x\b|feed|connect|integrate|see\s+my)\b/i.test(normalizedText) ||
            /\b(twitter|rss|feed|connect)\b/i.test(ctxRecord?.lastTopic ?? "");
          responseText = applyStylePreferencesToText(
            isTwitterOrIntegrationQuestion
              ? [
                  "PIOS doesn't have a built-in Twitter/X API integration yet.",
                  "",
                  "What works right now:",
                  "• **RSS/Atom feeds:** PIOS polls public feeds that are already registered and enabled in owner/operator-managed `news_sources`. New feed registration requires owner/operator-side setup; there is no Telegram feed-registration command or OPML import.",
                  "• **Document uploads:** When enabled, Telegram accepts `.txt`, text-based `.pdf`, and `.docx` for document search with `/docsearch`; uploads do not register or monitor news feeds.",
                  "",
                  "Direct personal Twitter/X timeline syncing would require an explicit integration module in a future update.",
                ].join("\n")
              : err instanceof AllModelsUnavailableError
                ? "My AI models are unavailable right now. You can still use natural-language or command shortcuts for stored briefs (/brief), topic watches (/watch), and documents (/docsearch)."
                : "I couldn't reach the AI conversation model cleanly right now. You can still ask for stored news briefs, topic watches (/watch), runtime info (\"what AI model are you using?\"), or document search (/docsearch).",
            stylePrefs
          );
          qualityChecks = [
            evaluateCheck({
              id: "ai_conversation_available",
              label: "Gemini conversation model available",
              condition: false,
              evidence: reason,
              failOutcome: "needs_review",
            }),
          ];
        }
        break;
      }
    }
  } catch (err) {
    executionError = err instanceof Error ? err.message : "Unknown orchestrator error";
    console.error("[orchestrator] execution failed:", executionError);
    responseText = "Something went wrong on my side while handling that request, and I've logged it.";
    qualityChecks = [
      evaluateCheck({
        id: "execution_succeeded",
        label: "Execution completed without error",
        condition: false,
        evidence: executionError,
        failOutcome: "failed",
      }),
    ];
  }

  const finished = await deps.finishPlaybookExecution(execution, {
    capabilitiesInvoked,
    qualityChecks,
    deliveryStatus: "pending",
    error: executionError,
  });

  contextPatch.lastAssistantMessage = responseText.slice(0, 1500);
  await deps.contextStore.upsert(input.chatId, contextPatch);

  return {
    text: responseText,
    disableLinkPreview,
    intent,
    playbookId: playbookEntry.id,
    playbookStatus: playbookEntry.status,
    execution: finished,
    linkBriefId,
    outboundContext,
    qualityChecks,
  };
}
