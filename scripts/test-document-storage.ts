import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import { documents } from "../src/db/schema.js";
import {
  deleteStoredDocument,
  saveDocument,
  searchStoredDocuments,
} from "../src/documents/store-document.js";

async function main(): Promise<void> {
  if (process.env.PIOS_ALLOW_DB_TESTS !== "true") {
    throw new Error("Set PIOS_ALLOW_DB_TESTS=true to run isolated persistence tests");
  }
  let documentId: string | undefined;
  const uniquePhrase = `PIOS storage fixture ${Date.now()}`;
  try {
    const first = await saveDocument("fixture.txt", "text/plain", Buffer.from(uniquePhrase));
    documentId = first.id;
    assert.equal(first.duplicate, false);

    const duplicate = await saveDocument("renamed-fixture.txt", "text/plain", Buffer.from(uniquePhrase));
    assert.equal(duplicate.id, first.id);
    assert.equal(duplicate.duplicate, true);

    const matches = await searchStoredDocuments(uniquePhrase);
    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.id, first.id);
    assert.equal(matches[0]?.filename, "fixture.txt");
    console.log("PASS document hash deduplication and local full-text search");

    assert.equal(await deleteStoredDocument(first.id), true);
    documentId = undefined;
    assert.equal((await searchStoredDocuments(uniquePhrase)).length, 0);
    console.log("PASS owner-requested document deletion removes searchable text");
  } finally {
    if (documentId) {
      await db.delete(documents).where(eq(documents.id, documentId));
    }
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("document storage test failed:", error);
  process.exitCode = 1;
});
