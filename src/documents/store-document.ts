import { desc, eq, ilike } from "drizzle-orm";
import { db } from "../db/client.js";
import { documents } from "../db/schema.js";
import { extractDocument } from "./extract-document.js";

export async function saveDocument(
  filename: string,
  mediaType: string,
  buffer: Buffer
): Promise<{ id: string; duplicate: boolean; filename: string }> {
  const extracted = await extractDocument(filename, mediaType, buffer);
  const inserted = await db
    .insert(documents)
    .values({
      filename: extracted.filename,
      mediaType: extracted.mediaType,
      sizeBytes: extracted.sizeBytes,
      sha256: extracted.sha256,
      extractedText: extracted.text,
      pageCount: extracted.pageCount,
    })
    .onConflictDoNothing({ target: documents.sha256 })
    .returning({ id: documents.id, filename: documents.filename });
  if (inserted[0]) return { ...inserted[0], duplicate: false };

  const existing = await db
    .select({ id: documents.id, filename: documents.filename })
    .from(documents)
    .where(eq(documents.sha256, extracted.sha256))
    .limit(1);
  if (!existing[0]) throw new Error("Document was not saved after a duplicate-content check");
  return { ...existing[0], duplicate: true };
}

export async function searchStoredDocuments(query: string) {
  const normalized = query.trim();
  if (normalized.length < 2 || normalized.length > 120) {
    throw new Error("Search text must be between 2 and 120 characters");
  }
  const escaped = normalized.replace(/[\\%_]/g, "\\$&");
  return db
    .select({
      id: documents.id,
      filename: documents.filename,
      createdAt: documents.createdAt,
      excerpt: documents.extractedText,
    })
    .from(documents)
    .where(ilike(documents.extractedText, `%${escaped}%`))
    .orderBy(desc(documents.createdAt))
    .limit(5);
}

export async function deleteStoredDocument(id: string): Promise<boolean> {
  const deleted = await db
    .delete(documents)
    .where(eq(documents.id, id))
    .returning({ id: documents.id });
  return deleted.length > 0;
}

export function excerptAroundMatch(text: string, query: string): string {
  const index = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (index < 0) return text.slice(0, 280);
  const start = Math.max(0, index - 100);
  const end = Math.min(text.length, index + query.length + 180);
  return `${start > 0 ? "..." : ""}${text.slice(start, end)}${end < text.length ? "..." : ""}`;
}
