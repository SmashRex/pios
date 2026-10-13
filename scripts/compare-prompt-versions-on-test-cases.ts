import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pool } from "../src/db/client.js";
import { GEMINI_MODELS } from "../src/ai/available-gemini-models.js";
import { askAiWithFallback } from "../src/ai/ask-ai-with-fallback.js";
import { loadPrompt } from "../src/ai/load-prompt.js";
import { parseMessageLabel } from "../src/ai/classify-user-message.js";

const MODEL_ID = "gemini-3.5-flash-lite";
const PAUSE_MS = 4500; // stays under the 15 requests per minute limit

type TestCase = {
  message: string;
  isReply: boolean;
  repliedText: string | null;
  expectedIntent: string;
};

const promptNames = process.argv.slice(2);
if (promptNames.length === 0) {
  console.error("Usage: npx tsx scripts/compare-prompt-versions-on-test-cases.ts <prompt-name> [more prompt names]");
  process.exit(1);
}

const model = GEMINI_MODELS.find((m) => m.id === MODEL_ID);
if (!model) throw new Error(`${MODEL_ID} is not in the model list`);

const cases = JSON.parse(
  await readFile(join(process.cwd(), "prompts", "tests", "classify-user-message-cases.json"), "utf8")
) as TestCase[];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  for (const name of promptNames) {
    let correct = 0;
    let invalid = 0;
    let errors = 0;
    let answered = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let version = 0;
    const problems: string[] = [];

    for (const c of cases) {
      const prompt = await loadPrompt(name, {
        message: c.message,
        is_reply: c.isReply ? "yes" : "no",
        replied_text: c.repliedText ?? "none",
      });
      version = prompt.version;

      try {
        const answer = await askAiWithFallback(
          { tier: "routine", prompt: prompt.text, expectJson: true },
          { models: [model] }
        );
        answered++;
        inputTokens += answer.inputTokens ?? 0;
        outputTokens += answer.outputTokens ?? 0;

        const label = parseMessageLabel(answer.text);
        if (!label) {
          invalid++;
          problems.push(`INVALID JSON for "${c.message}"`);
        } else if (label.intent === c.expectedIntent) {
          correct++;
        } else {
          problems.push(`"${c.message}": expected ${c.expectedIntent}, got ${label.intent}`);
        }
      } catch (e) {
        errors++;
        const cause = (e as { cause?: { code?: string; message?: string } }).cause;
        problems.push(
          `ERROR for "${c.message}": ${(e as Error).message.slice(0, 40)} | cause: ${cause?.code ?? "none"} ${cause?.message ?? ""}`
        );
      }

      await sleep(PAUSE_MS);
    }

    console.log(`\n== ${name} (v${version}) ==`);
    console.log(`correct: ${correct}/${cases.length} | invalid JSON: ${invalid} | errors: ${errors}`);
    if (answered > 0) {
      console.log(`avg tokens per request: ${(inputTokens / answered).toFixed(0)} in / ${(outputTokens / answered).toFixed(0)} out`);
    }
    for (const p of problems) console.log(" -", p);
  }
} finally {
  await pool.end();
}