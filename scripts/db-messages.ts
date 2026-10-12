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
    `select direction, message_id, update_id, reply_to_message_id, left(text, 40) as text
     from telegram_messages
     order by created_at desc
     limit 10`
  );
  console.table(result.rows);
} catch (e) {
  const err = e as { code?: string; message?: string };
  console.error("FAILED:", err.code, err.message);
} finally {
  await pool.end();
}