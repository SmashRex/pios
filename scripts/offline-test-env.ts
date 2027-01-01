import http from "node:http";
import https from "node:https";
import http2 from "node:http2";
import { Agent, Dispatcher, getGlobalDispatcher, setGlobalDispatcher } from "undici";

/**
 * Shared offline test environment isolation helper.
 *
 * Call `isolateOfflineTestEnv()` BEFORE dynamically importing any application module
 * that imports `src/config.ts`.
 *
 * Network isolation boundaries for `installNoExternalFetchTrap()`:
 * - Traps outbound application HTTP/WebSocket transports:
 *   1. `globalThis.fetch`
 *   2. `undici` global dispatcher + `undici.Agent.prototype.dispatch` (catches explicit `{ dispatcher: new Agent() }`)
 *   3. `node:http` (`request` and `get`)
 *   4. `node:https` (`request` and `get`)
 *   5. `node:http2` (`connect`)
 *   6. `globalThis.WebSocket`
 * - Deliberately leaves `node:net`, `node:tls`, `node:dns`, and `node:child_process`
 *   unblocked so PostgreSQL (`pg`) verification suites and subprocess runners (such as
 *   temporary-workspace mutation checks) remain functional without interfering with Node internals.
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
  if (typeof input === "string") return input.slice(0, 120);
  if (input instanceof URL) return input.toString().slice(0, 120);
  if (input && typeof input === "object") {
    const obj = input as {
      protocol?: string;
      hostname?: string;
      host?: string;
      port?: string | number;
      path?: string;
    };
    const proto = obj.protocol ?? "";
    const host = obj.hostname ?? obj.host ?? "unknown-host";
    const port = obj.port ? `:${obj.port}` : "";
    const path = obj.path ?? "";
    return `${proto}//${host}${port}${path}`.slice(0, 120);
  }
  return "unknown-target";
}

export function installNoExternalFetchTrap(label = "offline test"): {
  getAttemptCount: () => number;
  reinstall: () => void;
  restore: () => void;
} {
  const originalFetch = globalThis.fetch;
  const originalWebSocket = globalThis.WebSocket;
  const originalGlobalDispatcher = getGlobalDispatcher();
  const originalAgentDispatch = Agent.prototype.dispatch;
  const originalHttpRequest = http.request;
  const originalHttpGet = http.get;
  const originalHttpsRequest = https.request;
  const originalHttpsGet = https.get;
  const originalHttp2Connect = http2.connect;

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

  const trapDispatcher = new (class extends Dispatcher {
    dispatch(
      options: Dispatcher.DispatchOptions,
      handler: Dispatcher.DispatchHandler
    ): boolean {
      attempts += 1;
      const origin = typeof options.origin === "string" ? options.origin : String(options.origin ?? "");
      const path = typeof options.path === "string" ? options.path : "";
      const err = new Error(
        `[${label}] Unexpected outbound undici request blocked: ${(origin + path).slice(0, 120)}`
      );
      const handlerWithLegacyError = handler as Dispatcher.DispatchHandler & {
        onRequestError?: (err: Error) => void;
      };
      if (typeof handlerWithLegacyError.onRequestError === "function") {
        handlerWithLegacyError.onRequestError(err);
      } else if (typeof handler.onError === "function") {
        handler.onError(err);
      }
      return false;
    }

    async close(): Promise<void> {}
    async destroy(): Promise<void> {}
  })();

  const trapAgentDispatch: typeof Agent.prototype.dispatch = function (
    options: Dispatcher.DispatchOptions,
    handler: Dispatcher.DispatchHandler
  ): boolean {
    attempts += 1;
    const origin = typeof options.origin === "string" ? options.origin : String(options.origin ?? "");
    const path = typeof options.path === "string" ? options.path : "";
    const err = new Error(
      `[${label}] Unexpected outbound undici agent dispatch blocked: ${(origin + path).slice(0, 120)}`
    );
    const handlerWithLegacyError = handler as Dispatcher.DispatchHandler & {
      onRequestError?: (err: Error) => void;
    };
    if (typeof handlerWithLegacyError.onRequestError === "function") {
      handlerWithLegacyError.onRequestError(err);
    } else if (typeof handler.onError === "function") {
      handler.onError(err);
    }
    return false;
  };

  const makeHttpTrap =
    (scheme: "http" | "https") =>
    (input: unknown, ..._rest: unknown[]): never => {
      attempts += 1;
      throw new Error(
        `[${label}] Unexpected outbound ${scheme} request blocked: ${describeNodeHttpTarget(input)}`
      );
    };

  const trapHttpRequest = makeHttpTrap("http") as typeof http.request;
  const trapHttpGet = makeHttpTrap("http") as typeof http.get;
  const trapHttpsRequest = makeHttpTrap("https") as typeof https.request;
  const trapHttpsGet = makeHttpTrap("https") as typeof https.get;

  const trapHttp2Connect = ((authority: unknown) => {
    attempts += 1;
    throw new Error(
      `[${label}] Unexpected outbound http2 connect blocked: ${describeNodeHttpTarget(authority)}`
    );
  }) as typeof http2.connect;

  const TrapWebSocket = class {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;

    constructor(url: string | URL) {
      attempts += 1;
      throw new Error(
        `[${label}] Unexpected outbound WebSocket blocked: ${String(url).slice(0, 120)}`
      );
    }
  } as unknown as typeof WebSocket;

  const installAll = () => {
    globalThis.fetch = trapFetch;
    if (typeof originalWebSocket !== "undefined") {
      globalThis.WebSocket = TrapWebSocket;
    } else {
      (globalThis as { WebSocket?: typeof WebSocket }).WebSocket = TrapWebSocket;
    }
    setGlobalDispatcher(trapDispatcher);
    Agent.prototype.dispatch = trapAgentDispatch;
    (http as { request: typeof http.request }).request = trapHttpRequest;
    (http as { get: typeof http.get }).get = trapHttpGet;
    (https as { request: typeof https.request }).request = trapHttpsRequest;
    (https as { get: typeof https.get }).get = trapHttpsGet;
    (http2 as { connect: typeof http2.connect }).connect = trapHttp2Connect;
  };

  const restoreAll = () => {
    globalThis.fetch = originalFetch;
    if (typeof originalWebSocket !== "undefined") {
      globalThis.WebSocket = originalWebSocket;
    } else {
      delete (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    }
    setGlobalDispatcher(originalGlobalDispatcher);
    Agent.prototype.dispatch = originalAgentDispatch;
    (http as { request: typeof http.request }).request = originalHttpRequest;
    (http as { get: typeof http.get }).get = originalHttpGet;
    (https as { request: typeof https.request }).request = originalHttpsRequest;
    (https as { get: typeof https.get }).get = originalHttpsGet;
    (http2 as { connect: typeof http2.connect }).connect = originalHttp2Connect;
  };

  installAll();

  return {
    getAttemptCount: () => attempts,
    reinstall: installAll,
    restore: restoreAll,
  };
}
