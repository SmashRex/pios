import { eq, sql } from "drizzle-orm";
import { isDatabaseConfigured } from "../config.js";
import { db } from "../db/client.js";
import { retentionPolicies } from "../db/schema.js";

export type RetentionPolicyConfig = {
  policyKey: string;
  targetTable: "scheduler_job_runs" | "scheduled_deliveries" | "news_items" | "email_deliveries";
  retentionDays: number;
  enabled: boolean;
  dryRunOnly: boolean;
  description: string;
};

export type RetentionRunResult = {
  policyKey: string;
  targetTable: string;
  dryRun: boolean;
  affectedCount: number;
};

export const DEFAULT_RETENTION_POLICIES: readonly RetentionPolicyConfig[] = [
  {
    policyKey: "scheduler_job_runs_90d",
    targetTable: "scheduler_job_runs",
    retentionDays: 90,
    enabled: true,
    dryRunOnly: false,
    description: "Prune completed/failed scheduler worker attempt logs older than 90 days.",
  },
  {
    policyKey: "scheduled_deliveries_90d",
    targetTable: "scheduled_deliveries",
    retentionDays: 90,
    enabled: true,
    dryRunOnly: true,
    description: "Report scheduled delivery audit rows older than 90 days (dry-run by default).",
  },
  {
    policyKey: "news_items_180d",
    targetTable: "news_items",
    retentionDays: 180,
    enabled: true,
    dryRunOnly: true,
    description: "Audit unreferenced stored news items older than 180 days (dry-run by default).",
  },
  {
    policyKey: "email_deliveries_180d",
    targetTable: "email_deliveries",
    retentionDays: 180,
    enabled: true,
    dryRunOnly: true,
    description: "Audit email delivery ledger entries older than 180 days (dry-run by default).",
  },
];

export async function ensureDefaultRetentionPolicies(): Promise<void> {
  if (!isDatabaseConfigured) return;
  for (const policy of DEFAULT_RETENTION_POLICIES) {
    await db
      .insert(retentionPolicies)
      .values(policy)
      .onConflictDoNothing({ target: retentionPolicies.policyKey });
  }
}

export async function listRetentionPolicies() {
  if (!isDatabaseConfigured) {
    return DEFAULT_RETENTION_POLICIES.map((p, idx) => ({
      id: `default-${idx}`,
      ...p,
      lastRunAt: null,
      lastAffectedCount: 0,
      updatedAt: new Date(),
    }));
  }
  await ensureDefaultRetentionPolicies();
  return db.select().from(retentionPolicies);
}

export async function runRetentionSweep(
  options: { now?: Date; forceDryRun?: boolean } = {}
): Promise<RetentionRunResult[]> {
  if (!isDatabaseConfigured) {
    return DEFAULT_RETENTION_POLICIES.map((p) => ({
      policyKey: p.policyKey,
      targetTable: p.targetTable,
      dryRun: true,
      affectedCount: 0,
    }));
  }

  const now = options.now ?? new Date();
  await ensureDefaultRetentionPolicies();
  const policies = await db.select().from(retentionPolicies);
  const results: RetentionRunResult[] = [];

  for (const policy of policies) {
    if (!policy.enabled) continue;
    const cutoff = new Date(now.getTime() - policy.retentionDays * 86_400_000);
    const dryRun = options.forceDryRun ? true : policy.dryRunOnly;
    let affected = 0;

    if (policy.targetTable === "scheduler_job_runs") {
      if (dryRun) {
        const res = await db.execute(sql`
          SELECT count(*)::int AS cnt FROM scheduler_job_runs
          WHERE started_at < ${cutoff} AND outcome IN ('succeeded', 'failed', 'lease_expired')
        `);
        affected = Number((res.rows[0] as { cnt?: number })?.cnt ?? 0);
      } else {
        const res = await db.execute(sql`
          DELETE FROM scheduler_job_runs
          WHERE started_at < ${cutoff} AND outcome IN ('succeeded', 'failed', 'lease_expired')
        `);
        affected = res.rowCount ?? 0;
      }
    } else if (policy.targetTable === "scheduled_deliveries") {
      if (dryRun) {
        const res = await db.execute(sql`
          SELECT count(*)::int AS cnt FROM scheduled_deliveries WHERE created_at < ${cutoff}
        `);
        affected = Number((res.rows[0] as { cnt?: number })?.cnt ?? 0);
      } else {
        const res = await db.execute(sql`
          DELETE FROM scheduled_deliveries WHERE created_at < ${cutoff}
        `);
        affected = res.rowCount ?? 0;
      }
    } else if (policy.targetTable === "email_deliveries") {
      if (dryRun) {
        const res = await db.execute(sql`
          SELECT count(*)::int AS cnt FROM email_deliveries WHERE created_at < ${cutoff}
        `);
        affected = Number((res.rows[0] as { cnt?: number })?.cnt ?? 0);
      } else {
        const res = await db.execute(sql`
          DELETE FROM email_deliveries WHERE created_at < ${cutoff}
        `);
        affected = res.rowCount ?? 0;
      }
    } else if (policy.targetTable === "news_items") {
      // Never delete stories still linked to briefs or watcher matches!
      if (dryRun) {
        const res = await db.execute(sql`
          SELECT count(*)::int AS cnt FROM news_items ni
          WHERE ni.first_seen_at < ${cutoff}
            AND NOT EXISTS (SELECT 1 FROM brief_items bi WHERE bi.news_item_id = ni.id)
            AND NOT EXISTS (SELECT 1 FROM topic_watcher_matches twm WHERE twm.news_item_id = ni.id)
        `);
        affected = Number((res.rows[0] as { cnt?: number })?.cnt ?? 0);
      } else {
        const res = await db.execute(sql`
          DELETE FROM news_items ni
          WHERE ni.first_seen_at < ${cutoff}
            AND NOT EXISTS (SELECT 1 FROM brief_items bi WHERE bi.news_item_id = ni.id)
            AND NOT EXISTS (SELECT 1 FROM topic_watcher_matches twm WHERE twm.news_item_id = ni.id)
        `);
        affected = res.rowCount ?? 0;
      }
    }

    await db
      .update(retentionPolicies)
      .set({ lastRunAt: now, lastAffectedCount: affected, updatedAt: now })
      .where(eq(retentionPolicies.id, policy.id));

    results.push({
      policyKey: policy.policyKey,
      targetTable: policy.targetTable,
      dryRun,
      affectedCount: affected,
    });
  }

  return results;
}
