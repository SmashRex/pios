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

const sqlPath = path.resolve("drizzle/0018_pending_clarifications.sql");
const sqlText = fs.readFileSync(sqlPath, "utf8");

const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
await client.connect();
try {
  const idRes = await client.query<{ db: string; ver: string }>(
    `SELECT current_database() AS db, version() AS ver`
  );
  console.log("Database identity:", idRes.rows[0]?.db, "|", String(idRes.rows[0]?.ver).split(",")[0]);

  const beforeTableRes = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'pending_clarifications'
     ) AS exists`
  );
  const beforeIdxRes = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = 'telegram_messages' AND indexname = 'telegram_messages_chat_created_idx'
     ) AS exists`
  );
  console.log("pending_clarifications existed before:", beforeTableRes.rows[0]?.exists);
  console.log("telegram_messages_chat_created_idx existed before:", beforeIdxRes.rows[0]?.exists);

  if (!beforeTableRes.rows[0]?.exists || !beforeIdxRes.rows[0]?.exists) {
    await client.query("BEGIN");
    await client.query(sqlText);
    await client.query("COMMIT");
    console.log("Migration 0018_pending_clarifications.sql applied cleanly in transaction.");
  } else {
    console.log("Migration 0018_pending_clarifications.sql objects already present; skipped DDL.");
  }

  const colsRes = await client.query<{
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }>(
    `SELECT column_name, data_type, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'pending_clarifications'
     ORDER BY ordinal_position`
  );

  const constraintsRes = await client.query<{ constraint_name: string; constraint_type: string }>(
    `SELECT constraint_name, constraint_type
     FROM information_schema.table_constraints
     WHERE table_schema = 'public' AND table_name = 'pending_clarifications'
     ORDER BY constraint_name`
  );

  const idxRes = await client.query<{ tablename: string; indexname: string; indexdef: string }>(
    `SELECT tablename, indexname, indexdef
     FROM pg_indexes
     WHERE schemaname = 'public' AND tablename IN ('pending_clarifications', 'telegram_messages')
     ORDER BY tablename, indexname`
  );

  const migRes = await client.query<{ count: string; max_created_at: string }>(
    `SELECT count(*)::text AS count, max(created_at)::text AS max_created_at
     FROM drizzle.__drizzle_migrations`
  );

  console.log("Columns:", colsRes.rows.map((r) => `${r.column_name}:${r.data_type}(null=${r.is_nullable})`).join(", "));
  console.log("Constraints:", constraintsRes.rows.map((r) => `${r.constraint_name}:${r.constraint_type}`).join(", "));
  console.log("Indexes:", idxRes.rows.map((r) => `${r.tablename}.${r.indexname}`).join(", "));
  console.log(
    "drizzle.__drizzle_migrations (unmodified):",
    `count=${migRes.rows[0]?.count}`,
    `max_created_at=${migRes.rows[0]?.max_created_at}`
  );
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("FAILED applying migration 0018:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  await client.end();
}
