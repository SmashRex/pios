import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { config, isDatabaseConfigured } from "../config.js";

function createMockQueryBuilder(): unknown {
  const handler: ProxyHandler<() => unknown> = {
    get(_target, prop) {
      if (prop === "then") {
        return (
          onFulfilled?: (value: unknown[]) => unknown,
          onRejected?: (reason: unknown) => unknown
        ) => Promise.resolve([]).then(onFulfilled, onRejected);
      }
      if (prop === "catch") {
        return (onRejected?: (reason: unknown) => unknown) =>
          Promise.resolve([]).catch(onRejected);
      }
      if (prop === "finally") {
        return (onFinally?: () => void) => Promise.resolve([]).finally(onFinally);
      }
      return () => proxy;
    },
    apply() {
      return proxy;
    },
  };
  const proxy: unknown = new Proxy(() => {}, handler);
  return proxy;
}

function createMockDb(): NodePgDatabase {
  const mockDb = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "execute") {
          return async () => ({ rows: [], rowCount: 0 });
        }
        if (prop === "transaction") {
          return async (callback: (tx: NodePgDatabase) => Promise<unknown>) =>
            callback(mockDb as NodePgDatabase);
        }
        return () => createMockQueryBuilder();
      },
    }
  );
  return mockDb as NodePgDatabase;
}

let poolInstance: pg.Pool;
let dbInstance: NodePgDatabase;

if (isDatabaseConfigured) {
  try {
    poolInstance = new pg.Pool({
      connectionString: config.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });

    // Neon closes idle connections when it sleeps. Without this handler,
    // that error would crash the whole app.
    poolInstance.on("error", (err) => {
      console.error("Postgres pool error:", err.message);
    });

    dbInstance = drizzle(poolInstance);
  } catch (err) {
    console.warn("[AI Studio] Database initialization failed — using mock:", (err as Error).message);
    poolInstance = {
      query: async () => ({ rows: [], rowCount: 0 }),
      connect: async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => {},
      }),
      on: () => poolInstance,
      end: async () => {},
    } as unknown as pg.Pool;
    dbInstance = createMockDb();
  }
} else {
  console.warn("[AI Studio] Database not configured (DATABASE_URL missing) — using mock");
  poolInstance = {
    query: async () => ({ rows: [], rowCount: 0 }),
    connect: async () => ({
      query: async () => ({ rows: [], rowCount: 0 }),
      release: () => {},
    }),
    on: () => poolInstance,
    end: async () => {},
  } as unknown as pg.Pool;
  dbInstance = createMockDb();
}

export const pool = poolInstance;
export const db = dbInstance;