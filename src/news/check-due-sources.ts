import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { newsSources } from "../db/schema.js";
import { checkSource, type CheckResult } from "./check-one-source.js";
import { redactSensitiveText } from "../security/redact-error.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Checks every enabled source that is due. One failing source never stops the others.
// A source that keeps failing is checked less often (up to 8 times the normal wait).
export async function checkDueSources(options: { force?: boolean } = {}): Promise<CheckResult[]> {
  const sources = await db
    .select()
    .from(newsSources)
    .where(eq(newsSources.enabled, true))
    .orderBy(newsSources.name);

  const nowMs = Date.now();
  const due = sources.filter((s) => {
    if (options.force || !s.lastCheckedAt) return true;
    const waitMinutes = s.checkEveryMinutes * Math.min(2 ** s.consecutiveFailures, 8);
    return nowMs - s.lastCheckedAt.getTime() >= waitMinutes * 60_000;
  });

  const results: CheckResult[] = [];
  for (const [index, source] of due.entries()) {
    if (index > 0) await sleep(1000); // be polite to the sites
    try {
      results.push(await checkSource(source));
    } catch (e) {
      results.push({
        source: source.name,
        outcome: "failed",
        found: 0,
        added: 0,
        changed: 0,
        note: `unexpected error: ${redactSensitiveText(e, { maxLength: 120 })}`,
      });
    }
  }
  return results;
}