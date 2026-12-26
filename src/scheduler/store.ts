import { sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { nextDailyInstant, nextWeeklyInstant } from "./clock.js";
import { safeOperationalError } from "./safe-error.js";
import { JobExecutionError, type SchedulerJob } from "./types.js";

type JobRow = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  schedule_type: "once" | "interval" | "daily" | "weekly";
  interval_seconds: number | null;
  local_time: string | null;
  time_zone: string | null;
  attempts: number;
  max_attempts: number;
  idempotency_key: string;
};

function toJob(row: JobRow): SchedulerJob {
  return {
    id: row.id,
    kind: row.kind,
    payload: row.payload,
    scheduleType: row.schedule_type,
    intervalSeconds: row.interval_seconds,
    localTime: row.local_time,
    timeZone: row.time_zone,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    idempotencyKey: row.idempotency_key,
  };
}

export async function enqueueRecurringJobs(options: {
  collectionIntervalSeconds: number;
  dailyBriefTime: string;
  timeZone: string;
}): Promise<void> {
  const now = new Date();
  await db.execute(sql`
    INSERT INTO scheduler_jobs (
      kind, payload, status, run_at, schedule_type, interval_seconds,
      attempts, max_attempts, idempotency_key
    )
    VALUES (
      'collect_news', '{}'::jsonb, 'pending', ${now},
      'interval', ${options.collectionIntervalSeconds}, 0, 5, 'system:collect-news'
    )
    ON CONFLICT (idempotency_key) DO NOTHING
  `);

  const firstDailyRun = nextDailyInstant(options.dailyBriefTime, options.timeZone, now);
  await db.execute(sql`
    INSERT INTO scheduler_jobs (
      kind, payload, status, run_at, schedule_type, local_time, time_zone,
      attempts, max_attempts, idempotency_key
    )
    VALUES (
      'daily_brief', '{}'::jsonb, 'pending', ${firstDailyRun},
      'daily', ${options.dailyBriefTime}, ${options.timeZone}, 0, 5,
      'system:daily-brief'
    )
    ON CONFLICT (idempotency_key) DO NOTHING
  `);

  const weeklyDay = 0; // Sunday 18:00 local time (configurable via email_preferences)
  const weeklyTime = "18:00";
  const firstWeeklyRun = nextWeeklyInstant(weeklyDay, weeklyTime, options.timeZone, now);
  await db.execute(sql`
    INSERT INTO scheduler_jobs (
      kind, payload, status, run_at, schedule_type, interval_seconds, local_time, time_zone,
      attempts, max_attempts, idempotency_key
    )
    VALUES (
      'weekly_digest', '{}'::jsonb, 'pending', ${firstWeeklyRun},
      'weekly', ${weeklyDay}, ${weeklyTime}, ${options.timeZone}, 0, 5,
      'system:weekly-digest'
    )
    ON CONFLICT (idempotency_key) DO NOTHING
  `);

  await db.execute(sql`
    INSERT INTO scheduler_jobs (
      kind, payload, status, run_at, schedule_type, interval_seconds,
      attempts, max_attempts, idempotency_key
    )
    VALUES (
      'deliver_reminders', '{}'::jsonb, 'pending', ${now},
      'interval', 60, 0, 5, 'system:deliver-reminders'
    )
    ON CONFLICT (idempotency_key) DO NOTHING
  `);

  const firstRetentionRun = nextDailyInstant("03:15", options.timeZone, now);
  await db.execute(sql`
    INSERT INTO scheduler_jobs (
      kind, payload, status, run_at, schedule_type, local_time, time_zone,
      attempts, max_attempts, idempotency_key
    )
    VALUES (
      'run_retention_cleanup', '{}'::jsonb, 'pending', ${firstRetentionRun},
      'daily', '03:15', ${options.timeZone}, 0, 5, 'system:retention-cleanup'
    )
    ON CONFLICT (idempotency_key) DO NOTHING
  `);
}

export async function claimDueJobs(
  workerId: string,
  limit: number,
  leaseSeconds: number,
  allowedKinds: string[],
  now: Date = new Date()
): Promise<SchedulerJob[]> {
  if (allowedKinds.length === 0) return [];
  const kinds = sql.join(allowedKinds.map((kind) => sql`${kind}`), sql`, `);
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE scheduler_jobs
      SET status = 'failed',
          last_error = 'Lease expired after final attempt',
          lease_owner = NULL,
          lease_expires_at = NULL,
          completed_at = ${now},
          updated_at = ${now}
      WHERE status = 'running'
        AND lease_expires_at <= ${now}
        AND attempts >= max_attempts
    `);

    const selected = await tx.execute(sql`
      SELECT id
      FROM scheduler_jobs
      WHERE run_at <= ${now}
        AND attempts < max_attempts
        AND kind IN (${kinds})
        AND (
          status = 'pending'
          OR (status = 'running' AND lease_expires_at <= ${now})
        )
      ORDER BY run_at, created_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    `);
    const ids = selected.rows.map((row) => (row as { id: string }).id);
    if (ids.length === 0) return [];
    const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

    const claimed = await tx.execute(sql`
      UPDATE scheduler_jobs
      SET status = 'running',
          attempts = attempts + 1,
          lease_owner = ${workerId},
          lease_expires_at = ${new Date(now.getTime() + leaseSeconds * 1000)},
          updated_at = ${now}
      WHERE id IN (${idList})
      RETURNING id, kind, payload, schedule_type, interval_seconds,
        local_time, time_zone, attempts, max_attempts, idempotency_key
    `);

    for (const row of claimed.rows as JobRow[]) {
      await tx.execute(sql`
        UPDATE scheduler_job_runs
        SET outcome = 'lease_expired',
            finished_at = ${now},
            error = 'Worker lease expired before completion'
        WHERE job_id = ${row.id} AND outcome = 'running'
      `);
      await tx.execute(sql`
        INSERT INTO scheduler_job_runs (job_id, attempt, worker_id, outcome)
        VALUES (${row.id}, ${row.attempts}, ${workerId}, 'running')
      `);
    }

    return (claimed.rows as JobRow[]).map(toJob);
  });
}

export async function extendJobLease(
  jobId: string,
  workerId: string,
  leaseSeconds: number
): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE scheduler_jobs
    SET lease_expires_at = ${new Date(Date.now() + leaseSeconds * 1000)},
        updated_at = now()
    WHERE id = ${jobId} AND status = 'running' AND lease_owner = ${workerId}
    RETURNING id
  `);
  return result.rows.length > 0;
}

export async function finishJob(job: SchedulerJob, workerId: string): Promise<void> {
  const now = new Date();
  let nextRun: Date | null = null;
  if (job.scheduleType === "interval") {
    if (!job.intervalSeconds || job.intervalSeconds < 1) {
      throw new JobExecutionError("Recurring interval is invalid", false);
    }
    nextRun = new Date(now.getTime() + job.intervalSeconds * 1000);
  } else if (job.scheduleType === "daily") {
    if (!job.localTime || !job.timeZone) {
      throw new JobExecutionError("Daily schedule is missing its local time or timezone", false);
    }
    nextRun = nextDailyInstant(job.localTime, job.timeZone, now);
  } else if (job.scheduleType === "weekly") {
    if (!job.localTime || !job.timeZone) {
      throw new JobExecutionError("Weekly schedule is missing its local time or timezone", false);
    }
    const dayOfWeek = typeof job.intervalSeconds === "number" ? job.intervalSeconds : 0;
    nextRun = nextWeeklyInstant(dayOfWeek, job.localTime, job.timeZone, now);
  }

  await db.transaction(async (tx) => {
    const updated = nextRun
      ? await tx.execute(sql`
          UPDATE scheduler_jobs
          SET status = 'pending', run_at = ${nextRun}, attempts = 0,
              lease_owner = NULL, lease_expires_at = NULL, last_error = NULL,
              completed_at = NULL, updated_at = ${now}
          WHERE id = ${job.id} AND lease_owner = ${workerId}
          RETURNING id
        `)
      : await tx.execute(sql`
          UPDATE scheduler_jobs
          SET status = 'completed', lease_owner = NULL, lease_expires_at = NULL,
              completed_at = ${now}, updated_at = ${now}
          WHERE id = ${job.id} AND lease_owner = ${workerId}
          RETURNING id
        `);
    if (updated.rows.length === 0) return;
    await tx.execute(sql`
      UPDATE scheduler_job_runs
      SET outcome = 'succeeded', finished_at = ${now}, error = NULL
      WHERE job_id = ${job.id} AND attempt = ${job.attempts}
        AND worker_id = ${workerId} AND outcome = 'running'
    `);
  });
}

export async function failJob(
  job: SchedulerJob,
  workerId: string,
  error: unknown
): Promise<void> {
  const now = new Date();
  const message = safeOperationalError(error, 500);
  const retryable = !(error instanceof JobExecutionError) || error.retryable;
  const terminal = !retryable || job.attempts >= job.maxAttempts;
  const jitter = 0.8 + Math.random() * 0.4;
  const backoffMs = Math.min(60_000 * 2 ** (job.attempts - 1), 15 * 60_000) * jitter;

  await db.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE scheduler_job_runs
      SET outcome = ${terminal ? "failed" : "retry"},
          finished_at = ${now}, error = ${message}
      WHERE job_id = ${job.id} AND attempt = ${job.attempts}
        AND worker_id = ${workerId} AND outcome = 'running'
    `);
    await tx.execute(sql`
      UPDATE scheduler_jobs
      SET status = ${terminal ? "failed" : "pending"},
          run_at = ${new Date(now.getTime() + Math.floor(backoffMs))},
          lease_owner = NULL, lease_expires_at = NULL, last_error = ${message},
          completed_at = ${terminal ? now : null}, updated_at = ${now}
      WHERE id = ${job.id} AND lease_owner = ${workerId}
    `);
  });
}
