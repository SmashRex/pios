import { createHash } from "node:crypto";
import path from "node:path";
import { extractRawText } from "mammoth";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import {
  DEFAULT_KNOWLEDGE_LIMITS,
  formatBytesAsMb,
  formatIngestionSourceLabel,
  getMaxFileBytesForSource,
  type IngestionSource,
} from "../knowledge/domain/constants.js";

export const MAX_TELEGRAM_DOCUMENT_BYTES = DEFAULT_KNOWLEDGE_LIMITS.telegramMaxFileBytes;
export const MAX_NON_TELEGRAM_DOCUMENT_BYTES = DEFAULT_KNOWLEDGE_LIMITS.otherSourceMaxFileBytes;
/** Fail-closed default ceiling matches Telegram's 20 MB incoming file limit. */
export const MAX_DOCUMENT_BYTES = MAX_TELEGRAM_DOCUMENT_BYTES;
export const MAX_DOCUMENT_PAGES = 100;
export const MAX_EXTRACTED_CHARACTERS = 250_000;

export type ExtractedDocument = {
  filename: string;
  mediaType: "text/plain" | "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  sizeBytes: number;
  sha256: string;
  text: string;
  pageCount: number | null;
};

function normalizeFilename(filename: string): string {
  const base = path.basename(filename).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!base || base === "." || base === "..") throw new Error("A valid filename is required");
  return base.slice(0, 255);
}

function detectType(filename: string, declaredType: string): ExtractedDocument["mediaType"] {
  const extension = path.extname(filename).toLowerCase();
  const type = declaredType.split(";")[0]?.trim().toLowerCase();
  if (extension === ".txt" && (type === "text/plain" || type === "application/octet-stream")) {
    return "text/plain";
  }
  if (extension === ".pdf" && type === "application/pdf") return "application/pdf";
  if (
    extension === ".docx" &&
    type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  throw new Error("Only UTF-8 TXT, PDF and DOCX files with matching file types are supported");
}

function validateText(text: string): string {
  const normalized = text.replace(/\u0000/g, "").trim();
  if (!normalized) throw new Error("No readable text was found in the document");
  if (normalized.length > MAX_EXTRACTED_CHARACTERS) {
    throw new Error(`Extracted text exceeds the ${MAX_EXTRACTED_CHARACTERS}-character limit`);
  }
  return normalized;
}

async function extractPdf(buffer: Buffer): Promise<{ text: string; pageCount: number }> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: true,
    stopAtErrors: true,
  });
  const pdf = await loadingTask.promise;
  try {
    if (pdf.numPages > MAX_DOCUMENT_PAGES) {
      throw new Error(`PDF exceeds the ${MAX_DOCUMENT_PAGES}-page limit`);
    }
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .map((item) => ("str" in item ? item.str : ""))
          .filter(Boolean)
          .join(" ")
      );
      if (pages.join("\n").length > MAX_EXTRACTED_CHARACTERS) {
        throw new Error(`Extracted text exceeds the ${MAX_EXTRACTED_CHARACTERS}-character limit`);
      }
    }
    return { text: pages.join("\n"), pageCount: pdf.numPages };
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractDocument(
  filenameInput: string,
  declaredType: string,
  buffer: Buffer,
  options?: { source?: IngestionSource }
): Promise<ExtractedDocument> {
  const source: IngestionSource = options?.source ?? "telegram";
  const maxBytes = getMaxFileBytesForSource(source);
  const filename = normalizeFilename(filenameInput);
  if (buffer.byteLength === 0) throw new Error("The uploaded document is empty");
  if (buffer.byteLength > maxBytes) {
    throw new Error(
      `Document exceeds the ${formatBytesAsMb(maxBytes)} (${maxBytes}-byte) limit for ${formatIngestionSourceLabel(source)}`
    );
  }
  const mediaType = detectType(filename, declaredType);
  let rawText: string;
  let pageCount: number | null = null;

  if (mediaType === "text/plain") {
    rawText = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } else if (mediaType === "application/pdf") {
    const extracted = await extractPdf(buffer);
    rawText = extracted.text;
    pageCount = extracted.pageCount;
  } else {
    const extracted = await extractRawText({ buffer });
    rawText = extracted.value;
  }

  return {
    filename,
    mediaType,
    sizeBytes: buffer.byteLength,
    sha256: createHash("sha256").update(buffer).digest("hex"),
    text: validateText(rawText),
    pageCount,
  };
}
