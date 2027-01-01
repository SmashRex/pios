export type DatabaseRuntimeState =
  | "mocked"
  | "initializing"
  | "ready"
  | "unavailable";

export type TelegramRuntimeState =
  | "disabled"
  | "starting"
  | "active"
  | "conflict"
  | "error"
  | "stopped";

export type SchedulerRuntimeState =
  | "disabled"
  | "idle"
  | "running"
  | "error"
  | "stopped";

export type RuntimeHealthSnapshot = {
  status: "ok" | "degraded" | "shutting_down";
  ready: boolean;
  uptimeSeconds: number;
  degradedReasons: string[];
  checks: {
    database: {
      configured: boolean;
      status: DatabaseRuntimeState;
      lastError: string | null;
    };
    telegram: {
      configured: boolean;
      mode: "polling" | "webhook";
      status: TelegramRuntimeState;
      lastError: string | null;
    };
    scheduler: {
      enabled: boolean;
      status: SchedulerRuntimeState;
      lastError: string | null;
      lastCycleAt: string | null;
    };
  };
  unhandledErrorCount: number;
  lastUnhandledError: { message: string; at: string } | null;
};

export type RuntimeStatusTracker = {
  initializeFromConfig(params: {
    databaseConfigured: boolean;
    telegramConfigured: boolean;
    telegramMode: "polling" | "webhook";
    telegramConfigIssue?: string | null;
  }): void;
  setDatabaseStatus(status: DatabaseRuntimeState, lastError?: string | null): void;
  setTelegramStatus(status: TelegramRuntimeState, lastError?: string | null): void;
  setSchedulerStatus(status: SchedulerRuntimeState, lastError?: string | null): void;
  recordSchedulerCycleSuccess(): void;
  markShuttingDown(): void;
  recordUnhandledError(message: string): void;
  getSnapshot(): RuntimeHealthSnapshot;
  resetForTest(): void;
};

export function createRuntimeStatusTracker(): RuntimeStatusTracker {
  let shuttingDown = false;
  let database: RuntimeHealthSnapshot["checks"]["database"] = {
    configured: false,
    status: "mocked",
    lastError: null,
  };
  let telegram: RuntimeHealthSnapshot["checks"]["telegram"] = {
    configured: false,
    mode: "polling",
    status: "disabled",
    lastError: null,
  };
  let scheduler: RuntimeHealthSnapshot["checks"]["scheduler"] = {
    enabled: false,
    status: "disabled",
    lastError: null,
    lastCycleAt: null,
  };
  let unhandledErrorCount = 0;
  let lastUnhandledError: { message: string; at: string } | null = null;

  return {
    initializeFromConfig(params) {
      shuttingDown = false;
      database = {
        configured: params.databaseConfigured,
        status: params.databaseConfigured ? "initializing" : "mocked",
        lastError: null,
      };
      const hasConfigError = Boolean(params.telegramConfigIssue);
      telegram = {
        configured: params.telegramConfigured,
        mode: params.telegramMode,
        status: hasConfigError
          ? "error"
          : params.telegramConfigured
            ? params.telegramMode === "webhook"
              ? "active"
              : "starting"
            : "disabled",
        lastError: params.telegramConfigIssue ?? null,
      };
      scheduler = {
        enabled: false,
        status: "disabled",
        lastError: null,
        lastCycleAt: null,
      };
    },
    setDatabaseStatus(status, lastError = null) {
      database = {
        ...database,
        status,
        lastError,
      };
    },
    setTelegramStatus(status, lastError = null) {
      telegram = {
        ...telegram,
        status,
        lastError,
      };
    },
    setSchedulerStatus(status, lastError = null) {
      scheduler = {
        ...scheduler,
        enabled: status === "running" || status === "idle" || status === "error",
        status,
        lastError,
      };
    },
    recordSchedulerCycleSuccess() {
      scheduler = {
        ...scheduler,
        enabled: true,
        status: "running",
        lastError: null,
        lastCycleAt: new Date().toISOString(),
      };
    },
    markShuttingDown() {
      shuttingDown = true;
    },
    recordUnhandledError(message) {
      unhandledErrorCount += 1;
      lastUnhandledError = {
        message,
        at: new Date().toISOString(),
      };
    },
    getSnapshot() {
      const degradedReasons: string[] = [];
      if (shuttingDown) {
        degradedReasons.push("Process is shutting down");
      }
      if (database.configured && database.status === "unavailable") {
        degradedReasons.push("Configured database is unavailable");
      }
      if (telegram.status === "error" || telegram.status === "conflict" || telegram.status === "stopped") {
        degradedReasons.push(`Telegram subsystem state is ${telegram.status}`);
      }
      if (scheduler.status === "error") {
        degradedReasons.push("Scheduler polling cycle failed");
      }
      if (unhandledErrorCount > 0) {
        degradedReasons.push(`Observed ${unhandledErrorCount} unhandled runtime error(s)`);
      }

      const status: RuntimeHealthSnapshot["status"] = shuttingDown
        ? "shutting_down"
        : degradedReasons.length > 0
          ? "degraded"
          : "ok";

      return {
        status,
        ready: status === "ok",
        uptimeSeconds: Math.round(process.uptime() * 100) / 100,
        degradedReasons,
        checks: {
          database: { ...database },
          telegram: { ...telegram },
          scheduler: { ...scheduler },
        },
        unhandledErrorCount,
        lastUnhandledError: lastUnhandledError ? { ...lastUnhandledError } : null,
      };
    },
    resetForTest() {
      shuttingDown = false;
      database = { configured: false, status: "mocked", lastError: null };
      telegram = { configured: false, mode: "polling", status: "disabled", lastError: null };
      scheduler = { enabled: false, status: "disabled", lastError: null, lastCycleAt: null };
      unhandledErrorCount = 0;
      lastUnhandledError = null;
    },
  };
}

export const sharedRuntimeStatus = createRuntimeStatusTracker();
