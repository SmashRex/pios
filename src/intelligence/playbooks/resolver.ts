import type { IntentId } from "../interaction/intent-contract.js";
import {
  findPlaybooksForIntent,
  getRegisteredPlaybook,
  PLAYBOOK_INTENT_PRECEDENCE,
  PLAYBOOK_REGISTRY,
} from "./registry.js";
import type { PlaybookRegistryEntry, RejectedPlaybookRecommendation } from "./types.js";

export type PlaybookResolution =
  | {
      executable: true;
      playbook: PlaybookRegistryEntry;
      reason: string;
      rejectedRecommendations: RejectedPlaybookRecommendation[];
    }
  | {
      executable: false;
      playbook: PlaybookRegistryEntry | null;
      status: "planned" | "draft" | "disabled" | "unmapped" | "ambiguous";
      reason: string;
      rejectedRecommendations: RejectedPlaybookRecommendation[];
    };

function rankActiveCandidates(
  intent: IntentId,
  activeCandidates: PlaybookRegistryEntry[],
  precedence: Readonly<Partial<Record<IntentId, readonly string[]>>>
): { selected: PlaybookRegistryEntry | null; ambiguous: boolean; reason: string } {
  if (activeCandidates.length === 0) {
    return { selected: null, ambiguous: false, reason: "No active candidates" };
  }
  if (activeCandidates.length === 1) {
    return {
      selected: activeCandidates[0]!,
      ambiguous: false,
      reason: `Single active candidate "${activeCandidates[0]!.id}" for intent ${intent}`,
    };
  }

  const explicitOrder = precedence[intent] ?? [];
  if (explicitOrder.length > 0) {
    for (const orderedId of explicitOrder) {
      const match = activeCandidates.find((entry) => entry.id === orderedId);
      if (match) {
        return {
          selected: match,
          ambiguous: false,
          reason: `Selected active playbook "${match.id}" via explicit precedence for intent ${intent}`,
        };
      }
    }
  }

  const allPrioritized = activeCandidates.every(
    (entry) => typeof entry.priority === "number" && Number.isFinite(entry.priority)
  );
  if (allPrioritized) {
    const sorted = [...activeCandidates].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    if ((sorted[0]!.priority ?? 0) !== (sorted[1]!.priority ?? 0)) {
      return {
        selected: sorted[0]!,
        ambiguous: false,
        reason: `Selected active playbook "${sorted[0]!.id}" by priority (${sorted[0]!.priority}) for intent ${intent}`,
      };
    }
  }

  return {
    selected: null,
    ambiguous: true,
    reason: `Multiple active playbooks match intent "${intent}" (${activeCandidates.map((c) => c.id).join(", ")}) without explicit precedence or distinct priority.`,
  };
}

/**
 * Resolves an intent (and optional AI-recommended playbook ID) deterministically:
 * - Unregistered, mismatched, planned, draft, or disabled recommendations are
 *   recorded as rejectedRecommendations and NEVER block an eligible active
 *   alternative for the same intent.
 * - Inactive preferred candidates never block eligible active alternatives.
 * - Competing active candidates use explicit precedence or distinct priorities;
 *   unresolved ties return `executable: false, status: "ambiguous"`.
 */
export function resolvePlaybookForIntent(
  intent: IntentId,
  recommendedPlaybookId?: string | null,
  registry: readonly PlaybookRegistryEntry[] = PLAYBOOK_REGISTRY,
  precedence: Readonly<Partial<Record<IntentId, readonly string[]>>> = PLAYBOOK_INTENT_PRECEDENCE
): PlaybookResolution {
  const rejectedRecommendations: RejectedPlaybookRecommendation[] = [];

  if (intent === "UNSUPPORTED_CAPABILITY") {
    if (recommendedPlaybookId) {
      rejectedRecommendations.push({
        playbookId: recommendedPlaybookId,
        reason: "Intent maps to an unimplemented capability",
        source: "recommended",
      });
    }
    return {
      executable: false,
      playbook: null,
      status: "unmapped",
      reason: "Intent maps to a capability that is not implemented yet.",
      rejectedRecommendations,
    };
  }

  const allMatches = findPlaybooksForIntent(intent, registry);
  const activeMatches = allMatches.filter((entry) => entry.status === "active");
  const nonActiveMatches = allMatches.filter((entry) => entry.status !== "active");

  // Record any rejected explicit recommendation without blocking eligible active alternatives.
  if (recommendedPlaybookId) {
    const recommended = getRegisteredPlaybook(recommendedPlaybookId, registry);
    if (!recommended) {
      rejectedRecommendations.push({
        playbookId: recommendedPlaybookId,
        reason: `Playbook "${recommendedPlaybookId}" is not registered`,
        source: "recommended",
      });
    } else if (!recommended.intents.includes(intent)) {
      rejectedRecommendations.push({
        playbookId: recommended.id,
        reason: `Playbook "${recommended.id}" does not declare intent "${intent}"`,
        source: "recommended",
      });
    } else if (recommended.status === "active") {
      return {
        executable: true,
        playbook: recommended,
        reason: `Validated active playbook "${recommended.id}" for intent ${intent}`,
        rejectedRecommendations,
      };
    } else {
      rejectedRecommendations.push({
        playbookId: recommended.id,
        reason: `Playbook "${recommended.id}" has status "${recommended.status}" and cannot execute`,
        source: "recommended",
      });
    }
  }

  // Evaluate explicit precedence candidates; record any ineligible preferred entry and fall through.
  const preferredOrder = precedence[intent] ?? [];
  for (const preferredId of preferredOrder) {
    const preferred = getRegisteredPlaybook(preferredId, registry);
    if (!preferred || !preferred.intents.includes(intent)) continue;
    if (preferred.status === "active") {
      return {
        executable: true,
        playbook: preferred,
        reason: `Selected preferred active playbook "${preferred.id}" for intent ${intent}`,
        rejectedRecommendations,
      };
    }
    if (!rejectedRecommendations.some((r) => r.playbookId === preferred.id)) {
      rejectedRecommendations.push({
        playbookId: preferred.id,
        reason: `Preferred playbook "${preferred.id}" has status "${preferred.status}" and cannot execute`,
        source: "preferred",
      });
    }
  }

  // Rank remaining active candidates deterministically.
  const ranked = rankActiveCandidates(intent, activeMatches, precedence);
  if (ranked.selected) {
    return {
      executable: true,
      playbook: ranked.selected,
      reason: ranked.reason,
      rejectedRecommendations,
    };
  }
  if (ranked.ambiguous) {
    return {
      executable: false,
      playbook: null,
      status: "ambiguous",
      reason: ranked.reason,
      rejectedRecommendations,
    };
  }

  // No active playbook exists: return the best matching non-active playbook for honest disclosure.
  const preferredNonActive =
    preferredOrder
      .map((id) => nonActiveMatches.find((m) => m.id === id))
      .find((entry): entry is PlaybookRegistryEntry => Boolean(entry)) ??
    nonActiveMatches[0];

  if (preferredNonActive && preferredNonActive.status !== "active") {
    return {
      executable: false,
      playbook: preferredNonActive,
      status: preferredNonActive.status,
      reason: `Playbook "${preferredNonActive.id}" is "${preferredNonActive.status}" — underlying capability is not yet implemented.`,
      rejectedRecommendations,
    };
  }

  return {
    executable: false,
    playbook: null,
    status: "unmapped",
    reason: `No registered playbook supports intent "${intent}".`,
    rejectedRecommendations,
  };
}
