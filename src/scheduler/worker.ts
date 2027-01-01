import { randomUUID } from "node:crypto";
import { claimDueJobs, extendJobLease, failJob, finishJob } from "./store.js";
import { safeOperationalError } from "./safe-error.js";
import type { JobHandler } from "./types.js";

export type Scheduler = {
  start(): void;
  stop(): Promise<void>;
  runOnce(): Promise<void>;
};

export function createScheduler(options: {
  handlers: Record<string, JobHandler>;
  pollIntervalMs?: number;
  leaseSeconds?: number;
  concurrency?: number;
  workerId?: string;
  log?: Pick<Console, "error" | "info">;
  onCycleSuccess?: () => void;
  onCycleError?: (errorMessage: string) => void;
}): Scheduler {
  const workerId = options.workerId ?? `pi-os-${randomUUID()}`;
  const pollIntervalMs = options.pollIntervalMs ?? 5_000;
  const leaseSeconds = options.leaseSeconds ?? 300;
  const concurrency = options.concurrency ?? 2;
  const log = options.log ?? console;
  let stopped = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let activeCycle: Promise<void> | undefined;

  async function runOnce(): Promise<void> {
    const jobs = await claimDueJobs(
      workerId,
      concurrency,
      leaseSeconds,
      Object.keys(options.handlers)
    );
    await Promise.all(
      jobs.map(async (job) => {
        const heartbeat = setInterval(() => {
          void extendJobLease(job.id, workerId, leaseSeconds).catch((error: unknown) =>
            log.error(`[scheduler] could not extend lease for ${job.id}: ${safeOperationalError(error)}`)
          );
        }, Math.max(1_000, Math.floor((leaseSeconds * 1000) / 3)));
        try {
          const handler = options.handlers[job.kind];
          if (!handler) throw new Error(`No scheduler handler registered for ${job.kind}`);
          await handler(job);
          await finishJob(job, workerId);
        } catch (error) {
          log.error(
            `[scheduler] job ${job.id} (${job.kind}) failed: ${safeOperationalError(error)}`
          );
          await failJob(job, workerId, error);
        } finally {
          clearInterval(heartbeat);
        }
      })
    );
  }

  function scheduleNext(): void {
    if (stopped) return;
    timer = setTimeout(() => {
      activeCycle = runOnce()
        .then(() => {
          options.onCycleSuccess?.();
        })
        .catch((error: unknown) => {
          const safeMsg = safeOperationalError(error);
          log.error(`[scheduler] polling failed: ${safeMsg}`);
          options.onCycleError?.(safeMsg);
        })
        .finally(() => {
          activeCycle = undefined;
          scheduleNext();
        });
    }, pollIntervalMs);
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      scheduleNext();
      log.info(`[scheduler] worker ${workerId} started`);
    },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await activeCycle;
    },
    runOnce,
  };
}
