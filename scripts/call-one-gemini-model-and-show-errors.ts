import { geminiProvider } from "../src/ai/gemini-provider.js";

const modelId = process.argv[2];
const wantJson = process.argv.includes("--json");
const timeoutArg = process.argv.find((a) => a.startsWith("--timeout="));
const timeoutMs = timeoutArg ? Number(timeoutArg.split("=")[1]) * 1000 : undefined;

if (!modelId) {
  console.error("Usage: npx tsx scripts/call-one-gemini-model-and-show-errors.ts <model-id> [--json] [--timeout=SECONDS]");
  process.exit(1);
}

const started = Date.now();
try {
  const reply = await geminiProvider.generate(modelId, {
    tier: "routine",
    prompt: wantJson
      ? 'Return only this JSON object: {"ready":true}'
      : "Reply with exactly one word: ready",
    expectJson: wantJson,
    timeoutMs,
  });
  console.log(
    "OK:", modelId,
    JSON.stringify(reply.text),
    Date.now() - started, "ms",
    reply.inputTokens, "in /", reply.outputTokens, "out"
  );
} catch (err) {
  console.error("ERROR type:", (err as Error).constructor.name);
  console.error("ERROR message:", (err as Error).message);
  console.error("elapsed:", Date.now() - started, "ms");
}