export {};

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const key = process.env.GEMINI_API_KEY1;
const model = "gemini-3.5-flash-lite";

if (!key) {
  console.error("FAILED: GEMINI_API_KEY1 is missing from .env");
  process.exit(1);
}

try {
  const started = Date.now();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [
          { parts: [{ text: "In one short sentence, what is a webhook?" }] },
        ],
      }),
    }
  );

  const body = (await res.json()) as {
    error?: { code?: number; status?: string; message?: string };
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: Record<string, number>;
  };

  if (!res.ok) {
    console.error("FAILED:", res.status, body.error?.status, body.error?.message);
    process.exit(1);
  }

  console.log("model:", model);
  console.log("latency ms:", Date.now() - started);
  console.log("reply:", body.candidates?.[0]?.content?.parts?.[0]?.text);
  console.log("usage:", body.usageMetadata);
} catch (e) {
  console.error("FAILED: could not reach Google:", (e as Error).message);
}