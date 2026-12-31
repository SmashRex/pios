import { and, desc, eq, ilike } from "drizzle-orm";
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
  const { or } = await import("drizzle-orm");
  const escaped = normalized.replace(/[\\%_]/g, "\\$&");
  const exactRows = await db
    .select({
      id: documents.id,
      filename: documents.filename,
      createdAt: documents.createdAt,
      excerpt: documents.extractedText,
    })
    .from(documents)
    .where(or(ilike(documents.filename, `%${escaped}%`), ilike(documents.extractedText, `%${escaped}%`)))
    .orderBy(desc(documents.createdAt))
    .limit(5);

  if (exactRows.length > 0) return exactRows;

  const stopWords = new Set(["the", "my", "for", "and", "with", "about", "from", "document", "file", "pdf", "docx"]);
  const tokens = normalized
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !stopWords.has(t))
    .slice(0, 5);
  if (tokens.length < 2) return [];

  const tokenConditions = tokens.map((tok) => {
    const esc = tok.replace(/[\\%_]/g, "\\$&");
    return or(ilike(documents.filename, `%${esc}%`), ilike(documents.extractedText, `%${esc}%`));
  });

  return db
    .select({
      id: documents.id,
      filename: documents.filename,
      createdAt: documents.createdAt,
      excerpt: documents.extractedText,
    })
    .from(documents)
    .where(and(...tokenConditions))
    .orderBy(desc(documents.createdAt))
    .limit(5);
}

export async function deleteStoredDocument(
  id: string,
  expected?: { filename?: string; sha256?: string; sizeBytes?: number }
): Promise<boolean> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return false;
  }
  if (expected?.filename !== undefined && !expected.filename.trim()) return false;
  if (expected?.sha256 !== undefined && !expected.sha256.trim()) return false;
  const conditions = [eq(documents.id, id)];
  if (expected?.filename !== undefined) conditions.push(eq(documents.filename, expected.filename));
  if (expected?.sha256 !== undefined) conditions.push(eq(documents.sha256, expected.sha256));
  if (expected?.sizeBytes !== undefined) conditions.push(eq(documents.sizeBytes, expected.sizeBytes));
  const deleted = await db
    .delete(documents)
    .where(and(...conditions))
    .returning({ id: documents.id });
  return deleted.length > 0;
}

export async function getStoredDocumentById(id: string): Promise<{
  id: string;
  filename: string;
  sha256: string;
  sizeBytes: number;
} | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return null;
  }
  const rows = await db
    .select({
      id: documents.id,
      filename: documents.filename,
      sha256: documents.sha256,
      sizeBytes: documents.sizeBytes,
    })
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function getStoredDocumentWithTextById(id: string): Promise<{
  id: string;
  filename: string;
  sha256: string;
  sizeBytes: number;
  extractedText: string;
  createdAt: Date;
} | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return null;
  }
  const rows = await db
    .select({
      id: documents.id,
      filename: documents.filename,
      sha256: documents.sha256,
      sizeBytes: documents.sizeBytes,
      extractedText: documents.extractedText,
      createdAt: documents.createdAt,
    })
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export function excerptAroundMatch(text: string, query: string): string {
  const index = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (index < 0) return text.slice(0, 280);
  const start = Math.max(0, index - 100);
  const end = Math.min(text.length, index + query.length + 180);
  return `${start > 0 ? "..." : ""}${text.slice(start, end)}${end < text.length ? "..." : ""}`;
}

export function searchWithinDocument(text: string, sectionQuery: string): string[] {
  const cleanQuery = sectionQuery.trim().toLowerCase();
  if (!cleanQuery) return [text.slice(0, 1200)].filter(Boolean);
  const chunks = text
    .split(/\n{2,}/)
    .map((c) => c.trim())
    .filter(Boolean);
  const rawWords = cleanQuery
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !["section", "part", "only", "about", "the", "that"].includes(w));
  const needles = rawWords.length > 0 ? rawWords : [cleanQuery];
  const matched = chunks.filter((chunk) => {
    const lower = chunk.toLowerCase();
    return lower.includes(cleanQuery) || needles.some((word) => lower.includes(word));
  });
  if (matched.length > 0) return matched.slice(0, 5);
  return [];
}
