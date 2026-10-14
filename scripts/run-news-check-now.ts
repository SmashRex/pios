import { pool } from "../src/db/client.js";
import { checkDueSources } from "../src/news/check-due-sources.js";

const force = process.argv.includes("--force");

try {
  const results = await checkDueSources({ force });
  console.table(results);
} finally {
  await pool.end();
}