import type { IntentId } from "../interaction/intent-contract.js";
import { findPlaybooksForIntent, getRegisteredPlaybook, PLAYBOOK_REGISTRY } from "./registry.js";
import type { PlaybookRegistryEntry } from "./types.js";

export type PlaybookResolution =
  | {
      executable: true;
      playbook: PlaybookRegistryEntry;
      reason: string;
    }
  | {
      executable: false;
      playbook: PlaybookRegistryEntry | null;
      status: "planned" | "draft" | "disabled" | "unmapped";
      reason: string;
    };

/**
 * Resolves an intent (and optional LLM-recommended playbook ID) to a strictly
 * validated registry entry. Never executes planned, draft, disabled, or
 * unregistered playbooks.
 */
export function resolvePlaybookForIntent(
  intent: IntentId,
  recommendedPlaybookId?: string | null,
  registry: readonly PlaybookRegistryEntry[] = PLAYBOOK_REGISTRY
): PlaybookResolution {
  if (intent === "UNSUPPORTED_CAPABILITY") {
    return {
      executable: false,
      playbook: null,
      status: "unmapped",
      reason: "Intent maps to a capability that is not implemented yet.",
    };
  }

  // Primary intent precedence ensures specialised active playbooks win over
  // general fallback (e.g. CONTINUE_STORY_DISCUSSION -> news-intelligence first).
  const preferredOrder: Partial<Record<IntentId, string>> = {
    CONTINUE_STORY_DISCUSSION: "news-intelligence",
    GET_RESEARCH_INFORMATION: "research-methodology",
  };

  if (recommendedPlaybookId) {
    const recommended = getRegisteredPlaybook(recommendedPlaybookId, registry);
    if (recommended && recommended.intents.includes(intent)) {
      if (recommended.status === "active") {
        return {
          executable: true,
          playbook: recommended,
          reason: `Validated active playbook "${recommended.id}" for intent ${intent}`,
        };
      }
      return {
        executable: false,
        playbook: recommended,
        status: recommended.status,
        reason: `Playbook "${recommended.id}" is registered with status "${recommended.status}" and cannot execute yet.`,
      };
    }
  }

  const preferredId = preferredOrder[intent];
  if (preferredId) {
    const preferred = getRegisteredPlaybook(preferredId, registry);
    if (preferred && preferred.intents.includes(intent)) {
      if (preferred.status === "active") {
        return {
          executable: true,
          playbook: preferred,
          reason: `Selected preferred active playbook "${preferred.id}" for intent ${intent}`,
        };
      }
      return {
        executable: false,
        playbook: preferred,
        status: preferred.status,
        reason: `Preferred playbook "${preferred.id}" has status "${preferred.status}".`,
      };
    }
  }

  const matches = findPlaybooksForIntent(intent, registry);
  const activeMatch = matches.find((entry) => entry.status === "active");
  if (activeMatch) {
    return {
      executable: true,
      playbook: activeMatch,
      reason: `Matched active playbook "${activeMatch.id}" for intent ${intent}`,
    };
  }

  const nonActive = matches[0];
  if (nonActive && nonActive.status !== "active") {
    return {
      executable: false,
      playbook: nonActive,
      status: nonActive.status,
      reason: `Playbook "${nonActive.id}" is "${nonActive.status}" — underlying capability is not yet implemented.`,
    };
  }

  return {
    executable: false,
    playbook: null,
    status: "unmapped",
    reason: `No registered playbook supports intent "${intent}".`,
  };
}
