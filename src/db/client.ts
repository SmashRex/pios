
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

  if (!explicitUnitTestGuard) {
    throw databaseGuardError();
  }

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
  pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  // Handle unexpected idle-client errors without crashing the process.
  pool.on("error", (err) => {
    console.error("PostgreSQL pool error:", redactSensitiveText(err, { knownSecrets: [config.DATABASE_URL] }));
  });

  db = drizzle(pool);
}

export { pool, db };