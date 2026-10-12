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
  const result = await pool.query("select now() as db_time");
  console.log("OK:", result.rows[0]);
} catch (e) {
  const err = e as { code?: string; message?: string };
  console.error("FAILED:", err.code, err.message);
} finally {
  await pool.end();
}