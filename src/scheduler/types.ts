export type SchedulerJob = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  scheduleType: "once" | "interval" | "daily" | "weekly";
  intervalSeconds: number | null;
  localTime: string | null;
  timeZone: string | null;
  attempts: number;
  maxAttempts: number;
  idempotencyKey: string;
};

export class JobExecutionError extends Error {
  constructor(
    message: string,
    readonly retryable = true
  ) {
    super(message);
  }
}

export type JobHandler = (job: SchedulerJob) => Promise<void>;
