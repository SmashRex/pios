import { desc, eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { briefItems, briefs, telegramMessageEntityLinks } from "../src/db/schema.js";

try {
  const recent = await db
    .select({
      id: briefs.id,
      kind: briefs.kind,
      createdLagos: sql<string>`to_char(${briefs.createdAt} at time zone 'Africa/Lagos', 'DD Mon HH24:MI')`,
      offered: briefs.storiesOffered,
      model: briefs.modelId,
      items: sql<number>`(select count(*)::int from brief_items bi where bi.brief_id = "briefs"."id")`,
      linkedMessages: sql<number>`(select count(*)::int from telegram_message_entity_links l where l.entity_type = 'brief' and l.entity_id = "briefs"."id"::text)`,
    })
    .from(briefs)
    .orderBy(desc(briefs.createdAt))
    .limit(5);
  console.table(recent);

  const latest = recent[0];
  if (latest) {
    const items = await db
      .select({
        position: briefItems.position,
        source: briefItems.source,
        title: sql<string>`left(${briefItems.title}, 45)`,
        category: briefItems.category,
        line: sql<string>`left(${briefItems.line}, 60)`,
      })
      .from(briefItems)
      .where(eq(briefItems.briefId, latest.id))
      .orderBy(briefItems.position);
    console.table(items);
  }

  const links = await db
    .select({
      messageId: telegramMessageEntityLinks.messageId,
      briefId: telegramMessageEntityLinks.entityId,
    })
    .from(telegramMessageEntityLinks)
    .where(eq(telegramMessageEntityLinks.entityType, "brief"))
    .orderBy(desc(telegramMessageEntityLinks.createdAt))
    .limit(5);
  console.table(links);
} finally {
  await pool.end();
}