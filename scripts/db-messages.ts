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
    `select direction, message_id, reply_to_message_id,
            to_char(created_at at time zone 'Africa/Lagos', 'HH24:MI:SS') as time,
            left(text, 30) as text
     from telegram_messages
     order by created_at desc
     limit 12`
  );
  console.table(result.rows);
} catch (e) {
  const err = e as { code?: string; message?: string };
  console.error("FAILED:", err.code, err.message);
} finally {
  await pool.end();
}