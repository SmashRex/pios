
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { config, isDatabaseConfigured } from "../config.js";
import { redactSensitiveText } from "../security/redact-error.js";

function databaseGuardError(): Error {
  return new Error(
    "DATABASE_URL is required and database persistence is disabled for this process."
  );
}

function throwOnDatabaseUse(): never {
  throw databaseGuardError();
}

let pool: pg.Pool;
let db: NodePgDatabase;

if (!isDatabaseConfigured || !config.DATABASE_URL) {
  const explicitUnitTestGuard =
    process.env.NODE_ENV === "test" &&
    process.env.PIOS_DISABLE_DB_PERSISTENCE === "true";

  if (explicitUnitTestGuard) {
    const guardedPool = {
      query: async () => throwOnDatabaseUse(),
      connect: async () => throwOnDatabaseUse(),
      on: () => guardedPool,
      end: async () => undefined,
    } as unknown as pg.Pool;

    const guardedDb = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "execute") {
            return async () => throwOnDatabaseUse();
          }
          if (prop === "transaction") {
            return async () => throwOnDatabaseUse();
          }
          return () => throwOnDatabaseUse();
        },
      }
    ) as unknown as NodePgDatabase;

    pool = guardedPool;
    db = guardedDb;
  } else {
    console.warn(
      "[AI Studio] DATABASE_URL is not configured — using in-memory mock database"
    );

    const mockPool = {
      query: async () => ({ rows: [], rowCount: 0 }),
      connect: async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => undefined,
      }),
      on: () => mockPool,
      end: async () => undefined,
    };

    const createNoOpQuery = (): unknown => {
      const emptyResult: unknown[] = [];
      const proxy: unknown = new Proxy(() => proxy, {
        get(_target, prop) {
          if (prop === "then") {
            return (
              onFulfilled?: (value: unknown) => unknown,
              onRejected?: (reason: unknown) => unknown
            ) => Promise.resolve(emptyResult).then(onFulfilled, onRejected);
          }
          if (prop === "catch") {
            return (onRejected?: (reason: unknown) => unknown) =>
              Promise.resolve(emptyResult).catch(onRejected);
          }
          if (prop === "finally") {
            return (onFinally?: () => void) =>
              Promise.resolve(emptyResult).finally(onFinally);
          }
          if (prop === "rows") return [];
          if (prop === "rowCount") return 0;
          if (prop === "execute") {
            return async () => ({ rows: [], rowCount: 0 });
          }
          if (prop === "transaction") {
            return async (fn: (tx: unknown) => unknown) => fn(proxy);
          }
          return () => proxy;
        },
      });
      return proxy;
    };

    const noOpModel = {
      findMany: async () => [],
      findFirst: async () => null,
      findUnique: async () => null,
      create: async (d?: { data?: unknown }) => d?.data ?? {},
      update: async (d?: { data?: unknown }) => d?.data ?? {},
      delete: async () => ({}),
    };

    const mockDb: unknown = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "query") {
            return new Proxy({}, { get: () => noOpModel });
          }
          if (prop === "execute") {
            return async () => ({ rows: [], rowCount: 0 });
          }
          if (prop === "transaction") {
            return async (fn: (tx: unknown) => unknown) => fn(mockDb);
          }
          return () => createNoOpQuery();
        },
      }
    );

    pool = mockPool as unknown as pg.Pool;
    db = mockDb as NodePgDatabase;
  }
} else {
  pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  // Handle unexpected idle-client errors without crashing the process.
  pool.on("error", (err) => {
    console.error("PostgreSQL pool error:", redactSensitiveText(err));
  });

  db = drizzle(pool);
}

export { pool, db };