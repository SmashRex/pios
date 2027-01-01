import { formatBytesAsMb } from "../knowledge/domain/constants.js";
import { MAX_TELEGRAM_DOCUMENT_BYTES } from "./extract-document.js";

const TELEGRAM_LIMIT_MESSAGE = `Document exceeds the ${formatBytesAsMb(MAX_TELEGRAM_DOCUMENT_BYTES)} limit for Telegram incoming files`;

export async function downloadTelegramFile(
  token: string,
  fileId: string,
  getFile: (fileId: string) => Promise<{ file_path?: string; file_size?: number }>
): Promise<Buffer> {
  const file = await getFile(fileId);
  if (!file.file_path || file.file_path.startsWith("/") || file.file_path.split("/").includes("..")) {
    throw new Error("Telegram returned an invalid file path");
  }
  if (file.file_size !== undefined && file.file_size > MAX_TELEGRAM_DOCUMENT_BYTES) {
    throw new Error(TELEGRAM_LIMIT_MESSAGE);
  }

  const path = file.file_path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`https://api.telegram.org/file/bot${token}/${path}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Telegram file download failed with HTTP ${response.status}`);
  }
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_TELEGRAM_DOCUMENT_BYTES) {
    await response.body.cancel();
    throw new Error(TELEGRAM_LIMIT_MESSAGE);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_TELEGRAM_DOCUMENT_BYTES) {
        await reader.cancel();
        throw new Error(TELEGRAM_LIMIT_MESSAGE);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}
