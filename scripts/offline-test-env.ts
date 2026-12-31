import http from "node:http";
import https from "node:https";
import {
  Agent,
  Client,
  Dispatcher,
  Pool,
  getGlobalDispatcher,
  setGlobalDispatcher,
} from "undici";

/**
 * Shared offline test environment isolation helper.
 *
 * Call BEFORE dynamically importing any application module that imports `src/config.ts`.
 * Disables `.env` loading, clears all AI/database/external credentials, and provides a
 * multi-layer outbound network trap covering:
 *  - `globalThis.fetch`
 *  - `undici` global dispatcher (`undici.fetch` default path)
 *  - `undici` `Agent` / `Pool` / `Client` prototype `dispatch` (intercepts explicit
 *    per-request `{ dispatcher: new Agent(...) }` used by `safeFetchText`)
 *  - `node:http` and `node:https` `request` / `get`
 *
 * Note: Raw `node:net` TCP sockets and `node:dns` are NOT unconditionally blocked
 * because database integration tests (`test-phase4-reminders-db`, `test-phase5-playbooks-db`)
 * share this helper and connect via `pg` TCP sockets to PostgreSQL.
 */

export const OFFLINE_CLEARED_ENV_VARS = [
  "DATABASE_URL",
  "GEMINI_API_KEY",
  "GEMINI_API_KEY1",
  "GEMINI_API_KEY_1",
  "GEMINI_API_KEY_2",
  "GEMINI_API_KEY_3",
  "GEMINI_API_KEY_4",
  "OPENROUTER_API_KEY",
  "OPENROUTER_SITE_URL",
  "RESEND_API_KEY",
  "RESEND_FROM",
  "RESEND_TO",
  "TAVILY_API_KEY",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_OWNER_CHAT_ID1",
  "TELEGRAM_WEBHOOK_SECRET",
  "AI_MAX_DAILY_COST_USD",
] as const;

export function isolateOfflineTestEnv(): void {
  process.env.NODE_ENV = "test";
  process.env.PIOS_DISABLE_ENV_FILE = "true";
  process.env.PIOS_DISABLE_DB_PERSISTENCE = "true";
  for (const name of OFFLINE_CLEARED_ENV_VARS) {
    process.env[name] = "";
  }
}

function describeNodeHttpTarget(input: unknown): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  if (input && typeof input === "object") {
    const opts = input as { protocol?: string; hostname?: string; host?: string; port?: unknown; path?: string };
    const proto = opts.protocol ?? "http:";
    const host = opts.hostname ?? opts.host ?? "unknown-host";
    const port = opts.port ? `:${opts.port}` : "";
    const path = opts.path ?? "";
    return `${proto}//${host}${port}${path}`;
  }
  return "unknown";
}

export function installNoExternalFetchTrap(label = "offline test"): {
  getAttemptCount: () => number;
  reinstall: () => void;
  restore: () => void;
} {
  const originalFetch = globalThis.fetch;
  const originalGlobalDispatcher = getGlobalDispatcher();
  const originalAgentDispatch = Agent.prototype.dispatch;
  const originalPoolDispatch = Pool.prototype.dispatch;
  const originalClientDispatch = Client.prototype.dispatch;
  const originalHttpRequest = http.request;
  const originalHttpGet = http.get;
  const originalHttpsRequest = https.request;
  const originalHttpsGet = https.get;

  let attempts = 0;

  const trapFetch = (async (input: RequestInfo | URL, _init?: RequestInit) => {
    attempts += 1;
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    throw new Error(`[${label}] Unexpected outbound fetch blocked: ${raw.slice(0, 120)}`);
  }) as typeof fetch;

  class BlockingUndiciDispatcher extends Dispatcher {
    override dispatch(
      options: Dispatcher.DispatchOptions,
      handler: Dispatcher.DispatchHandler
    ): boolean {
      attempts += 1;
      const origin =
        typeof options.origin === "string"
          ? options.origin
          : options.origin instanceof URL
            ? options.origin.toString()
            : "";
      const err = new Error(
        `[${label}] Unexpected outbound undici request blocked: ${origin}${options.path ?? ""}`.slice(0, 160)
      );
      if (typeof handler?.onError === "function") {
        handler.onError(err);
        return false;
      }
      throw err;
    }

    override async close(): Promise<void> {}
    override async destroy(): Promise<void> {}
  }

  const blockingDispatcher = new BlockingUndiciDispatcher();

  const trapPrototypeDispatch = function (
    this: unknown,
    options: Dispatcher.DispatchOptions,
    handler: Dispatcher.DispatchHandler
  ): boolean {
    attempts += 1;
    const origin =
      typeof options.origin === "string"
        ? options.origin
        : options.origin instanceof URL
          ? options.origin.toString()
          : "";
    const err = new Error(
      `[${label}] Unexpected outbound undici dispatcher blocked: ${origin}${options.path ?? ""}`.slice(0, 160)
    );
    if (typeof handler?.onError === "function") {
      handler.onError(err);
      return false;
    }
    throw err;
  };

  const makeHttpTrap = (scheme: string) =>
    ((...args: unknown[]) => {
      attempts += 1;
      const target = describeNodeHttpTarget(args[0]);
      throw new Error(
        `[${label}] Unexpected outbound ${scheme} request blocked: ${target.slice(0, 120)}`
      );
    }) as typeof http.request;

  const trapHttp = makeHttpTrap("http");
  const trapHttps = makeHttpTrap("https");

  const applyAll = () => {
    globalThis.fetch = trapFetch;
    setGlobalDispatcher(blockingDispatcher);
    Agent.prototype.dispatch = trapPrototypeDispatch as typeof Agent.prototype.dispatch;
    Pool.prototype.dispatch = trapPrototypeDispatch as typeof Pool.prototype.dispatch;
    Client.prototype.dispatch = trapPrototypeDispatch as typeof Client.prototype.dispatch;
    http.request = trapHttp;
    http.get = trapHttp as typeof http.get;
    https.request = trapHttps;
    https.get = trapHttps as typeof https.get;
  };

  applyAll();

  return {
    getAttemptCount: () => attempts,
    reinstall: () => {
      applyAll();
    },
    restore: () => {
      globalThis.fetch = originalFetch;
      setGlobalDispatcher(originalGlobalDispatcher);
      Agent.prototype.dispatch = originalAgentDispatch;
      Pool.prototype.dispatch = originalPoolDispatch;
      Client.prototype.dispatch = originalClientDispatch;
      http.request = originalHttpRequest;
      http.get = originalHttpGet;
      https.request = originalHttpsRequest;
      https.get = originalHttpsGet;
    },
  };
}
