import { geminiProvider } from "../src/ai/gemini-provider.js";

const modelId = process.argv[2];

if (!modelId) {
  console.error("Usage: npx tsx scripts/call-one-gemini-model-and-show-errors.ts <model-id>");
  process.exit(1);
}

try {
  const started = Date.now();
  const reply = await geminiProvider.generate(modelId, {
    tier: "routine",
    prompt: "Reply with exactly one word: ready",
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
}