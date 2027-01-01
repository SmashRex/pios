import type { AiDataSensitivity } from "../../ai/ai-provider.js";
import {
  SENSITIVITY_LEVELS,
  SENSITIVITY_TO_AI_TIER,
  type KnowledgeSensitivity,
} from "./constants.js";

/**
 * Returns the strictest sensitivity level across all supplied items.
 * Fails closed to "personal" (sensitive) when list is empty or contains unknown input.
 */
export function resolveMaxKnowledgeSensitivity(
  levels: readonly (KnowledgeSensitivity | null | undefined)[]
): KnowledgeSensitivity {
  if (levels.length === 0) return "personal";
  let maxRank = -1;
  for (const level of levels) {
    if (!level) {
      maxRank = Math.max(maxRank, SENSITIVITY_LEVELS.indexOf("personal"));
      continue;
    }
    const rank = SENSITIVITY_LEVELS.indexOf(level);
    if (rank === -1) {
      maxRank = Math.max(maxRank, SENSITIVITY_LEVELS.indexOf("confidential"));
    } else if (rank > maxRank) {
      maxRank = rank;
    }
  }
  return SENSITIVITY_LEVELS[maxRank] ?? "personal";
}

/**
 * Determines the outbound AI sensitivity tier for any prompt containing stored knowledge/documents.
 * Rule: any stored owner document excerpt defaults conservatively to "sensitive" unless explicitly classified "general".
 */
export function resolveOutboundAiSensitivity(params: {
  baseSensitivity?: AiDataSensitivity;
  includedDocumentSensitivities?: readonly (KnowledgeSensitivity | null | undefined)[];
  hasStoredDocumentExcerpts?: boolean;
}): {
  sensitivity: AiDataSensitivity;
  externalAiPermitted: boolean;
  reason: string;
} {
  const docs = params.includedDocumentSensitivities ?? [];
  const hasDocs = Boolean(params.hasStoredDocumentExcerpts) || docs.length > 0;

  if (!hasDocs) {
    return {
      sensitivity: params.baseSensitivity ?? "standard",
      externalAiPermitted: true,
      reason: "No stored owner document excerpts included",
    };
  }

  // Missing explicit per-document classification defaults conservatively to "personal" (sensitive).
  const maxDocSensitivity =
    docs.length > 0 ? resolveMaxKnowledgeSensitivity(docs) : "personal";

  if (maxDocSensitivity === "highly_sensitive") {
    return {
      sensitivity: "sensitive",
      externalAiPermitted: false,
      reason: "highly_sensitive documents are never sent to external AI providers",
    };
  }

  const mappedTier = SENSITIVITY_TO_AI_TIER[maxDocSensitivity];
  const effectiveTier: AiDataSensitivity =
    params.baseSensitivity === "sensitive" || mappedTier === "sensitive"
      ? "sensitive"
      : "standard";

  return {
    sensitivity: effectiveTier,
    externalAiPermitted: true,
    reason:
      effectiveTier === "sensitive"
        ? `Includes ${maxDocSensitivity} owner document excerpt(s); requires verified_no_train provider`
        : "All included documents are explicitly classified general",
  };
}

const SECRET_REDACTION_PATTERNS: readonly { pattern: RegExp; replacement: string }[] = [
  { pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g, replacement: "[REDACTED_API_KEY]" },
  { pattern: /\bsk-or-v1-[0-9A-Za-z_-]{20,}\b/g, replacement: "[REDACTED_API_KEY]" },
  { pattern: /\bsk-[0-9A-Za-z_-]{20,}\b/g, replacement: "[REDACTED_API_KEY]" },
  { pattern: /\bre_[0-9A-Za-z_-]{16,}\b/g, replacement: "[REDACTED_API_KEY]" },
  { pattern: /\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/g, replacement: "[REDACTED_BOT_TOKEN]" },
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi, replacement: "Bearer [REDACTED_TOKEN]" },
  { pattern: /\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi, replacement: "[REDACTED_DATABASE_URL]" },
];

/** Redacts common API keys, bot tokens, Bearer headers, and DB URLs before outbound AI calls or logs. */
export function redactSensitiveSecretsForAi(input: string): string {
  let out = input;
  for (const { pattern, replacement } of SECRET_REDACTION_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
