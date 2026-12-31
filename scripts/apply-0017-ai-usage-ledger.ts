import fs from "node:fs";
import path from "node:path";
import pg from "pg";

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("FAILED: DATABASE_URL is not configured.");
  process.exit(1);
}

const sqlPath = path.resolve("drizzle/0017_ai_usage_ledger.sql");
const sqlText = fs.readFileSync(sqlPath, "utf8");

const client = new pg.Client({ connectionString });
await client.connect();
try {
  const beforeRes = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'ai_request_usage'
     ) AS exists`
  );
  console.log("ai_request_usage existed before:", beforeRes.rows[0]?.exists);

  await client.query("BEGIN");
  await client.query(sqlText);
  await client.query("COMMIT");

  const afterRes = await client.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM "ai_request_usage"`
  );
  const colsRes = await client.query<{ column_name: string; data_type: string }>(
    `SELECT column_name, data_type
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ai_request_usage'
     ORDER BY ordinal_position`
  );
  const tablesRes = await client.query<{ count: string }>(
    `SELECT count(*)::text AS count
     FROM information_schema.tables
     WHERE table_schema = 'public'`
  );
  console.log("Migration 0017_ai_usage_ledger.sql applied cleanly.");
  console.log("ai_request_usage row count:", afterRes.rows[0]?.count);
  console.log("public table count:", tablesRes.rows[0]?.count);
  console.log("columns:", colsRes.rows.map((r) => `${r.column_name}:${r.data_type}`).join(", "));
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("FAILED applying migration:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  await client.end();
}
