import { installNoExternalFetchTrap } from "./offline-test-env.js";
import { assertDisposableTestDatabase, prepareIsolatedDbEnv } from "./test-db-guard.js";

const allowLive = process.argv.includes("--live") || process.env.PIOS_ALLOW_LIVE_TESTS === "true";
const fetchTrap = allowLive ? null : installNoExternalFetchTrap("test-classify-user-message");
prepareIsolatedDbEnv();

const [
  { db, pool },
  { classifyUserMessage, labelMakesSense, parseMessageLabel },
] = await Promise.all([
  import("../src/db/client.js"),
  import("../src/ai/classify-user-message.js"),
]);

try {
  await assertDisposableTestDatabase(db);
  const good = '```json\n{"intent":"greeting","complexity":"simple","reason":"says hi"}\n```';
  console.log("validator, fenced valid JSON ->", parseMessageLabel(good)?.intent, "(expect greeting)");
  console.log("validator, not JSON ->", parseMessageLabel("hello there"), "(expect null)");
  console.log(
    "validator, unknown intent ->",
    parseMessageLabel('{"intent":"dance","complexity":"simple","reason":"x"}'),
    "(expect null)"
  );

  const ex = { intent: "explain_more" as const, complexity: "simple" as const, reason: "x" };
  console.log("check, explain_more with no reply ->", labelMakesSense(ex, false), "(expect false)");
  console.log("check, explain_more with a reply ->", labelMakesSense(ex, true), "(expect true)");

  if (allowLive) {
    const samples = [
      { message: "hello", isReply: false, repliedText: null },
      { message: "how does my day look tomorrow?", isReply: false, repliedText: null },
      { message: "go deeper on this", isReply: true, repliedText: "New Nigerian digital ID API announced by NITDA..." },
      { message: "find me junior backend jobs", isReply: false, repliedText: null },
    ];

    for (const s of samples) {
      const r = await classifyUserMessage(s);
      console.log(
        JSON.stringify(s.message), "->", r.label.intent, "/", r.label.complexity,
        "| model:", r.modelId, "| tier:", r.tier, "| prompt v" + r.promptVersion
      );
    }
  } else {
    console.log("Live classifyUserMessage samples skipped (pass --live to authorize real provider requests)");
  }
} finally {
  await pool.end().catch(() => {});
  fetchTrap?.restore();
}