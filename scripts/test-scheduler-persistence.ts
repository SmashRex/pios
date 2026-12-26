import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { schedulerJobRuns, schedulerJobs } from "../src/db/schema.js";
import { nextDailyInstant } from "../src/scheduler/clock.js";
import {
  claimDueJobs,
  enqueueRecurringJobs,
  failJob,
  finishJob,
} from "../src/scheduler/store.js";
import { JobExecutionError } from "../src/scheduler/types.js";
import { safeOperationalError } from "../src/scheduler/safe-error.js";

async function main(): Promise<void> {
  assert.equal(
    nextDailyInstant("08:00", "Africa/Lagos", new Date("2026-12-26T06:00:00Z")).toISOString(),
    "2026-12-26T07:00:00.000Z"
  );
  assert.equal(
    nextDailyInstant("08:00", "Africa/Lagos", new Date("2026-12-26T07:30:00Z")).toISOString(),
    "2026-12-27T07:00:00.000Z"
  );
  assert.equal(
    nextDailyInstant("08:00", "UTC", new Date("2026-12-26T08:00:00Z")).toISOString(),
    "2026-12-27T08:00:00.000Z"
  );
  console.log("PASS local daily recurrence and timezone boundaries");

  if (process.env.PIOS_ALLOW_DB_TESTS !== "true") {
    throw new Error("Set PIOS_ALLOW_DB_TESTS=true to run isolated persistence tests");
  }
  const database = await db.execute<{ database_name: string }>(
    sql`SELECT current_database() AS database_name`
  );
  console.log(`Using configured test database: ${database.rows[0]?.database_name ?? "unknown"}`);
  assert.equal(
    safeOperationalError(new Error("Bearer secret-value postgresql://user:pass@host/db")).includes(
      "secret-value"
    ),
    false
  );

  const marker = `scheduler-test:${randomUUID()}`;
  const insertedIds: string[] = [];
  const createJob = async (key: string, maxAttempts = 2) => {
    const [job] = await db
      .insert(schedulerJobs)
      .values({
        kind: "scheduler_test",
        runAt: new Date(Date.now() - 1_000),
        scheduleType: "once",
        maxAttempts,
        idempotencyKey: `${marker}:${key}`,
      })
      .returning({ id: schedulerJobs.id });
    assert.ok(job);
    insertedIds.push(job.id);
    return job.id;
  };

  try {
    await enqueueRecurringJobs({
      collectionIntervalSeconds: 60,
      dailyBriefTime: "08:00",
      timeZone: "Africa/Lagos",
    });
    await enqueueRecurringJobs({
      collectionIntervalSeconds: 60,
      dailyBriefTime: "08:00",
      timeZone: "Africa/Lagos",
    });
    const recurringSeeds = await db
      .select({ id: schedulerJobs.id, kind: schedulerJobs.kind })
      .from(schedulerJobs)
      .where(inArray(schedulerJobs.idempotencyKey, ["system:collect-news", "system:daily-brief"]));
    assert.equal(recurringSeeds.length, 2);
    assert.deepEqual(new Set(recurringSeeds.map((job) => job.kind)), new Set(["collect_news", "daily_brief"]));
    console.log("PASS system schedules seed idempotently");

    const firstId = await createJob("concurrent-a");
    const secondId = await createJob("concurrent-b");
    const [firstClaims, secondClaims] = await Promise.all([
      claimDueJobs("test-worker-a", 1, 30, ["scheduler_test"]),
      claimDueJobs("test-worker-b", 1, 30, ["scheduler_test"]),
    ]);
    const claimedIds = [...firstClaims, ...secondClaims].map((job) => job.id);
    assert.equal(claimedIds.length, 2);
    assert.equal(new Set(claimedIds).size, 2);
    assert.deepEqual(new Set(claimedIds), new Set([firstId, secondId]));
    for (const job of firstClaims) await finishJob(job, "test-worker-a");
    for (const job of secondClaims) await finishJob(job, "test-worker-b");
    console.log("PASS concurrent workers claim disjoint jobs");

    const retryId = await createJob("retry");
    const [firstAttempt] = await claimDueJobs("retry-worker", 1, 30, ["scheduler_test"]);
    assert.equal(firstAttempt?.id, retryId);
    await failJob(firstAttempt!, "retry-worker", new JobExecutionError("temporary failure", true));
    const afterRetry = await db
      .select()
      .from(schedulerJobs)
      .where(eq(schedulerJobs.id, retryId))
      .limit(1);
    assert.equal(afterRetry[0]?.status, "pending");
    assert.equal(afterRetry[0]?.attempts, 1);
    await db
      .update(schedulerJobs)
      .set({ runAt: new Date(Date.now() - 1_000) })
      .where(eq(schedulerJobs.id, retryId));
    const [lastAttempt] = await claimDueJobs("retry-worker", 1, 30, ["scheduler_test"]);
    assert.equal(lastAttempt?.attempts, 2);
    await failJob(lastAttempt!, "retry-worker", new JobExecutionError("still failing", true));
    const failed = await db.select().from(schedulerJobs).where(eq(schedulerJobs.id, retryId)).limit(1);
    assert.equal(failed[0]?.status, "failed");
    assert.equal(failed[0]?.attempts, 2);
    console.log("PASS bounded retries and terminal failure");

    const recoveryId = await createJob("lease-recovery");
    const [leased] = await claimDueJobs("crashed-worker", 1, 30, ["scheduler_test"]);
    assert.equal(leased?.id, recoveryId);
    await db
      .update(schedulerJobs)
      .set({ runAt: new Date(Date.now() - 1_000), leaseExpiresAt: new Date(Date.now() - 1_000) })
      .where(eq(schedulerJobs.id, recoveryId));
    const [recovered] = await claimDueJobs("recovery-worker", 1, 30, ["scheduler_test"]);
    assert.equal(recovered?.id, recoveryId);
    assert.equal(recovered?.attempts, 2);
    const priorRun = await db
      .select()
      .from(schedulerJobRuns)
      .where(and(eq(schedulerJobRuns.jobId, recoveryId), eq(schedulerJobRuns.attempt, 1)))
      .limit(1);
    assert.equal(priorRun[0]?.outcome, "lease_expired");
    await finishJob(recovered!, "recovery-worker");
    console.log("PASS expired lease recovery after worker loss");

    const recurringId = await createJob("interval-recurrence");
    await db
      .update(schedulerJobs)
      .set({ scheduleType: "interval", intervalSeconds: 120 })
      .where(eq(schedulerJobs.id, recurringId));
    const [intervalJob] = await claimDueJobs("interval-worker", 1, 30, ["scheduler_test"]);
    assert.equal(intervalJob?.id, recurringId);
    const beforeFinish = Date.now();
    await finishJob(intervalJob!, "interval-worker");
    const nextOccurrence = await db
      .select()
      .from(schedulerJobs)
      .where(eq(schedulerJobs.id, recurringId))
      .limit(1);
    assert.equal(nextOccurrence[0]?.status, "pending");
    assert.equal(nextOccurrence[0]?.attempts, 0);
    assert.ok((nextOccurrence[0]?.runAt.getTime() ?? 0) >= beforeFinish + 119_000);
    assert.ok((nextOccurrence[0]?.runAt.getTime() ?? 0) <= beforeFinish + 121_000);
    console.log("PASS successful recurring jobs schedule their next interval");

    await db
      .update(schedulerJobs)
      .set({ runAt: new Date(Date.now() - 1_000) })
      .where(eq(schedulerJobs.id, recurringId));
    const [secondIntervalJob] = await claimDueJobs("interval-worker", 1, 30, ["scheduler_test"]);
    assert.equal(secondIntervalJob?.id, recurringId);
    assert.equal(secondIntervalJob?.attempts, 1);
    await finishJob(secondIntervalJob!, "interval-worker");
    const recurringRuns = await db
      .select()
      .from(schedulerJobRuns)
      .where(eq(schedulerJobRuns.jobId, recurringId));
    assert.equal(recurringRuns.length, 2);
    assert.ok(recurringRuns.every((run) => run.outcome === "succeeded"));
    console.log("PASS recurring execution history allows attempt counters to reset");

    const dailyId = await createJob("daily-recurrence");
    await db
      .update(schedulerJobs)
      .set({ scheduleType: "daily", localTime: "08:00", timeZone: "Africa/Lagos" })
      .where(eq(schedulerJobs.id, dailyId));
    const [dailyJob] = await claimDueJobs("daily-worker", 1, 30, ["scheduler_test"]);
    assert.equal(dailyJob?.id, dailyId);
    await finishJob(dailyJob!, "daily-worker");
    const nextDaily = await db
      .select()
      .from(schedulerJobs)
      .where(eq(schedulerJobs.id, dailyId))
      .limit(1);
    assert.equal(nextDaily[0]?.status, "pending");
    assert.equal(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Lagos",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(nextDaily[0]!.runAt),
      "08:00"
    );
    console.log("PASS daily recurrence persists the next owner-local run time");
  } finally {
    if (insertedIds.length > 0) {
      await db.delete(schedulerJobs).where(inArray(schedulerJobs.id, insertedIds));
    }
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("scheduler persistence test failed:", error);
  process.exitCode = 1;
});
