import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { newsSources } from "../src/db/schema.js";
import { checkSource } from "../src/news/check-one-source.js";

async function run() {
  const [nitda] = await db
    .select()
    .from(newsSources)
    .where(eq(newsSources.name, "NITDA"))
    .limit(1);

  if (!nitda) {
    console.error("NITDA source row not found in news_sources.");
    process.exitCode = 1;
    return;
  }

  console.log("Before update:", {
    name: nitda.name,
    feedUrl: nitda.feedUrl,
    acquisitionMethod: nitda.acquisitionMethod,
    consecutiveFailures: nitda.consecutiveFailures,
    lastError: nitda.lastError,
  });

  const [updated] = await db
    .update(newsSources)
    .set({
      feedUrl: "https://nitda.gov.ng/media/news",
      acquisitionMethod: "static_html_index",
      reviewStatus: "MONITORED",
      knownLimitations:
        "Official Next.js HTML news index parsed via static_html_index (/feed redirects 301 to /media/news).",
      etag: null,
      lastModified: null,
      consecutiveFailures: 0,
      lastError: null,
    })
    .where(eq(newsSources.id, nitda.id))
    .returning();

  const checkResult = await checkSource(updated!);
  console.log("Live checkSource(NITDA) result:", checkResult);

  if (checkResult.outcome === "failed") {
    process.exitCode = 1;
  }

  const allSources = await db
    .select({
      name: newsSources.name,
      acquisitionMethod: newsSources.acquisitionMethod,
      enabled: newsSources.enabled,
      consecutiveFailures: newsSources.consecutiveFailures,
      lastError: newsSources.lastError,
    })
    .from(newsSources)
    .orderBy(newsSources.name);

  console.table(allSources);
}

run()
  .catch((err) => {
    console.error("Failed updating/checking NITDA source:", err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
