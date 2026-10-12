export {};

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const token = process.env.TELEGRAM_BOT_TOKEN;

if (!token) {
  console.error("FAILED: TELEGRAM_BOT_TOKEN is missing from .env");
  process.exit(1);
}

try {
  const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
  const body = (await res.json()) as {
    ok: boolean;
    description?: string;
    result?: { username?: string; first_name?: string };
  };

  if (body.ok) {
    console.log("OK: bot username is", body.result?.username);
  } else {
    console.error("FAILED:", res.status, body.description);
  }
} catch (e) {
  console.error("FAILED: could not reach Telegram:", (e as Error).message);
}