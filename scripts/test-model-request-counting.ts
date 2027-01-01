import { eq } from "drizzle-orm";
import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const fetchTrap = installNoExternalFetchTrap("test-model-request-counting");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { geminiModelDailyUsage },
  {
    filterModelsWithRoom,
    getUsageForToday,
    markModelRateLimited,
    recordModelRequest,
  },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/db/schema.js"),
  import("../src/ai/count-model-requests.js"),
]);

const FAKE_MODEL_ID = "fake-model-for-counting-test";

const model = (id: string) => ({
  id,
  tier: "routine" as const,
  requestsPerMinute: 5,
  requestsPerDay: 20,
});

try {
  await assertDisposableTestDatabase(db);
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
    .where(eq(geminiModelDailyUsage.modelId, FAKE_MODEL_ID))
    .catch(() => {});
  await pool.end().catch(() => {});
  fetchTrap.restore();
}