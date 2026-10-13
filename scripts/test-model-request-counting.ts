import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { geminiModelDailyUsage } from "../src/db/schema.js";
import {
  filterModelsWithRoom,
  getUsageForToday,
  markModelRateLimited,
  recordModelRequest,
} from "../src/ai/count-model-requests.js";

const FAKE_MODEL_ID = "fake-model-for-counting-test";

const model = (id: string) => ({
  id,
  tier: "routine" as const,
  requestsPerMinute: 5,
  requestsPerDay: 20,
});

try {
  // Part 1: the filter, using made-up data
  const now = new Date();
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

  const kept = filterModelsWithRoom(
    [model("A_used_up"), model("B_refused_1min_ago"), model("C_refused_10min_ago"), model("D_never_used")],
    [
      { modelId: "A_used_up", requestCount: 20, lastRateLimitedAt: null },
      { modelId: "B_refused_1min_ago", requestCount: 3, lastRateLimitedAt: minutesAgo(1) },
      { modelId: "C_refused_10min_ago", requestCount: 3, lastRateLimitedAt: minutesAgo(10) },
    ],
    now
  ).map((m) => m.id);
  console.log("filter keeps:", kept, "(expect C_refused_10min_ago, D_never_used)");

  // Part 2: the database functions
  await recordModelRequest(FAKE_MODEL_ID);
  await recordModelRequest(FAKE_MODEL_ID);
  await markModelRateLimited(FAKE_MODEL_ID);

  const row = (await getUsageForToday()).find((u) => u.modelId === FAKE_MODEL_ID);
  console.log("count after 2 records:", row?.requestCount, "(expect 2)");
  console.log("refusal time saved:", row?.lastRateLimitedAt instanceof Date, "(expect true)");
} finally {
  await db
    .delete(geminiModelDailyUsage)
    .where(eq(geminiModelDailyUsage.modelId, FAKE_MODEL_ID));
  await pool.end();
}