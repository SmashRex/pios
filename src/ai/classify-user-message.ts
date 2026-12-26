import { z } from "zod";
import { askAiWithFallback, AllModelsUnavailableError } from "./ask-ai-with-fallback.js";
import { loadPrompt } from "./load-prompt.js";

export const messageLabelSchema = z.object({
  intent: z.enum([
    "greeting",
    "schedule_question",
    "explain_more",
    "save_item",
    "job_search",
    "general_question",
    "other",
  ]),
  complexity: z.enum(["simple", "complex"]),
  reason: z.string().max(300),
});

export type MessageLabel = z.infer<typeof messageLabelSchema>;

// Turns the model's text into a checked label, or null if it is not valid.
export function parseMessageLabel(text: string): MessageLabel | null {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try {
    const result = messageLabelSchema.safeParse(JSON.parse(cleaned));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

// "explain_more" only makes sense for a reply. Anything else is a mistake by the model.
export function labelMakesSense(label: MessageLabel, isReply: boolean): boolean {
  return !(label.intent === "explain_more" && !isReply);
}

export async function classifyUserMessage(input: {
  message: string;
  isReply: boolean;
  repliedText: string | null;
}) {
  const prompt = await loadPrompt("classify-user-message", {
    message: input.message.slice(0, 2000),
    is_reply: input.isReply ? "yes" : "no",
    replied_text: input.repliedText ? input.repliedText.slice(0, 500) : "none",
  });

  // Try a routine model first. If it is down, or its answer is not a valid label,
  // escalate once to the heavy models.
  for (const tier of ["routine", "heavy"] as const) {
    let answer: Awaited<ReturnType<typeof askAiWithFallback>>;
    try {
      answer = await askAiWithFallback({
        tier,
        task: "classification",
        prompt: prompt.text,
        expectJson: true,
      });
    } catch (e) {
      if (e instanceof AllModelsUnavailableError) {
        console.warn(`[ai] ${tier} models unavailable, escalating`);
        continue;
      }
      throw e;
    }

    const label = parseMessageLabel(answer.text);
    if (label && labelMakesSense(label, input.isReply)) {
      return { label, modelId: answer.modelId, promptVersion: prompt.version, tier };
    }
    console.warn(`[ai] ${answer.modelId} returned an invalid or inconsistent label, escalating`);
  }

  throw new Error("No model returned a valid label");
}