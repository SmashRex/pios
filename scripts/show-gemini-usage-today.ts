import { pool } from "../src/db/client.js";
import { currentQuotaDay } from "../src/ai/available-gemini-models.js";
import { getUsageForToday } from "../src/ai/count-model-requests.js";

try {
  console.log("quota day (Pacific):", currentQuotaDay());
  console.table(await getUsageForToday());
} finally {
  await pool.end();
}