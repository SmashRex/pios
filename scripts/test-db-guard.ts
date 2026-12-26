import { sql } from "drizzle-orm";

/**
 * Enforces strict isolation for tests that execute real PostgreSQL queries.
 * Call `prepareIsolatedDbEnv()` BEFORE importing `src/config.ts` or `src/db/client.ts`,
 * then call `assertDisposableTestDatabase(db)` immediately after importing `db`.
 */
export function prepareIsolatedDbEnv(): string {
  if (process.env.PIOS_ALLOW_DB_TESTS !== "true") {
    throw new Error(
      "Refusing DB test: set PIOS_ALLOW_DB_TESTS=true and PIOS_TEST_DATABASE_URL to run against a disposable test database."
    );
  }

  const testDbUrl = process.env.PIOS_TEST_DATABASE_URL?.trim();
  if (!testDbUrl || !testDbUrl.startsWith("postgres")) {
    throw new Error(
      "Refusing DB test: PIOS_TEST_DATABASE_URL must be explicitly set to a disposable PostgreSQL URL (separate from live DATABASE_URL)."
    );
  }

  const liveDbUrl = process.env.DATABASE_URL?.trim();
  if (liveDbUrl && testDbUrl === liveDbUrl && process.env.PIOS_ALLOW_SAME_URL_TEST_DB !== "true") {
    throw new Error(
      "Refusing DB test: PIOS_TEST_DATABASE_URL matches live DATABASE_URL. Configure a separate disposable test database."
    );
  }

  process.env.DATABASE_URL = testDbUrl;
  delete process.env.PIOS_DISABLE_DB_PERSISTENCE;
  return testDbUrl;
}

export async function assertDisposableTestDatabase(db: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  execute: (query: any) => Promise<any>;
}): Promise<string> {
  const result = (await db.execute(
    sql`SELECT current_database() AS database_name`
  )) as { rows?: Array<{ database_name?: string }> };
  const dbName = result.rows?.[0]?.database_name ?? "";
  if (!dbName) {
    throw new Error("Refusing DB test: could not determine current_database().");
  }

  const confirmedName = process.env.PIOS_CONFIRM_TEST_DB_NAME?.trim();
  if (dbName === "neondb" && confirmedName !== "neondb") {
    throw new Error(
      `Refusing DB test: connected database "${dbName}" appears to be live production (neondb). Point PIOS_TEST_DATABASE_URL to a disposable test database.`
    );
  }

  if (!/test|local|sandbox/i.test(dbName) && confirmedName !== dbName) {
    throw new Error(
      `Refusing DB test: database "${dbName}" does not look like a disposable test DB (name must include test/local/sandbox or match PIOS_CONFIRM_TEST_DB_NAME).`
    );
  }

  return dbName;
}
