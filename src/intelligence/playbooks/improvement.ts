import { z } from "zod";
import { getRegisteredPlaybook } from "./registry.js";

export const playbookImprovementProposalSchema = z.object({
  id: z.string().min(4).max(80),
  playbookId: z.string().min(2).max(80),
  fromVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  proposedVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  reason: z.string().min(10).max(1000),
  proposedChangeSummary: z.string().min(10).max(2000),
  status: z.enum(["proposed", "approved", "rejected"]),
  requiresOwnerApproval: z.literal(true),
  createdAt: z.string().datetime(),
  reviewedAt: z.string().datetime().nullable().default(null),
});

export type PlaybookImprovementProposal = z.infer<typeof playbookImprovementProposalSchema>;

/**
 * Creates a validated playbook improvement proposal. Playbooks can never
 * self-modify silently; owner approval is always mandatory.
 */
export function createImprovementProposal(input: {
  id: string;
  playbookId: string;
  proposedVersion: string;
  reason: string;
  proposedChangeSummary: string;
  now?: Date;
}): PlaybookImprovementProposal {
  const entry = getRegisteredPlaybook(input.playbookId);
  if (!entry) {
    throw new Error(`Cannot propose improvement for unregistered playbook "${input.playbookId}"`);
  }
  if (input.proposedVersion === entry.version) {
    throw new Error("Proposed version must differ from the current playbook version");
  }

  return playbookImprovementProposalSchema.parse({
    id: input.id,
    playbookId: entry.id,
    fromVersion: entry.version,
    proposedVersion: input.proposedVersion,
    reason: input.reason,
    proposedChangeSummary: input.proposedChangeSummary,
    status: "proposed",
    requiresOwnerApproval: true,
    createdAt: (input.now ?? new Date()).toISOString(),
    reviewedAt: null,
  });
}
