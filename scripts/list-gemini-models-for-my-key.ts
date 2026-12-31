export {};

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const key =
  process.env.GEMINI_API_KEY1 ||
  process.env.GEMINI_API_KEY_2 ||
  process.env.GEMINI_API_KEY_1 ||
  process.env.GEMINI_API_KEY_3;

if (!key) {
  console.error("FAILED: none of GEMINI_API_KEY1 / GEMINI_API_KEY_2 / GEMINI_API_KEY_1 / GEMINI_API_KEY_3 are set");
  process.exit(1);
}

try {
  const res = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
    { headers: { "x-goog-api-key": key } }
  );

  const body = (await res.json()) as {
    error?: { message?: string };
    models?: {
      name: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }[];
  };

  if (!res.ok) {
    console.error("FAILED:", res.status, body.error?.message);
    process.exit(1);
  }

  const rows = (body.models ?? [])
    .filter(
      (m) =>
        m.supportedGenerationMethods?.includes("generateContent") &&
        /flash|hydrogen|helium/i.test(m.name)
    )
    .map((m) => ({
      id: m.name.replace("models/", ""),
      displayName: m.displayName,
    }));

  console.table(rows);
} catch (e) {
  console.error("FAILED: could not reach Google:", (e as Error).message);
}