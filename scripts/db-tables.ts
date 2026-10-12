import pg from "pg";

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 10_000,
});

try {
  const result = await pool.query(
    `select table_schema, table_name
     from information_schema.tables
     where table_schema in ('public', 'drizzle')
     order by table_schema, table_name`
  );
  console.table(result.rows);
} catch (e) {
  const err = e as { code?: string; message?: string };
  console.error("FAILED:", err.code, err.message);
} finally {
  await pool.end();
}